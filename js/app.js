// Écrans et routeur (fragment d'URL « #/… »). Voir docs/specification.md.

import { nouveauCode, lireCode, lireCandidats, bornerN, nettoyerTexte, nettoyerPrenom, nouveauJeton, lireEtat, validerPronostic, BORNES } from "./partie.js";
import { classement, detail } from "./score.js";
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

let edition = false; // formulaire de la partie ouvert sur une partie existante
let correction = false; // résultat publié en cours de correction
let confirmation = null; // action à confirmer d'un second appui (« fermer-vote »)
const brouillonsSaisie = new Map(); // place → pronostic saisi par l'organisateur pour un joueur

// Une seule copie en mémoire par partie : la liaison et les écrans modifient le même objet.
const parties = new Map();
function chargerPartie(code) {
  if (!parties.has(code)) {
    const partie = store.get(`orga:${code}`);
    if (!partie) return null;
    partie.pronostics ??= {};
    parties.set(code, partie);
  }
  return parties.get(code);
}
function sauverPartie(partie) {
  parties.set(partie.code, partie);
  store.set(`orga:${partie.code}`, partie);
}

function etatPublic(partie, place) {
  const visibles = partie.phase === "clos" || partie.phase === "resultats";
  return {
    phase: partie.phase,
    nom: partie.nom,
    candidats: partie.candidats,
    n: partie.n,
    joueurs: Object.fromEntries(
      Object.entries(partie.joueurs).map(([k, j]) => [k, { prenom: j.prenom, aVote: Boolean(partie.pronostics[k]) }])
    ),
    monProno: partie.pronostics[place] ?? null,
    pronostics: visibles ? partie.pronostics : {},
    resultat: partie.phase === "resultats" ? partie.resultat : null,
  };
}

function enregistrerProno(partie, place, liste) {
  if (partie.phase !== "vote") return { ok: false, raison: partie.phase === "preparation" ? "pas-ouvert" : "clos" };
  const valide = validerPronostic(liste, partie.candidats.map((c) => c.id), partie.n);
  if (!valide || !partie.joueurs[place]) return { ok: false, raison: "invalide" };
  partie.pronostics[place] = valide;
  sauverPartie(partie);
  return { ok: true, liste: valide };
}

function demarrerOrga(code, partie) {
  return assurerLiaison("orga", code, (rejoindre) =>
    liaisonOrga({
      rejoindre,
      partie,
      sauver: () => sauverPartie(partie),
      etatPublic: (place) => etatPublic(partie, place),
      surProno: (place, liste) => enregistrerProno(partie, place, liste),
      surChange: () => !edition && location.hash === `#/orga/${code}` && rendre(),
    })
  );
}

function changerPartie(partie) {
  sauverPartie(partie);
  liaison?.role === "orga" && liaison.code === partie.code && liaison.objet?.diffuser();
  rendre();
}

const PHASE_ORGA = {
  preparation: "Préparation : le vote n'est pas encore ouvert.",
  vote: "Le vote est ouvert.",
  clos: "Le vote est clos. Saisissez le classement réel au fil de l'annonce.",
  resultats: "Résultats publiés.",
};

function vueOrga(code, sousRoute, place) {
  if (!code) {
    location.replace(`#/orga/${nouveauCode()}`);
    return "";
  }
  const partie = chargerPartie(code);
  if (!partie || edition) return vuePreparation(code, partie);
  store.set("orga:dernier", code);
  const l = demarrerOrga(code, partie);
  garderEcranAllume();
  if (sousRoute === "saisie" && partie.joueurs[place]) return vueSaisieOrga(partie, place);
  const relies = l.objet?.relies() ?? new Set();
  const joueurs = Object.entries(partie.joueurs);
  const votants = joueurs.filter(([k]) => partie.pronostics[k]).length;
  const ouvert = partie.phase === "preparation" || partie.phase === "vote";
  return `
    <h1>${esc(partie.nom || "Votre partie")}</h1>
    <p class="phase">${PHASE_ORGA[partie.phase]}</p>
    ${pastilleOrga(l)}
    ${partie.phase === "clos" || (partie.phase === "resultats" && correction) ? blocResultatOrga(partie) : ""}
    ${partie.phase === "resultats" && !correction ? blocClassement(partie, partie.resultat, null) : ""}
    ${
      ouvert
        ? `<details class="carte centre" ${partie.phase === "preparation" ? "open" : ""}>
            <summary>Code de la partie : ${esc(code)}</summary>
            <p class="code-partie">${esc(code)}</p>
            <div class="qr" data-qr="${esc(lienPartie(code))}" role="img" aria-label="QR code pour rejoindre la partie"></div>
            <p class="doux">Les joueurs scannent ce QR code, ou tapent le code dans « Rejoindre une partie ».</p>
          </details>`
        : ""
    }
    <h2>Joueurs (${joueurs.length})${partie.phase === "preparation" ? "" : ` · ${votants} ${votants > 1 ? "ont voté" : "a voté"}`}</h2>
    ${
      joueurs.length
        ? `<ul class="joueurs">${joueurs.map(([k, j]) => ligneJoueurOrga(partie, Number(k), j, relies)).join("")}</ul>`
        : `<p class="doux">Personne pour l'instant. Les prénoms apparaîtront ici.</p>`
    }
    ${
      ouvert
        ? `<form id="form-sans-tel" class="en-ligne" novalidate>
            <label for="sans-tel">Ajouter un joueur sans téléphone</label>
            <div class="en-ligne-champs">
              <input type="text" id="sans-tel" maxlength="${BORNES.prenomMax}" placeholder="Prénom">
              <button type="submit" class="btn">Ajouter</button>
            </div>
          </form>`
        : ""
    }
    ${partie.phase === "clos" || partie.phase === "resultats" ? blocPronostics(partie, partie.resultat && !correction ? partie.resultat : null) : ""}
    <h2>Candidats (${partie.candidats.length}) · top ${partie.n}</h2>
    <details class="carte"><summary>Voir la liste</summary>${listeCandidats(partie.candidats)}</details>
    <div class="actions">${actionsOrga(partie)}</div>
    <p class="doux">Gardez cette page ouverte toute la soirée : c'est elle qui relie les téléphones des joueurs.</p>`;
}

function ligneJoueurOrga(partie, k, j, relies) {
  const tel = !j.jeton ? "sans téléphone" : relies.has(k) ? "relié" : "hors ligne";
  const vote = partie.phase === "preparation" ? "" : partie.pronostics[k] ? " · a voté" : " · pas encore voté";
  const saisir =
    partie.phase === "vote"
      ? ` <a class="petit-lien" href="#/orga/${esc(partie.code)}/saisie/${k}">${partie.pronostics[k] ? "Modifier" : "Saisir"} son pronostic</a>`
      : "";
  return `<li><span>${esc(j.prenom)}</span><span class="etat ${relies.has(k) ? "etat-ok" : ""}">${tel}${vote}${saisir}</span></li>`;
}

function actionsOrga(partie) {
  switch (partie.phase) {
    case "preparation":
      return `<button type="button" class="btn" data-action="modifier">Modifier la partie</button>
        <button type="button" class="btn btn-principal" data-action="ouvrir-vote">Ouvrir le vote</button>`;
    case "vote":
      return confirmation === "fermer-vote"
        ? `<button type="button" class="btn btn-danger" data-action="fermer-vote">Confirmer : fermer le vote</button>
           <p class="doux">Les pronostics seront figés. Appuyez à nouveau pour confirmer.</p>`
        : `<button type="button" class="btn btn-principal" data-action="fermer-vote">Fermer le vote</button>
           <p class="doux">Fermez le vote au début de l'annonce des résultats.</p>`;
    case "resultats":
      return correction ? "" : `<button type="button" class="btn" data-action="corriger">Corriger le résultat</button>`;
    default:
      return "";
  }
}

function blocResultatOrga(partie) {
  const liste = lireBrouillon("resultat", partie.code);
  const complet = liste.length === partie.n;
  return `
    <section class="carte">
      <h2>Classement réel (top ${partie.n})</h2>
      ${vueTop("resultat", partie.candidats, partie.n, liste)}
      <div class="actions">
        <button type="button" class="btn btn-principal" data-action="publier" ${complet ? "" : "disabled"}>Publier les résultats</button>
        ${correction ? `<button type="button" class="btn" data-action="annuler-correction">Annuler</button>` : ""}
      </div>
    </section>`;
}

function vueSaisieOrga(partie, place) {
  const prenom = partie.joueurs[place].prenom;
  if (partie.phase !== "vote") {
    return `<h1>Pronostic de ${esc(prenom)}</h1><p>Le vote n'est pas ouvert.</p><p><a class="btn" href="#/orga/${esc(partie.code)}">Retour</a></p>`;
  }
  const liste = lireBrouillon(`saisie:${place}`, partie.code);
  return `
    <h1>Pronostic de ${esc(prenom)}</h1>
    <p class="doux">Saisie par l'organisateur, par exemple quand le téléphone du joueur n'arrive pas à se relier.</p>
    ${vueTop(`saisie:${place}`, partie.candidats, partie.n, liste)}
    <div class="actions">
      <button type="button" class="btn btn-principal" data-action="enregistrer-saisie" data-place="${place}" ${liste.length === partie.n ? "" : "disabled"}>Enregistrer</button>
      <a class="btn" href="#/orga/${esc(partie.code)}">Annuler</a>
    </div>`;
}

function pastilleOrga(l) {
  if (l.erreur) return `<p class="pastille pastille-ko">La liaison n'a pas pu démarrer. Rechargez la page.</p>`;
  if (!l.objet) return `<p class="pastille">Connexion au réseau…</p>`;
  const n = l.objet.relies().size;
  return `<p class="pastille ${n ? "pastille-ok" : ""}">${n ? pluriel(n, "téléphone relié", "téléphones reliés") : "Aucun téléphone relié"}</p>`;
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
    const partie = chargerPartie(code) ?? { code, phase: "preparation", joueurs: {}, pronostics: {}, resultat: null };
    if (partie.phase !== "preparation") return;
    partie.nom = nettoyerTexte(champ("nom").value);
    partie.candidats = candidats;
    partie.n = bornerN(champ("n").value, candidats.length);
    edition = false;
    changerPartie(partie);
  });
}

function brancherOrga(code) {
  document.getElementById("form-sans-tel")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const partie = chargerPartie(code);
    const prenom = nettoyerPrenom(document.getElementById("sans-tel").value);
    const prises = Object.keys(partie.joueurs).map(Number);
    if (!prenom || prises.length >= BORNES.joueursMax) return;
    partie.joueurs[prises.length ? Math.max(...prises) + 1 : 1] = { prenom };
    changerPartie(partie);
  });
}

function actionOrga(action, bouton, code) {
  const partie = chargerPartie(code);
  if (!partie) return;
  if (action !== "fermer-vote") confirmation = null;
  switch (action) {
    case "modifier":
      edition = true;
      return rendre();
    case "ouvrir-vote":
      if (partie.phase !== "preparation") return;
      partie.phase = "vote";
      return changerPartie(partie);
    case "fermer-vote":
      if (partie.phase !== "vote") return;
      if (confirmation !== "fermer-vote") {
        confirmation = "fermer-vote";
        setTimeout(() => {
          if (confirmation === "fermer-vote") {
            confirmation = null;
            rendre();
          }
        }, 5000);
        return rendre();
      }
      confirmation = null;
      partie.phase = "clos";
      return changerPartie(partie);
    case "publier": {
      const liste = lireBrouillon("resultat", code);
      if (liste.length !== partie.n || (partie.phase !== "clos" && partie.phase !== "resultats")) return;
      partie.resultat = liste;
      partie.brouillonResultat = null;
      partie.phase = "resultats";
      correction = false;
      return changerPartie(partie);
    }
    case "corriger":
      correction = true;
      partie.brouillonResultat = [...partie.resultat];
      return rendre();
    case "annuler-correction":
      correction = false;
      partie.brouillonResultat = null;
      return rendre();
    case "enregistrer-saisie": {
      const place = Number(bouton.dataset.place);
      const rep = enregistrerProno(partie, place, lireBrouillon(`saisie:${place}`, code));
      if (rep.ok) {
        brouillonsSaisie.delete(place);
        liaison?.objet?.diffuser?.();
        location.hash = `#/orga/${code}`;
      }
      return;
    }
  }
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

// --- Classement d'un top (joueur, organisateur) --------------------------------------------------

/** Brouillon d'un top selon sa cible : « joueur », « resultat » ou « saisie:<place> ». */
function lireBrouillon(cible, code) {
  if (cible === "joueur") {
    const profil = chargerProfil(code);
    return profil.brouillon ?? profil.recu ?? lireEtat(store.get(`etat:${code}`))?.monProno ?? [];
  }
  const partie = chargerPartie(code);
  if (cible === "resultat") return partie.brouillonResultat ?? partie.resultat ?? [];
  const place = Number(cible.split(":")[1]);
  return brouillonsSaisie.get(place) ?? partie.pronostics[place] ?? [];
}

function ecrireBrouillon(cible, code, liste) {
  if (cible === "joueur") {
    const profil = chargerProfil(code);
    profil.brouillon = liste;
    sauverProfil(code, profil);
  } else if (cible === "resultat") {
    const partie = chargerPartie(code);
    partie.brouillonResultat = liste;
    sauverPartie(partie);
  } else {
    brouillonsSaisie.set(Number(cible.split(":")[1]), liste);
  }
}

function vueTop(cible, candidats, n, liste) {
  const nom = new Map(candidats.map((c) => [c.id, c.nom]));
  const plein = liste.length >= n;
  const bouton = (action, i, signe, libelle, inactif) =>
    `<button type="button" class="mini" data-action="${action}" data-cible="${esc(cible)}" data-i="${i}" aria-label="${esc(libelle)}" ${inactif ? "disabled" : ""}>${signe}</button>`;
  const places = Array.from({ length: n }, (_, i) => {
    const id = liste[i];
    if (!id) return `<li class="top-libre">Place libre</li>`;
    const c = nom.get(id);
    return `<li><span class="top-nom">${esc(c)}</span><span class="top-actions">
        ${bouton("top-monter", i, "↑", `Monter ${c}`, i === 0)}
        ${bouton("top-descendre", i, "↓", `Descendre ${c}`, i === liste.length - 1)}
        ${bouton("top-retirer", i, "✕", `Retirer ${c}`, false)}
      </span></li>`;
  }).join("");
  const restants = candidats.filter((c) => !liste.includes(c.id));
  return `
    <ol class="top">${places}</ol>
    <p class="doux">${plein ? "Votre top est complet. Retirez un candidat pour en placer un autre." : "Touchez un candidat pour l'ajouter à la première place libre."}</p>
    <div class="choix">${restants
      .map((c) => `<button type="button" class="choix-btn" data-action="top-ajouter" data-cible="${esc(cible)}" data-id="${esc(c.id)}" ${plein ? "disabled" : ""}>${esc(c.nom)}</button>`)
      .join("")}</div>`;
}

function actionTop(action, bouton, code) {
  const cible = bouton.dataset.cible;
  const liste = [...lireBrouillon(cible, code)];
  const i = Number(bouton.dataset.i);
  if (action === "top-ajouter") liste.push(bouton.dataset.id);
  if (action === "top-retirer") liste.splice(i, 1);
  if (action === "top-monter" && i > 0) [liste[i - 1], liste[i]] = [liste[i], liste[i - 1]];
  if (action === "top-descendre" && i < liste.length - 1) [liste[i + 1], liste[i]] = [liste[i], liste[i + 1]];
  ecrireBrouillon(cible, code, [...new Set(liste)]);
  rendre();
}

// --- Pronostics et classement (joueur, organisateur) ---------------------------------------------

const nomsCandidats = (candidats) => new Map(candidats.map((c) => [c.id, c.nom]));

/** partie : { candidats, joueurs, pronostics } ; resultat : top réel ou null (pas encore publié). */
function blocPronostics(partie, resultat) {
  const noms = nomsCandidats(partie.candidats);
  const lignes = Object.entries(partie.joueurs)
    .filter(([k]) => partie.pronostics[k])
    .map(([k, j]) => {
      const prono = partie.pronostics[k];
      const ecarts = resultat ? detail(prono, resultat) : null;
      return `<li><strong>${esc(j.prenom)}</strong> : ${prono
        .map((id, i) => `${esc(noms.get(id))}${ecarts ? ` <span class="doux">(${ecarts[i].ecart})</span>` : ""}`)
        .join(", ")}</li>`;
    });
  return `<h2>Les pronostics</h2>${lignes.length ? `<ul class="pronos">${lignes.join("")}</ul>` : `<p class="doux">Aucun pronostic.</p>`}`;
}

function blocClassement(partie, resultat, maPlace) {
  const noms = nomsCandidats(partie.candidats);
  const lignes = classement(partie.pronostics, resultat);
  const premiers = lignes.filter((l) => l.rang === 1).map((l) => partie.joueurs[l.place]?.prenom).filter(Boolean);
  return `
    <section class="carte podium">
      ${premiers.length ? `<p class="vainqueur">🏆 ${premiers.map(esc).join(" et ")}</p>` : `<p>Personne n'a voté.</p>`}
      <table>
        <thead><tr><th>Rang</th><th>Joueur</th><th>Écart</th></tr></thead>
        <tbody>${lignes
          .map(
            (l) =>
              `<tr class="${l.place === maPlace ? "moi" : ""}"><td>${l.rang}</td><td>${esc(partie.joueurs[l.place]?.prenom ?? "?")}${
                l.vainqueurTrouve ? ` <span class="doux" title="A trouvé le vainqueur">★</span>` : ""
              }</td><td>${l.ecart}</td></tr>`
          )
          .join("")}</tbody>
      </table>
      <h2>Le vrai classement</h2>
      <ol>${resultat.map((id) => `<li>${esc(noms.get(id))}</li>`).join("")}</ol>
    </section>`;
}

// --- Joueur ------------------------------------------------------------------------------------

let statutJoueur = "accueil";

const profils = new Map();
function chargerProfil(code) {
  if (!profils.has(code)) profils.set(code, store.get(`joueur:${code}`) ?? { jeton: nouveauJeton(), prenom: "" });
  return profils.get(code);
}
function sauverProfil(code, profil) {
  profils.set(code, profil);
  store.set(`joueur:${code}`, profil);
}

const memeListe = (a, b) => Boolean(a && b) && JSON.stringify(a) === JSON.stringify(b);

function vueJoueur(code) {
  const profil = chargerProfil(code);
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
  const surCettePage = () => location.hash === `#/rejoindre/${code}`;
  const l = assurerLiaison("joueur", code, (rejoindre) =>
    liaisonJoueur({
      rejoindre,
      profil,
      sauver: () => sauverProfil(code, profil),
      surEtat: (etat) => {
        store.set(`etat:${code}`, etat);
        if (surCettePage()) rendre();
      },
      surStatut: (s) => {
        statutJoueur = s;
        if (s === "relie") l.vuRelie = true;
        if (surCettePage()) rendre();
      },
      surRecu: () => surCettePage() && rendre(),
    })
  );
  const etat = lireEtat(store.get(`etat:${code}`));
  return `
    <h1>${esc(etat?.nom || `Partie ${code}`)}</h1>
    <p>Bonjour <strong>${esc(profil.prenom)}</strong> !</p>
    ${pastilleJoueur(l)}
    ${etat ? corpsJoueur(code, profil, etat) : `<p class="doux">La liste des candidats s'affichera dès que votre téléphone sera relié à l'organisateur.</p>`}`;
}

function corpsJoueur(code, profil, etat) {
  const joueurs = Object.values(etat.joueurs);
  const noms = nomsCandidats(etat.candidats);
  const maPlace = profil.place;
  const listeJoueurs = `<h2>Joueurs (${joueurs.length})</h2><p>${joueurs.map((j) => esc(j.prenom)).join(", ")}</p>`;
  const monProno = (liste) =>
    liste ? `<ol>${liste.map((id) => `<li>${esc(noms.get(id))}</li>`).join("")}</ol>` : `<p>Vous n'avez pas voté.</p>`;
  switch (etat.phase) {
    case "preparation":
      return `<div class="carte">
          <p><strong>Le vote n'est pas encore ouvert.</strong> Vous classerez votre top ${etat.n} parmi ces candidats :</p>
          ${listeCandidats(etat.candidats)}
        </div>${listeJoueurs}`;
    case "vote": {
      const liste = lireBrouillon("joueur", code);
      const complet = liste.length === etat.n;
      return `<div class="carte">
          <p class="phase">Le vote est ouvert : classez votre top ${etat.n}.</p>
          ${vueTop("joueur", etat.candidats, etat.n, liste)}
          ${etatEnvoi(profil, liste, etat)}
          <div class="actions"><button type="button" class="btn btn-principal" data-action="envoyer-prono" ${complet ? "" : "disabled"}>Envoyer mon pronostic</button></div>
        </div>${listeJoueurs}`;
    }
    case "clos":
      return `<p class="phase">Le vote est clos. Place aux résultats !</p>
        <div class="carte"><h2>Votre pronostic</h2>${monProno(etat.monProno)}</div>
        ${blocPronostics(etat, null)}`;
    case "resultats":
      return `${blocClassement(etat, etat.resultat, maPlace)}
        ${etat.monProno ? `<div class="carte"><h2>Votre détail</h2>${tableDetail(etat.monProno, etat.resultat, noms)}</div>` : ""}
        ${blocPronostics(etat, etat.resultat)}`;
    default:
      return "";
  }
}

function etatEnvoi(profil, liste, etat) {
  if (profil.refus) return `<p class="erreur">L'organisateur n'a pas accepté ce pronostic${profil.refus === "clos" ? " : le vote est clos" : ""}.</p>`;
  const recu = profil.recu ?? etat.monProno;
  if (memeListe(recu, liste)) return `<p class="ok">✓ Pronostic reçu par l'organisateur. Vous pouvez le modifier jusqu'à la clôture.</p>`;
  if (memeListe(profil.envoye, liste)) return `<p class="doux">Envoi en cours…</p>`;
  if (recu) return `<p class="erreur">Vous avez modifié votre pronostic : renvoyez-le.</p>`;
  return "";
}

function tableDetail(prono, resultat, noms) {
  const lignes = detail(prono, resultat);
  const total = lignes.reduce((s, l) => s + l.ecart, 0);
  return `<table>
      <thead><tr><th>Candidat</th><th>Prévu</th><th>Réel</th><th>Écart</th></tr></thead>
      <tbody>${lignes
        .map((l) => `<tr><td>${esc(noms.get(l.id))}</td><td>${l.prevue}</td><td>${l.horsTop ? "hors top" : l.reelle}</td><td>${l.ecart}</td></tr>`)
        .join("")}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td><strong>${total}</strong></td></tr></tfoot>
    </table>`;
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
    sauverProfil(code, { jeton: nouveauJeton(), prenom });
    rendre();
  });
}

function actionJoueur(action, code) {
  if (action !== "envoyer-prono") return;
  const etat = lireEtat(store.get(`etat:${code}`));
  const liste = lireBrouillon("joueur", code);
  if (!etat || liste.length !== etat.n || liaison?.role !== "joueur" || !liaison.objet) return;
  liaison.objet.envoyerProno(liste);
  rendre();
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
  const [, route = "", param = "", sousRoute = "", place = ""] = location.hash.split("/");
  const code = lireCode(param);
  const vues = {
    "": vueAccueil,
    orga: () => vueOrga(code, sousRoute, Number(place)),
    rejoindre: () => (code ? vueJoueur(code) : vueSaisieCode()),
    regles: vueRegles,
  };
  const html = (vues[route] ?? vueAccueil)();
  if (!html) return;
  // Un nouveau rendu de la même page (liaison, nouveau joueur) garde l'état des <details> ouverts
  // et la position de défilement.
  const meme = derniereRoute === location.hash;
  const ouverts = [...app.querySelectorAll("details")].map((d) => d.open);
  const defilement = window.scrollY;
  app.innerHTML = html;
  if (meme) {
    app.querySelectorAll("details").forEach((d, i) => (d.open = ouverts[i] ?? d.open));
    window.scrollTo(0, defilement);
  }
  dessinerQr();
  brancherSaisieCode();
  if (route === "orga" && code) {
    brancherPreparation(code);
    brancherOrga(code);
  }
  if (route === "rejoindre" && code) brancherJoueur(code);
  if (!meme) app.focus({ preventScroll: true });
  derniereRoute = location.hash;
}

// Boutons : un seul écouteur, l'action est dans data-action.
app.addEventListener("click", (e) => {
  const bouton = e.target.closest("[data-action]");
  if (!bouton || bouton.disabled) return;
  const [, route = "", param = ""] = location.hash.split("/");
  const code = lireCode(param);
  if (!code) return;
  const action = bouton.dataset.action;
  if (action.startsWith("top-")) return actionTop(action, bouton, code);
  if (route === "orga") return actionOrga(action, bouton, code);
  if (route === "rejoindre") return actionJoueur(action, code);
});

window.addEventListener("hashchange", () => {
  edition = false;
  correction = false;
  confirmation = null;
  rendre();
});
rendre();
