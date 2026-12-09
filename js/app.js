// Écrans et routeur (fragment d'URL « #/… »). Voir docs/specification.md.

import { nouveauCode, lireCode, lireCandidats, bornerN, nettoyerTexte, nettoyerPrenom, nouveauJeton, lireEtat, BORNES } from "./partie.js";
import { MODELES } from "./modeles.js";
import { liaisonOrga, liaisonJoueur, rejoindreTrystero } from "./liaison.js";

const app = document.getElementById("app");

// Au-delà, on suggère que le réseau bloque peut-être la liaison.
const LIAISON_LENTE_MS = 20000;

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const store = {
  get(cle) {
    try {
      return JSON.parse(localStorage.getItem(`prono:${cle}`));
    } catch {
      return null;
    }
  },
  set(cle, valeur) {
    try {
      localStorage.setItem(`prono:${cle}`, JSON.stringify(valeur));
    } catch {
      /* stockage plein ou interdit : la partie continue en mémoire */
    }
  },
};

const lienPartie = (code) => `${location.origin}${location.pathname}#/rejoindre/${code}`;
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

// --- Liaison en cours (une seule à la fois : organisateur ou joueur) -----------------------------

let liaison = null; // { role, code, objet, erreur, debut }

function assurerLiaison(role, code, demarrer) {
  if (liaison && liaison.role === role && liaison.code === code) return liaison;
  liaison?.objet?.fermer();
  const courante = { role, code, objet: null, erreur: false, debut: Date.now() };
  liaison = courante;
  rejoindreTrystero(code)
    .then((rejoindre) => {
      if (liaison !== courante) return;
      courante.objet = demarrer(rejoindre);
      rendre();
    })
    .catch(() => {
      courante.erreur = true;
      rendre();
    });
  // Pour afficher l'éventuel message « liaison lente ».
  setTimeout(() => liaison === courante && rendre(), LIAISON_LENTE_MS + 100);
  return courante;
}

// --- Organisateur ------------------------------------------------------------------------------

let edition = false; // formulaire des candidats ouvert sur une partie existante

const chargerPartie = (code) => store.get(`orga:${code}`);
const sauverPartie = (partie) => store.set(`orga:${partie.code}`, partie);

function etatPublic(partie) {
  return {
    phase: partie.phase,
    nom: partie.nom,
    candidats: partie.candidats,
    n: partie.n,
    joueurs: Object.fromEntries(
      Object.entries(partie.joueurs).map(([k, j]) => [k, { prenom: j.prenom, aVote: Boolean(partie.pronostics?.[k]) }])
    ),
  };
}

function vueOrga(code) {
  if (!code) {
    location.replace(`#/orga/${nouveauCode()}`);
    return "";
  }
  const partie = chargerPartie(code);
  if (!partie || edition) return vuePreparation(code, partie);
  store.set("orga:dernier", code);
  const l = assurerLiaison("orga", code, (rejoindre) =>
    liaisonOrga({
      rejoindre,
      partie,
      sauver: () => sauverPartie(partie),
      etatPublic: () => etatPublic(partie),
      surChange: () => !edition && location.hash === `#/orga/${code}` && rendre(),
    })
  );
  garderEcranAllume();
  const relies = l.objet?.relies() ?? new Set();
  const joueurs = Object.entries(partie.joueurs);
  return `
    <h1>${esc(partie.nom || "Votre partie")}</h1>
    <p class="doux">Préparation : le vote n'est pas encore ouvert.</p>
    ${pastilleOrga(l)}
    <div class="carte centre">
      <p class="doux">Code de la partie</p>
      <p class="code-partie">${esc(code)}</p>
      <div class="qr" data-qr="${esc(lienPartie(code))}" role="img" aria-label="QR code pour rejoindre la partie"></div>
      <p class="doux">Les joueurs scannent ce QR code, ou tapent le code dans « Rejoindre une partie ».</p>
    </div>
    <h2>Joueurs (${joueurs.length})</h2>
    ${
      joueurs.length
        ? `<ul class="joueurs">${joueurs
            .map(
              ([k, j]) =>
                `<li><span>${esc(j.prenom)}</span> <span class="etat ${relies.has(Number(k)) ? "etat-ok" : ""}">${
                  relies.has(Number(k)) ? "relié" : "hors ligne"
                }</span></li>`
            )
            .join("")}</ul>`
        : `<p class="doux">Personne pour l'instant. Les prénoms apparaîtront ici.</p>`
    }
    <h2>Candidats (${partie.candidats.length}) · top ${partie.n}</h2>
    <details class="carte"><summary>Voir la liste</summary>${listeCandidats(partie.candidats)}</details>
    <div class="actions">
      <button type="button" class="btn" id="modifier">Modifier la partie</button>
      <button type="button" class="btn btn-principal" disabled>Ouvrir le vote (bientôt)</button>
    </div>
    <p class="doux">Gardez cette page ouverte toute la soirée : c'est elle qui relie les téléphones des joueurs.</p>`;
}

function pastilleOrga(l) {
  if (l.erreur) return `<p class="pastille pastille-ko">La liaison n'a pas pu démarrer. Rechargez la page.</p>`;
  if (!l.objet) return `<p class="pastille">Connexion au réseau…</p>`;
  const n = l.objet.relies().size;
  return `<p class="pastille ${n ? "pastille-ok" : ""}">${n ? pluriel(n, "téléphone relié", "téléphones reliés") : "En attente des joueurs"}</p>`;
}

function listeCandidats(candidats) {
  return `<ul class="candidats">${candidats.map((c) => `<li>${esc(c.nom)}</li>`).join("")}</ul>`;
}

function vuePreparation(code, partie) {
  const nom = partie?.nom ?? "";
  const texte = partie ? partie.candidats.map((c) => c.nom).join("\n") : "";
  const n = partie?.n ?? 5;
  return `
    <h1>${partie ? "Modifier la partie" : "Préparer la partie"}</h1>
    <form id="form-partie" novalidate>
      <p class="doux">Partir d'un modèle, à compléter et corriger :</p>
      <div class="modeles">
        ${Object.entries(MODELES)
          .map(([cle, m]) => `<button type="button" class="btn" data-modele="${cle}">${esc(m.nom)}</button>`)
          .join("")}
      </div>
      <label for="nom">Nom de la partie</label>
      <input type="text" id="nom" maxlength="${BORNES.nomMax}" value="${esc(nom)}" placeholder="Eurovision chez Nico">
      <label for="candidats">Candidats, un par ligne</label>
      <textarea id="candidats" rows="12" spellcheck="false">${esc(texte)}</textarea>
      <p class="doux" id="compte" aria-live="polite"></p>
      <label for="n">Taille du top à pronostiquer</label>
      <input type="number" id="n" min="1" max="${BORNES.nMax}" value="${n}" inputmode="numeric">
      <p class="erreur" id="erreur" hidden></p>
      <div class="actions">
        <button type="submit" class="btn btn-principal">Enregistrer</button>
        ${partie ? `<button type="button" class="btn" id="annuler">Annuler</button>` : ""}
      </div>
    </form>`;
}

function brancherPreparation(code) {
  const form = document.getElementById("form-partie");
  if (!form) return;
  const champ = (id) => document.getElementById(id);
  const compter = () => {
    const k = lireCandidats(champ("candidats").value).length;
    champ("compte").textContent = pluriel(k, "candidat", "candidats");
  };
  compter();
  champ("candidats").addEventListener("input", compter);
  form.querySelectorAll("[data-modele]").forEach((b) =>
    b.addEventListener("click", () => {
      const m = MODELES[b.dataset.modele];
      champ("candidats").value = m.candidats.join("\n");
      champ("n").value = m.n;
      if (!champ("nom").value.trim()) champ("nom").value = m.nom;
      compter();
    })
  );
  champ("annuler")?.addEventListener("click", () => {
    edition = false;
    rendre();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const candidats = lireCandidats(champ("candidats").value);
    const erreur = champ("erreur");
    if (candidats.length < BORNES.candidatsMin) {
      erreur.textContent = `Il faut au moins ${BORNES.candidatsMin} candidats.`;
      erreur.hidden = false;
      return;
    }
    const existante = chargerPartie(code);
    const partie = existante ?? { code, phase: "preparation", joueurs: {}, pronostics: {}, resultat: null };
    partie.nom = nettoyerTexte(champ("nom").value);
    partie.candidats = candidats;
    partie.n = bornerN(champ("n").value, candidats.length);
    sauverPartie(partie);
    edition = false;
    // La liaison garde une référence à l'ancien objet : on la relance avec la partie enregistrée.
    if (liaison?.role === "orga" && liaison.code === code) {
      liaison.objet?.fermer();
      liaison = null;
    }
    rendre();
  });
}

// L'écran de l'organisateur ne doit pas se mettre en veille : la liaison s'arrêterait.
let verrou = null;
function garderEcranAllume() {
  if (verrou || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  navigator.wakeLock
    .request("screen")
    .then((v) => {
      verrou = v;
      v.addEventListener("release", () => (verrou = null));
    })
    .catch(() => {});
}
document.addEventListener("visibilitychange", () => liaison?.role === "orga" && garderEcranAllume());

// --- Joueur ------------------------------------------------------------------------------------

let statutJoueur = "accueil";

function vueJoueur(code) {
  const profil = store.get(`joueur:${code}`) ?? { jeton: nouveauJeton(), prenom: "" };
  if (!profil.prenom) {
    return `
      <h1>Rejoindre la partie</h1>
      <p class="doux">Code ${esc(code)}</p>
      <form id="form-prenom" novalidate>
        <label for="prenom">Votre prénom</label>
        <input type="text" id="prenom" maxlength="${BORNES.prenomMax}" autocomplete="given-name" required>
        <p class="erreur" id="erreur-prenom" hidden>Indiquez votre prénom.</p>
        <div class="actions"><button type="submit" class="btn btn-principal">C'est parti</button></div>
      </form>`;
  }
  store.set("joueur:dernier", code);
  const l = assurerLiaison("joueur", code, (rejoindre) =>
    liaisonJoueur({
      rejoindre,
      profil,
      sauver: () => store.set(`joueur:${code}`, profil),
      surEtat: (etat) => {
        store.set(`etat:${code}`, etat);
        if (location.hash === `#/rejoindre/${code}`) rendre();
      },
      surStatut: (s) => {
        statutJoueur = s;
        if (s === "relie") liaison && (liaison.vuRelie = true);
        if (location.hash === `#/rejoindre/${code}`) rendre();
      },
    })
  );
  const etat = lireEtat(store.get(`etat:${code}`));
  const joueurs = etat ? Object.values(etat.joueurs) : [];
  return `
    <h1>${esc(etat?.nom || `Partie ${code}`)}</h1>
    <p>Bonjour <strong>${esc(profil.prenom)}</strong> !</p>
    ${pastilleJoueur(l)}
    ${
      etat
        ? `<div class="carte">
            <p><strong>Le vote n'est pas encore ouvert.</strong> Vous classerez votre top ${etat.n} parmi ces candidats :</p>
            ${listeCandidats(etat.candidats)}
          </div>
          <h2>Joueurs (${joueurs.length})</h2>
          <p>${joueurs.map((j) => esc(j.prenom)).join(", ")}</p>`
        : `<p class="doux">La liste des candidats s'affichera dès que votre téléphone sera relié à l'organisateur.</p>`
    }`;
}

function pastilleJoueur(l) {
  if (l.erreur) return `<p class="pastille pastille-ko">La liaison n'a pas pu démarrer. Rechargez la page.</p>`;
  if (statutJoueur === "plein") return `<p class="pastille pastille-ko">La partie est complète (${BORNES.joueursMax} joueurs).</p>`;
  if (statutJoueur === "relie") return `<p class="pastille pastille-ok">Relié à l'organisateur</p>`;
  const lent = !l.vuRelie && Date.now() - l.debut > LIAISON_LENTE_MS;
  return `<p class="pastille">${statutJoueur === "accueil" ? "Connexion à l'organisateur…" : "En attente de l'organisateur…"}</p>
    ${
      lent
        ? `<p class="doux">Ça prend du temps : vérifiez que la page de l'organisateur est ouverte. Si rien ne change, essayez un autre réseau (4G/5G ou Wi-Fi) ; à défaut, l'organisateur pourra saisir votre pronostic.</p>`
        : ""
    }`;
}

function brancherJoueur(code) {
  const form = document.getElementById("form-prenom");
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const prenom = nettoyerPrenom(document.getElementById("prenom").value);
    document.getElementById("erreur-prenom").hidden = Boolean(prenom);
    if (!prenom) return;
    store.set(`joueur:${code}`, { jeton: nouveauJeton(), prenom });
    rendre();
  });
}

// --- Écrans simples ----------------------------------------------------------------------------

function vueAccueil() {
  const orga = store.get("orga:dernier");
  const partie = orga && chargerPartie(orga);
  const joueur = store.get("joueur:dernier");
  return `
    <h1>Prono Party</h1>
    <p>Pronostics entre amis pendant l'Eurovision ou Miss France. Chacun classe son top, l'appli désigne le pronostic le plus proche du résultat.</p>
    <div class="actions">
      <a class="btn btn-principal" href="#/orga">Organiser une partie</a>
      <a class="btn" href="#/rejoindre">Rejoindre une partie</a>
    </div>
    ${
      partie || joueur
        ? `<h2>Reprendre</h2><div class="actions">
            ${partie ? `<a class="btn" href="#/orga/${esc(orga)}">Ma partie « ${esc(partie.nom || orga)} » (organisateur)</a>` : ""}
            ${joueur ? `<a class="btn" href="#/rejoindre/${esc(joueur)}">La partie ${esc(joueur)} (joueur)</a>` : ""}
          </div>`
        : ""
    }`;
}

function vueSaisieCode() {
  return `
    <h1>Rejoindre une partie</h1>
    <form id="form-code" novalidate>
      <label for="code">Code de la partie</label>
      <input type="text" id="code" class="code-saisie" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" required>
      <p class="erreur" id="erreur-code" hidden>Ce code n'est pas valide : il fait 6 caractères.</p>
      <div class="actions"><button class="btn btn-principal" type="submit">Rejoindre</button></div>
    </form>`;
}

function brancherSaisieCode() {
  document.getElementById("form-code")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = lireCode(document.getElementById("code").value);
    document.getElementById("erreur-code").hidden = Boolean(code);
    if (code) location.hash = `#/rejoindre/${code}`;
  });
}

function vueRegles() {
  return `
    <h1>Règles</h1>
    <ol>
      <li>L'organisateur crée la partie et prépare la liste des candidats.</li>
      <li>Les joueurs rejoignent avec le code ou le QR code.</li>
      <li>Quand l'organisateur ouvre le vote, chacun classe son top N (par exemple le top 5 de Miss France).</li>
      <li>L'organisateur ferme le vote au début de l'annonce des résultats, puis saisit le classement réel.</li>
    </ol>
    <h2>Qui gagne ?</h2>
    <p>Pour chaque candidat de votre top, on compte l'écart entre la place que vous aviez prévue et sa vraie place. Un candidat absent du vrai top compte comme s'il était juste après le dernier. <strong>Le plus petit écart total gagne.</strong> À égalité, passe devant celui qui a trouvé le vainqueur.</p>
    <div class="carte">
      <p>Exemple, top 3, résultat réel : A, B, C.</p>
      <table>
        <thead><tr><th>Pronostic</th><th>Écarts</th><th>Total</th></tr></thead>
        <tbody>
          <tr><td>A, C, B</td><td>0 + 1 + 1</td><td><strong>2</strong></td></tr>
          <tr><td>B, A, D</td><td>1 + 1 + 1</td><td><strong>3</strong></td></tr>
          <tr><td>D, A, B</td><td>3 + 1 + 1</td><td><strong>5</strong></td></tr>
        </tbody>
      </table>
    </div>
    <p><a class="btn" href="#/">Retour</a></p>`;
}

// --- QR codes (bibliothèque chargée à la demande) ----------------------------------------------

let qrLib = null;
function chargerQr() {
  return (qrLib ??= new Promise((ok, ko) => {
    const script = document.createElement("script");
    script.src = "vendor/qrcode.min.js";
    script.onload = ok;
    script.onerror = ko;
    document.head.append(script);
  }));
}

function dessinerQr() {
  const zones = [...app.querySelectorAll("[data-qr]")];
  if (!zones.length) return;
  chargerQr()
    .then(() => {
      for (const zone of zones) {
        const qr = window.qrcode(0, "M");
        qr.addData(zone.dataset.qr);
        qr.make();
        zone.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
      }
    })
    .catch(() => zones.forEach((zone) => (zone.textContent = "QR code indisponible.")));
}

// --- Routeur -----------------------------------------------------------------------------------

let derniereRoute = null;

function rendre() {
  const [, route = "", param = ""] = location.hash.split("/");
  const code = lireCode(param);
  const vues = {
    "": vueAccueil,
    orga: () => vueOrga(code),
    rejoindre: () => (code ? vueJoueur(code) : vueSaisieCode()),
    regles: vueRegles,
  };
  const html = (vues[route] ?? vueAccueil)();
  if (!html) return;
  // Un nouveau rendu de la même page (liaison, nouveau joueur) garde l'état des <details> ouverts.
  const ouverts = [...app.querySelectorAll("details")].map((d) => d.open);
  app.innerHTML = html;
  if (derniereRoute === location.hash) app.querySelectorAll("details").forEach((d, i) => (d.open = ouverts[i] ?? d.open));
  dessinerQr();
  brancherSaisieCode();
  if (route === "orga" && code) brancherPreparation(code);
  if (route === "rejoindre" && code) brancherJoueur(code);
  document.getElementById("modifier")?.addEventListener("click", () => {
    edition = true;
    rendre();
  });
  if (derniereRoute !== location.hash) app.focus({ preventScroll: true });
  derniereRoute = location.hash;
}

window.addEventListener("hashchange", () => {
  edition = false;
  rendre();
});
rendre();
