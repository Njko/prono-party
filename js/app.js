// Écrans et routeur (fragment d'URL « #/… »). Voir docs/specification.md.

import { nouveauCode, lireCode, lireCandidats, bornerN, nettoyerTexte, nettoyerPrenom, memePrenom, nouveauJeton, lireEtat, validerProno, reporterBrouillon, modeDe, avecOrdre, BORNES, PHASES } from "./partie.js";
import { classement, classementSansOrdre, detail, heureEnTete } from "./score.js";
import { LOTO_DEFAUT, BORNES_LOTO, lireReglesLoto, validerGrille, lireTirage, tirerBoule, grilleFlash, tirageFini, resultatTirage, bonsNumeros, classementLoto } from "./loto.js";
import { MODELES } from "./modeles.js";
import { liaisonOrga, liaisonJoueur, apercuPartie, rejoindreTrystero } from "./liaison.js";

const app = document.getElementById("app");

// Au-delà, on suggère que le réseau bloque peut-être la liaison.
const LIAISON_LENTE_MS = 20000;
// Sans aperçu de la partie après ce délai, l'écran pour rejoindre dit qu'il s'en passera.
const APERCU_LENT_MS = 10000;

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
  /** Renvoie false si l'enregistrement a échoué (stockage plein ou interdit). */
  set(cle, valeur) {
    try {
      localStorage.setItem(`prono:${cle}`, JSON.stringify(valeur));
      return true;
    } catch {
      return false; // la partie continue en mémoire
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
const brouillonsSaisie = new Map(); // place → pronostic saisi par l'organisateur pour un joueur
const grillesSaisie = new Map(); // place → grille de loto saisie par l'organisateur pour un joueur

// Une seule copie en mémoire par partie : la liaison et les écrans modifient le même objet.
const parties = new Map();
function chargerPartie(code) {
  if (!parties.has(code)) {
    const partie = store.get(`orga:${code}`);
    if (!partie) return null;
    partie.pronostics ??= {};
    partie.enTete ??= {};
    parties.set(code, partie);
  }
  return parties.get(code);
}
// Échec du dernier enregistrement de la partie : l'organisateur est prévenu, car tout serait perdu
// au rechargement de la page.
let sauvegardeKo = false;
function sauverPartie(partie) {
  parties.set(partie.code, partie);
  const ok = store.set(`orga:${partie.code}`, partie);
  if (ok === sauvegardeKo) {
    sauvegardeKo = !ok;
    if (location.hash.startsWith(`#/orga/${partie.code}`)) queueMicrotask(rendre);
  }
}

// Une partie ne s'organise que dans un seul onglet du navigateur : deux onglets auraient chacun leur
// copie et le dernier qui enregistre effacerait les pronostics reçus par l'autre. Verrou Web Locks
// gardé tant que l'onglet est ouvert ; un second onglet attend et prend le relais à la fermeture du
// premier, en relisant la partie enregistrée.
const verrous = new Map(); // code → "attente" | "ok" | "pris"
function prendreVerrou(code) {
  if (verrous.has(code)) return verrous.get(code);
  if (!navigator.locks?.request) {
    verrous.set(code, "ok");
    return "ok";
  }
  const nom = `prono-party:orga:${code}`;
  const tenir = () => {
    verrous.set(code, "ok");
    parties.delete(code); // copie peut-être dépassée : on relit l'enregistrement
    rendre();
    return new Promise(() => {}); // gardé jusqu'à la fermeture de l'onglet
  };
  const ouvert = () => {
    verrous.set(code, "ok");
    rendre();
  };
  verrous.set(code, "attente");
  navigator.locks
    .request(nom, { ifAvailable: true }, (verrou) => {
      if (verrou) return tenir();
      verrous.set(code, "pris");
      rendre();
      navigator.locks.request(nom, tenir).catch(ouvert);
    })
    .catch(ouvert);
  return "attente";
}

function vueVerrou(code, etat) {
  if (etat === "attente") return `<p class="doux">Ouverture de la partie…</p>`;
  return `
    <p class="surtitre">Organisateur · partie ${esc(code)}</p>
    <h1>Partie déjà ouverte</h1>
    <div class="statut-envoi statut-ko" role="alert">
      <strong>Cette partie est déjà ouverte dans un autre onglet ou une autre fenêtre de ce navigateur.</strong>
      <span>Une seule page doit relier les joueurs, sinon des pronostics pourraient être perdus. Fermez l'autre onglet : cette page prendra le relais toute seule.</span>
    </div>`;
}

function etatPublic(partie, place) {
  const visibles = partie.phase === "clos" || partie.phase === "resultats";
  return {
    phase: partie.phase,
    mode: modeDe(partie),
    ordre: avecOrdre(partie),
    loto: partie.loto ?? null,
    tirage: partie.phase === "clos" || partie.phase === "resultats" ? (partie.tirage ?? null) : null,
    nom: partie.nom,
    candidats: partie.candidats,
    n: partie.n,
    joueurs: Object.fromEntries(
      Object.entries(partie.joueurs).map(([k, j]) => [k, { prenom: j.prenom, aVote: Boolean(partie.pronostics[k]) }])
    ),
    monProno: partie.pronostics[place] ?? null,
    pronostics: visibles ? partie.pronostics : {},
    enTete: visibles ? partie.enTete : {},
    resultat: partie.phase === "resultats" ? partie.resultat : null,
  };
}

function enregistrerProno(partie, place, liste) {
  if (partie.phase !== "vote") return { ok: false, raison: partie.phase === "preparation" ? "pas-ouvert" : "clos" };
  const valide = validerProno(liste, partie);
  if (!valide || !partie.joueurs[place]) return { ok: false, raison: "invalide" };
  // Heure de réception chez l'organisateur (ou de sa saisie pour un joueur sans téléphone), jamais
  // celle du téléphone : elle sert à départager les ex aequo (js/score.js).
  partie.enTete ??= {};
  partie.enTete[place] = heureEnTete(partie.pronostics[place], partie.enTete[place], valide, Date.now());
  partie.pronostics[place] = valide;
  sauverPartie(partie);
  return { ok: true, liste: valide };
}

/** Vrai si l'on connaît le jeu de la partie (mode, candidats) : faux en début de récupération. */
const jeuConnu = (partie) => Boolean(partie.mode || partie.candidats?.length);

/**
 * Partie récupérée sur un autre appareil (partie.reprise) : reconstituée à partir des sauvegardes
 * envoyées par les téléphones des joueurs (copie de l'état reçu de l'ancien organisateur et dernier
 * pronostic accusé). La première sauvegarde valable donne les candidats, la taille du top, le nom et
 * la phase ; les suivantes complètent joueurs et pronostics, et font avancer la phase si une copie
 * est plus récente. Un pronostic déjà connu n'est jamais remplacé ici. Renvoie true si la partie a changé.
 */
function restaurer(partie, place, data) {
  if (!partie.reprise) return false;
  const etat = lireEtat(data?.etat);
  let change = false;
  if (etat && !jeuConnu(partie)) {
    Object.assign(partie, {
      mode: etat.mode,
      ordre: etat.ordre,
      loto: etat.loto,
      tirage: etat.tirage,
      nom: etat.nom,
      candidats: etat.candidats,
      n: etat.n,
      phase: etat.phase,
      resultat: etat.resultat,
    });
    change = true;
  }
  const memeJeu = (a, b) =>
    a.mode === modeDe(b) && JSON.stringify(a.candidats) === JSON.stringify(b.candidats) && a.n === b.n && JSON.stringify(a.loto) === JSON.stringify(b.loto ?? null);
  const compatible = etat && jeuConnu(partie) && memeJeu(etat, partie);
  if (compatible) {
    if (PHASES.indexOf(etat.phase) > PHASES.indexOf(partie.phase)) {
      partie.phase = etat.phase;
      if (etat.resultat) partie.resultat = etat.resultat;
      change = true;
    }
    // Loto : un téléphone a vu plus de boules tirées que la copie actuelle.
    if (etat.tirage && etat.tirage.numeros.length + (etat.tirage.bonus ? 1 : 0) > (partie.tirage?.numeros.length ?? 0) + (partie.tirage?.bonus ? 1 : 0)) {
      partie.tirage = etat.tirage;
      change = true;
    }
    for (const [k, j] of Object.entries(etat.joueurs)) {
      if (partie.joueurs[k]) continue;
      partie.joueurs[k] = { prenom: j.prenom };
      change = true;
    }
    partie.enTete ??= {};
    for (const [k, liste] of Object.entries(etat.pronostics)) {
      if (partie.pronostics[k] || !partie.joueurs[k]) continue;
      partie.pronostics[k] = liste;
      if (etat.enTete[k]) partie.enTete[k] = etat.enTete[k];
      change = true;
    }
  }
  if (jeuConnu(partie) && partie.joueurs[place] && !partie.pronostics[place]) {
    const liste = validerProno(data?.recu, partie) ?? (compatible ? etat.monProno : null);
    if (liste) {
      partie.pronostics[place] = liste;
      partie.enTete ??= {};
      // Heure du téléphone, faute de mieux : l'ancien organisateur, qui avait l'heure exacte, est perdu.
      const heure = Number(data?.recuA);
      partie.enTete[place] = Number.isFinite(heure) && heure > 0 ? Math.min(heure, Date.now()) : Date.now();
      change = true;
    }
  }
  if (change) sauverPartie(partie);
  return change;
}

function demarrerOrga(code, partie) {
  return assurerLiaison("orga", code, (rejoindre) =>
    liaisonOrga({
      rejoindre,
      partie,
      sauver: () => sauverPartie(partie),
      etatPublic: (place) => etatPublic(partie, place),
      surProno: (place, liste) => enregistrerProno(partie, place, liste),
      surSauvegarde: (place, data) => restaurer(partie, place, data),
      surChange: () => !edition && location.hash === `#/orga/${code}` && rendre(),
      apercu: () => apercuPublic(partie),
    })
  );
}

/** Aperçu envoyé aux téléphones qui n'ont pas encore rejoint (js/liaison.js) ; rien si le jeu est inconnu. */
function apercuPublic(partie) {
  if (!jeuConnu(partie)) return null;
  const loto = modeDe(partie) === "loto";
  return {
    phase: partie.phase,
    mode: modeDe(partie),
    nom: partie.nom,
    joueurs: Object.keys(partie.joueurs).length,
    ...(loto ? { loto: partie.loto ?? null } : { ordre: avecOrdre(partie), candidats: partie.candidats.length, n: partie.n }),
  };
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

const BADGES_PHASE = {
  preparation: ["badge", "Avant le vote"],
  vote: ["badge badge-live", "Vote ouvert"],
  clos: ["badge badge-or", "Vote clos"],
  resultats: ["badge badge-accent", "Résultats"],
};
function badgePhase(phase, annonce = false) {
  const [classe, texte] = BADGES_PHASE[phase] ?? BADGES_PHASE.preparation;
  return `<span class="${classe}"${annonce ? ' data-annonce="phase"' : ""}>${texte}</span>`;
}

const initiale = (prenom) => esc(([...String(prenom)][0] ?? "?").toUpperCase());
const avatar = (prenom) => `<span class="avatar" aria-hidden="true">${initiale(prenom)}</span>`;

function vueOrga(code, sousRoute, place) {
  if (!code) {
    location.replace(`#/orga/${nouveauCode()}`);
    return "";
  }
  if (!edition && store.get(`orga:${code}`)) {
    const verrou = prendreVerrou(code);
    if (verrou !== "ok") return vueVerrou(code, verrou);
  }
  const partie = chargerPartie(code);
  if (!partie || edition) return vuePreparation(code, partie);
  store.set("orga:dernier", code);
  const l = demarrerOrga(code, partie);
  garderEcranAllume();
  if (l.objet?.enPause?.()) return vuePauseOrga(code);
  if (partie.reprise && !jeuConnu(partie)) return vueAttenteReprise(code, l);
  if (sousRoute === "saisie" && partie.joueurs[place]) return vueSaisieOrga(partie, place);
  const relies = l.objet?.relies() ?? new Set();
  const joueurs = Object.entries(partie.joueurs);
  const votants = joueurs.filter(([k]) => partie.pronostics[k]).length;
  const ouvert = partie.phase === "preparation" || partie.phase === "vote";
  const loto = modeDe(partie) === "loto";
  return `
    <header class="entete">
      <p class="surtitre">Organisateur · partie ${esc(code)}</p>
      <h1>${esc(partie.nom || "Votre partie")}</h1>
      <div class="statuts">${badgePhase(partie.phase)}${pastilleOrga(l)}</div>
      <p class="doux" data-annonce="phase">${loto && partie.phase === "clos" ? "Le vote est clos. Place au tirage !" : PHASE_ORGA[partie.phase]}</p>
      ${
        l.objet?.autreHote?.()
          ? `<div class="statut-envoi statut-ko" role="alert"><strong>Une autre page d'organisateur est ouverte pour cette partie</strong><span>${
              l.objet.autreEnPause()
                ? "Sur un autre onglet ou un autre appareil. Elle est en pause : c'est cette page-ci qui organise. Vous pouvez fermer l'autre."
                : "Sur un autre onglet ou un autre appareil. Fermez-en une pour que les joueurs ne reçoivent pas d'informations contradictoires."
            }</span></div>`
          : ""
      }
      ${
        sauvegardeKo
          ? `<div class="statut-envoi statut-ko" role="alert"><strong>Vos votes ne sont pas sauvegardés sur cet appareil</strong><span>Ne fermez pas et ne rechargez pas cette page : tout serait perdu. Le navigateur refuse l'enregistrement (navigation privée ou stockage plein).</span></div>`
          : ""
      }
      ${
        partie.reprise
          ? `<p class="doux">Partie récupérée grâce aux téléphones des joueurs : leurs pronostics arrivent à mesure qu'ils se reconnectent. Ceux des joueurs sans téléphone sont à ressaisir.</p>`
          : ""
      }
    </header>
    ${loto && partie.phase === "clos" ? blocTirageOrga(partie) : ""}
    ${!loto && (partie.phase === "clos" || (partie.phase === "resultats" && correction)) ? blocResultatOrga(partie) : ""}
    ${partie.phase === "resultats" && !correction ? blocClassement(partie, partie.resultat, null) : ""}
    ${
      ouvert
        ? `<details class="carte billet centre" ${partie.phase === "preparation" ? "open" : ""}>
            <summary>Code de la partie : ${esc(code)}</summary>
            <p class="code-partie">${esc(code)}</p>
            <div class="qr" data-qr="${esc(lienPartie(code))}" role="img" aria-label="QR code pour rejoindre la partie"></div>
            <p class="doux">Les joueurs scannent ce QR code, ou tapent le code dans « Rejoindre une partie ».</p>
            <div class="actions centre">
              <button type="button" class="btn" data-action="partager-lien">${"share" in navigator ? "Partager le lien de la partie" : "Copier le lien de la partie"}</button>
            </div>
            <p class="doux" data-annonce="partage">${partageFait ? esc(partageFait) : ""}</p>
          </details>`
        : ""
    }
    <h2 data-annonce="joueurs">Joueurs (${joueurs.length})${partie.phase === "preparation" ? "" : ` · ${votants} ${votants > 1 ? "ont voté" : "a voté"}`}</h2>
    ${
      joueurs.length
        ? `<ul class="joueurs liste-carte" role="list">${joueurs.map(([k, j]) => ligneJoueurOrga(partie, Number(k), j, relies)).join("")}</ul>`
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
            <p class="erreur" id="erreur-sans-tel" hidden></p>
          </form>`
        : ""
    }
    ${partie.phase === "clos" || partie.phase === "resultats" ? blocPronostics(partie, partie.resultat && !correction ? partie.resultat : null) : ""}
    ${
      loto
        ? `<h2>Loto</h2><p>${descriptionLoto(partie.loto)}</p>`
        : `<h2>Candidats (${partie.candidats.length}) · ${avecOrdre(partie) ? `top ${partie.n} dans l'ordre` : `${partie.n} à choisir, sans ordre`}</h2>
    <details class="carte"><summary>Voir la liste</summary>${listeCandidats(partie.candidats)}</details>`
    }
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
  return `<li><span class="joueur">${avatar(j.prenom)}${esc(j.prenom)}</span><span class="etat ${relies.has(k) ? "etat-ok" : ""}">${tel}${vote}${saisir}</span></li>`;
}

function actionsOrga(partie) {
  switch (partie.phase) {
    case "preparation":
      return `<button type="button" class="btn" data-action="modifier">Modifier la partie</button>
        <button type="button" class="btn btn-principal" data-action="ouvrir-vote">Ouvrir le vote</button>`;
    case "vote":
      return `<button type="button" class="btn btn-principal" data-action="fermer-vote">Fermer le vote</button>
           <p class="doux">Fermez le vote au début de l'annonce des résultats.</p>`;
    case "resultats":
      return correction || modeDe(partie) === "loto" ? "" : `<button type="button" class="btn" data-action="corriger">Corriger le résultat</button>`;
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
      ${avecOrdre(partie) ? "" : `<p class="doux">Saisissez le vrai top ${partie.n}, la gagnante en premier : elle départage les joueurs à égalité.</p>`}
      ${vueTop("resultat", partie.candidats, partie.n, liste)}
      <div class="actions collant">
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
  const cible = `saisie:${place}`;
  const loto = modeDe(partie) === "loto";
  const liste = loto ? null : lireBrouillon(cible, partie.code);
  const complet = loto ? Boolean(listeGrille(lireGrille(cible, partie.code), partie.loto)) : liste.length === partie.n;
  return `
    <p class="surtitre">Organisateur · saisie pour un joueur</p>
    <h1>${loto ? "Grille" : "Pronostic"} de ${esc(prenom)}</h1>
    <p class="doux">Saisie par l'organisateur, par exemple quand le téléphone du joueur n'arrive pas à se relier.</p>
    ${loto ? vueGrille(cible, partie.loto, lireGrille(cible, partie.code)) : vueTop(cible, partie.candidats, partie.n, liste, avecOrdre(partie))}
    <div class="actions collant">
      <button type="button" class="btn btn-principal" data-action="enregistrer-saisie" data-place="${place}" ${complet ? "" : "disabled"}>Enregistrer</button>
      <a class="btn" href="#/orga/${esc(partie.code)}">Annuler</a>
    </div>`;
}

function pastilleOrga(l) {
  if (l.erreur) return `<p class="pastille pastille-ko">La liaison n'a pas pu démarrer. Rechargez la page.</p>`;
  if (!l.objet) return `<p class="pastille">Connexion au réseau…</p>`;
  const n = l.objet.relies().size;
  return `<p class="pastille ${n ? "pastille-ok" : ""}" data-annonce="liaison">${n ? pluriel(n, "téléphone relié", "téléphones reliés") : "Aucun téléphone relié"}</p>`;
}

function listeCandidats(candidats) {
  return `<ul class="candidats">${candidats.map((c) => `<li>${lienPortrait(c.nom, esc(c.nom), "portrait-nom")}</li>`).join("")}</ul>`;
}

/** Recherche d'images au nom du candidat, dans un nouvel onglet : aucune photo n'est hébergée ici. */
const urlPortrait = (nom) => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(nom.replace(/\s*·\s*/g, " "))}`;
function lienPortrait(nom, contenu, classe) {
  return `<a class="${classe}" href="${esc(urlPortrait(nom))}" target="_blank" rel="noopener noreferrer" title="Voir le portrait" aria-label="Portrait de ${esc(nom)} (nouvel onglet)">${contenu}</a>`;
}
const ICONE_PORTRAIT = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>`;

function vuePreparation(code, partie) {
  const nom = partie?.nom ?? "";
  const texte = partie ? partie.candidats.map((c) => c.nom).join("\n") : "";
  const n = partie?.n ?? 5;
  const loto = modeDe(partie) === "loto";
  const regles = lireReglesLoto(partie?.loto ?? LOTO_DEFAUT);
  const option = (valeur, titre, aide, coche) =>
    `<label class="option"><input type="radio" name="mode" value="${valeur}" ${coche ? "checked" : ""}><span><strong>${titre}</strong><span class="doux">${aide}</span></span></label>`;
  return `
    <h1>${partie ? "Modifier la partie" : "Préparer la partie"}</h1>
    <form id="form-partie" novalidate>
      <fieldset class="modes">
        <legend>Type de partie</legend>
        ${option("classement", "Classement", "Miss France, Eurovision… : chacun pronostique le top des candidats.", !loto)}
        ${option("loto", "Loto", "Chacun coche ses numéros et un numéro bonus, puis vous lancez le tirage au sort.", loto)}
      </fieldset>
      <label for="nom">Nom de la partie</label>
      <input type="text" id="nom" maxlength="${BORNES.nomMax}" value="${esc(nom)}" placeholder="${loto ? "Loto du réveillon" : "Eurovision chez Nico"}">
      <div id="bloc-classement" ${loto ? "hidden" : ""}>
        <p class="doux">Partir d'un modèle, à compléter et corriger :</p>
        <div class="modeles">
          ${Object.entries(MODELES)
            .map(([cle, m]) => `<button type="button" class="btn" data-modele="${cle}">${esc(m.nom)}</button>`)
            .join("")}
        </div>
        <label for="candidats">Candidats, un par ligne</label>
        <textarea id="candidats" rows="12" spellcheck="false" aria-describedby="compte">${esc(texte)}</textarea>
        <p class="doux" id="compte" aria-live="polite"></p>
        <label for="n">Taille du top à pronostiquer</label>
        <input type="number" id="n" min="1" max="${BORNES.nMax}" value="${n}" inputmode="numeric">
        <label class="case"><input type="checkbox" id="ordre" ${partie && !avecOrdre(partie) ? "" : "checked"}><span><strong>Deviner l'ordre</strong><span class="doux">Coché : chacun classe son top, le plus petit écart gagne. Décoché : chacun choisit ses candidats sans les classer, un point par candidat qui finit dans le top.</span></span></label>
      </div>
      <div id="bloc-loto" ${loto ? "" : "hidden"}>
        <label for="nombres">Numéros à cocher</label>
        <input type="number" id="nombres" min="${BORNES_LOTO.nombresMin}" max="${BORNES_LOTO.nombresMax}" value="${regles.nombres}" inputmode="numeric">
        <label for="max">Parmi les numéros de 1 à</label>
        <input type="number" id="max" min="${BORNES_LOTO.maxMin}" max="${BORNES_LOTO.maxMax}" value="${regles.max}" inputmode="numeric">
        <p class="doux">Plus un numéro bonus parmi ${BORNES_LOTO.bonus}. Comme au Loto : 5 numéros sur 49.</p>
      </div>
      <p class="erreur" id="erreur" hidden></p>
      <div class="actions">
        <button type="submit" class="btn btn-principal">Enregistrer</button>
        ${partie ? `<button type="button" class="btn" id="annuler">Annuler</button>` : ""}
      </div>
    </form>
    ${partie ? "" : `<p class="doux">Votre appareil a perdu une partie déjà lancée ? <a href="#/recuperer">Récupérer une partie avec son code</a></p>`}`;
}

/** « 5 numéros parmi 49, plus un numéro bonus parmi 12. » */
function descriptionLoto(loto) {
  const r = lireReglesLoto(loto);
  return `${pluriel(r.nombres, "numéro", "numéros")} parmi ${r.max}, plus un numéro bonus parmi ${r.bonus}.`;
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
  const modeChoisi = () => form.querySelector('input[name="mode"]:checked')?.value ?? "classement";
  form.querySelectorAll('input[name="mode"]').forEach((r) =>
    r.addEventListener("change", () => {
      champ("bloc-classement").hidden = modeChoisi() === "loto";
      champ("bloc-loto").hidden = modeChoisi() !== "loto";
    })
  );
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
    const loto = modeChoisi() === "loto";
    const candidats = loto ? [] : lireCandidats(champ("candidats").value);
    const erreur = champ("erreur");
    if (!loto && candidats.length < BORNES.candidatsMin) {
      signalerErreur(champ("candidats"), erreur, `Il faut au moins ${BORNES.candidatsMin} candidats.`);
      return;
    }
    const partie = chargerPartie(code) ?? { code, phase: "preparation", joueurs: {}, pronostics: {}, enTete: {}, resultat: null };
    if (partie.phase !== "preparation") return;
    const ancienJeu = JSON.stringify([modeDe(partie), partie.loto ?? null]);
    partie.nom = nettoyerTexte(champ("nom").value);
    partie.mode = loto ? "loto" : "classement";
    if (loto) {
      partie.loto = lireReglesLoto({ nombres: champ("nombres").value, max: champ("max").value });
      partie.candidats = [];
      partie.n = partie.loto.nombres + 1;
      partie.ordre = false;
    } else {
      partie.loto = null;
      partie.candidats = candidats;
      partie.n = bornerN(champ("n").value, candidats.length);
      partie.ordre = champ("ordre").checked;
    }
    partie.tirage = null;
    // Les pronostics ne partent qu'à l'ouverture du vote : rien à jeter ici, mais on reste prudent.
    if (ancienJeu !== JSON.stringify([partie.mode, partie.loto])) partie.pronostics = {};
    edition = false;
    changerPartie(partie);
  });
}

function vuePauseOrga(code) {
  return `
    <header class="entete">
      <p class="surtitre">Organisateur · partie ${esc(code)}</p>
      <h1>Page en pause</h1>
    </header>
    <div class="statut-envoi statut-ko" role="alert">
      <strong>Une autre page organise déjà cette partie.</strong>
      <span>Sur un autre onglet ou un autre appareil. Pour que les joueurs ne reçoivent pas d'informations contradictoires, cette page-ci n'envoie plus rien et ne reçoit plus les pronostics.</span>
    </div>
    <p>Le plus simple est de fermer cette page et de continuer sur l'autre.</p>
    <p class="doux">Si l'autre page ne sert plus (appareil éteint, onglet oublié), vous pouvez reprendre la main ici : l'autre page se mettra en pause à son tour.</p>
    <div class="actions"><button type="button" class="btn" data-action="prendre-main">Prendre la main ici</button></div>`;
}

function vueAttenteReprise(code, l) {
  return `
    <header class="entete">
      <p class="surtitre">Organisateur · partie ${esc(code)}</p>
      <h1>Récupération de la partie</h1>
      <div class="statuts">${pastilleOrga(l)}</div>
    </header>
    <div class="carte">
      <p>En attente du premier téléphone de joueur. La partie (candidats, phase, joueurs et pronostics) sera reconstituée à partir des téléphones.</p>
      <p class="doux">Demandez aux joueurs de garder la page de la partie ouverte. Il peut falloir une trentaine de secondes.</p>
    </div>`;
}

function vueRecuperer() {
  return `
    <p class="surtitre">Organisateur</p>
    <h1>Récupérer une partie</h1>
    <p>Si l'appareil de l'organisateur est perdu ou a tout effacé, ouvrez ici la même partie sur un autre appareil : elle sera reconstituée à partir des téléphones des joueurs.</p>
    <form id="form-recuperer" class="carte" novalidate>
      <label for="code-recuperer">Code de la partie</label>
      <p class="doux" id="aide-recuperer">Le code donné aux joueurs : il est aussi affiché sur leur téléphone.</p>
      <input type="text" id="code-recuperer" class="code-saisie" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" required aria-describedby="aide-recuperer">
      <p class="erreur" id="erreur-recuperer" hidden>Ce code n'est pas valide : il fait 6 caractères.</p>
      <div class="actions"><button class="btn btn-principal" type="submit">Récupérer la partie</button></div>
    </form>
    <p class="doux">À ne faire que si l'ancien appareil ne peut plus servir : deux organisateurs en même temps se disputeraient les joueurs.</p>`;
}

function brancherRecuperer() {
  document.getElementById("form-recuperer")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const champ = document.getElementById("code-recuperer");
    const code = lireCode(champ.value);
    signalerErreur(champ, document.getElementById("erreur-recuperer"), code ? null : "Ce code n'est pas valide : il fait 6 caractères.");
    if (!code) return;
    if (!chargerPartie(code)) {
      sauverPartie({ code, reprise: true, mode: null, nom: "", phase: "preparation", candidats: [], n: 1, joueurs: {}, pronostics: {}, enTete: {}, resultat: null });
    }
    location.hash = `#/orga/${code}`;
  });
}

function brancherOrga(code) {
  document.getElementById("form-sans-tel")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const partie = chargerPartie(code);
    const champ = document.getElementById("sans-tel");
    const prenom = nettoyerPrenom(champ.value);
    const prises = Object.keys(partie.joueurs).map(Number);
    const pris = Object.values(partie.joueurs).some((j) => memePrenom(j.prenom, prenom));
    const probleme = !prenom ? "Indiquez un prénom." : pris ? "Ce prénom est déjà dans la partie." : prises.length >= BORNES.joueursMax ? `La partie est complète (${BORNES.joueursMax} joueurs).` : null;
    signalerErreur(champ, document.getElementById("erreur-sans-tel"), probleme);
    if (probleme) return;
    partie.joueurs[prises.length ? Math.max(...prises) + 1 : 1] = { prenom };
    champ.value = ""; // sinon le nouveau rendu remettrait le prénom tapé
    annoncer(`Joueur ajouté : ${prenom}.`);
    changerPartie(partie);
  });
}

let partageFait = ""; // message affiché après une copie du lien

/** Lien de la partie : feuille de partage du téléphone (messages, AirDrop, Quick Share…), sinon presse-papiers. */
async function partagerLien(partie) {
  const url = lienPartie(partie.code);
  const texte = `Rejoins ma partie de pronostics « ${partie.nom || "Prono Party"} » : code ${partie.code}`;
  if ("share" in navigator) {
    try {
      await navigator.share({ title: "Prono Party", text: texte, url });
    } catch {
      /* partage annulé */
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    partageFait = "Lien copié : collez-le dans un message.";
  } catch {
    partageFait = `Lien à copier : ${url}`;
  }
  rendre();
  setTimeout(() => {
    partageFait = "";
    rendre();
  }, 6000);
}

function actionOrga(action, bouton, code) {
  const partie = chargerPartie(code);
  if (!partie) return;
  switch (action) {
    case "prendre-main":
      // Priorité la plus haute (la plus petite) : l'autre page se mettra en pause en nous voyant.
      partie.hoteDepuis = -Date.now();
      sauverPartie(partie);
      liaison?.objet?.fermer();
      liaison = null;
      return rendre();
    case "partager-lien":
      return partagerLien(partie);
    case "modifier":
      edition = true;
      return rendre();
    case "ouvrir-vote":
      if (partie.phase !== "preparation") return;
      partie.phase = "vote";
      return changerPartie(partie);
    case "fermer-vote":
      if (partie.phase !== "vote") return;
      return demanderCloture(code);
    case "publier": {
      const liste = lireBrouillon("resultat", code);
      if (liste.length !== partie.n || (partie.phase !== "clos" && partie.phase !== "resultats")) return;
      partie.resultat = liste;
      partie.brouillonResultat = null;
      partie.phase = "resultats";
      correction = false;
      return changerPartie(partie);
    }
    case "tirer": {
      if (partie.phase !== "clos" || modeDe(partie) !== "loto") return;
      partie.tirage = tirerBoule(partie.tirage, partie.loto);
      const t = partie.tirage;
      const bonus = t.bonus !== null;
      annoncer(bonus ? `Numéro bonus : ${t.bonus}.` : `Boule ${t.numeros.length} : ${t.numeros.at(-1)}.`);
      // Dernière boule (le bonus) : les résultats sont publiés tout de suite.
      if (tirageFini(t, partie.loto)) {
        partie.resultat = resultatTirage(t, partie.loto);
        partie.phase = "resultats";
      }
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
      const cible = `saisie:${place}`;
      const liste = modeDe(partie) === "loto" ? listeGrille(lireGrille(cible, code), partie.loto) : lireBrouillon(cible, code);
      const rep = enregistrerProno(partie, place, liste);
      if (rep.ok) {
        brouillonsSaisie.delete(place);
        grillesSaisie.delete(place);
        liaison?.objet?.diffuser?.();
        location.hash = `#/orga/${code}`;
      }
      return;
    }
  }
}

// Clôture du vote : confirmée dans une fenêtre modale, sans délai (un second appui chronométré était
// difficile à retrouver au clavier ou au lecteur d'écran). Échap ou « Annuler » rendent le focus au bouton.
const dialogueCloture = document.getElementById("confirmer-cloture");
let codeCloture = null;
function demanderCloture(code) {
  codeCloture = code;
  dialogueCloture.returnValue = "";
  dialogueCloture.showModal();
}
// La clôture se fait directement au clic sur « Fermer », pas dans l'événement « close » de la fenêtre :
// certains navigateurs (dont celui intégré à l'appli Claude) ne le déclenchaient pas, et le vote
// restait ouvert sans rien dire.
function cloturer() {
  const partie = codeCloture && chargerPartie(codeCloture);
  codeCloture = null;
  if (dialogueCloture.open) dialogueCloture.close("oui");
  if (partie?.phase !== "vote") return;
  partie.phase = "clos";
  changerPartie(partie);
  app.focus({ preventScroll: true });
}
document.getElementById("cloture-non").addEventListener("click", () => dialogueCloture.close("non"));
document.getElementById("cloture-oui").addEventListener("click", cloturer);
dialogueCloture.addEventListener("close", () => {
  if (dialogueCloture.returnValue === "oui") return cloturer();
  codeCloture = null;
  app.querySelector('[data-action="fermer-vote"]')?.focus();
});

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
    const etat = lireEtat(store.get(`etat:${code}`));
    if (profil.brouillonNoms && etat) return reporterBrouillon(profil.brouillonNoms, etat.candidats, etat.n);
    return profil.brouillon ?? profil.recu ?? etat?.monProno ?? [];
  }
  const partie = chargerPartie(code);
  if (cible === "resultat") return partie.brouillonResultat ?? partie.resultat ?? [];
  const place = Number(cible.split(":")[1]);
  return brouillonsSaisie.get(place) ?? partie.pronostics[place] ?? [];
}

function ecrireBrouillon(cible, code, liste) {
  if (cible === "joueur") {
    const profil = chargerProfil(code);
    const etat = lireEtat(store.get(`etat:${code}`));
    const noms = nomsCandidats(etat?.candidats ?? []);
    profil.brouillon = liste;
    // Gardé aussi par noms : avant le vote, l'organisateur peut encore modifier la liste.
    profil.brouillonNoms = etat ? liste.map((id) => noms.get(id)).filter(Boolean) : null;
    sauverProfil(code, profil);
    // Pendant le vote, chaque modification d'un top complet part toute seule.
    if (etat) envoiAutomatique(code, profil, etat, true);
  } else if (cible === "resultat") {
    const partie = chargerPartie(code);
    partie.brouillonResultat = liste;
    sauverPartie(partie);
  } else {
    brouillonsSaisie.set(Number(cible.split(":")[1]), liste);
  }
}

function vueTop(cible, candidats, n, liste, ordre = true) {
  const nom = new Map(candidats.map((c) => [c.id, c.nom]));
  const plein = liste.length >= n;
  if (!ordre) return vueSelection(cible, candidats, n, liste, nom, plein);
  const bouton = (action, i, signe, libelle, inactif) =>
    `<button type="button" class="mini" data-action="${action}" data-cible="${esc(cible)}" data-i="${i}" data-id="${esc(liste[i])}" aria-label="${esc(libelle)}" ${inactif ? "disabled" : ""}>${signe}</button>`;
  const places = Array.from({ length: n }, (_, i) => {
    const id = liste[i];
    const rang = `<span class="sr-only">${ordinal(i + 1)} place : </span>`; // le numéro affiché est un compteur CSS, non lu
    if (!id) return `<li class="top-libre">${rang}<span aria-hidden="true">Place </span>libre</li>`;
    const c = nom.get(id);
    return `<li>${rang}<span class="top-nom" data-id="${esc(id)}">${esc(c)}</span>${lienPortrait(c, ICONE_PORTRAIT, "portrait-top")}<span class="top-actions">
        ${bouton("top-monter", i, "↑", i === 0 ? `Monter ${c}` : `Monter ${c} en ${ordinal(i)} place`, i === 0)}
        ${bouton("top-descendre", i, "↓", i === liste.length - 1 ? `Descendre ${c}` : `Descendre ${c} en ${ordinal(i + 2)} place`, i === liste.length - 1)}
        ${bouton("top-retirer", i, "✕", `Retirer ${c} du top`, false)}
      </span></li>`;
  }).join("");
  const restants = candidats.filter((c) => !liste.includes(c.id));
  return `
    <ol class="top" role="list">${places}</ol>
    <p class="doux">${plein ? "Votre top est complet. Retirez un candidat pour en placer un autre." : "Touchez un candidat pour l'ajouter à la première place libre."}</p>
    <div class="choix">${restants
      .map(
        (c) =>
          `<div class="choix-case"><button type="button" class="choix-btn" data-action="top-ajouter" data-cible="${esc(cible)}" data-id="${esc(c.id)}" ${plein ? "disabled" : ""}>${esc(c.nom)}${plein ? "" : `<span class="sr-only"> : ajouter en ${ordinal(liste.length + 1)} place</span>`}</button>${lienPortrait(c.nom, ICONE_PORTRAIT, "portrait")}</div>`
      )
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
  const propre = [...new Set(liste)];
  ecrireBrouillon(cible, code, propre);
  const nom = nomCandidat(bouton.dataset.id, bouton);
  const place = propre.indexOf(bouton.dataset.id);
  const sansOrdre = Boolean(app.querySelector(".top.sans-ordre"));
  annoncer(place < 0 ? `${nom} : ${sansOrdre ? "retiré" : "hors du top"}.` : sansOrdre ? `${nom} : choisi.` : `${nom} : ${ordinal(place + 1)} place.`);
  rendre();
}

const ordinal = (n) => (n === 1 ? "1re" : `${n}e`);
/** Nom affiché d'un candidat, lu sur sa tuile ou dans sa ligne du top (avant le nouveau rendu). */
function nomCandidat(id, bouton) {
  if (bouton.classList.contains("choix-btn")) return bouton.firstChild.textContent.trim(); // sans le texte masqué
  return app.querySelector(`.top-nom[data-id="${CSS.escape(id)}"]`)?.textContent.trim() ?? "";
}

/** Choix de N candidats sans ordre : mêmes tuiles que le top, sans places ni flèches. */
function vueSelection(cible, candidats, n, liste, nom, plein) {
  const cases = Array.from({ length: n }, (_, i) => {
    const id = liste[i];
    if (!id) return `<li class="top-libre">Choix libre</li>`;
    const c = nom.get(id);
    return `<li><span class="top-nom" data-id="${esc(id)}">${esc(c)}</span>${lienPortrait(c, ICONE_PORTRAIT, "portrait-top")}<span class="top-actions"><button type="button" class="mini" data-action="top-retirer" data-cible="${esc(cible)}" data-i="${i}" data-id="${esc(id)}" aria-label="${esc(`Retirer ${c}`)}">✕</button></span></li>`;
  }).join("");
  const restants = candidats.filter((c) => !liste.includes(c.id));
  return `
    <ul class="top sans-ordre" role="list">${cases}</ul>
    <p class="doux">${plein ? "Votre sélection est complète. Retirez un candidat pour en choisir un autre." : `Touchez ${n > 1 ? `vos ${n} candidats` : "votre candidat"} : l'ordre ne compte pas.`}</p>
    <div class="choix">${restants
      .map(
        (c) =>
          `<div class="choix-case"><button type="button" class="choix-btn" data-action="top-ajouter" data-cible="${esc(cible)}" data-id="${esc(c.id)}" ${plein ? "disabled" : ""}>${esc(c.nom)}${plein ? "" : `<span class="sr-only"> : choisir</span>`}</button>${lienPortrait(c.nom, ICONE_PORTRAIT, "portrait")}</div>`
      )
      .join("")}</div>`;
}

// --- Loto : grille à cocher (joueur, saisie de l'organisateur) ------------------------------------

const grilleVide = () => ({ numeros: [], bonus: null });
const grilleDe = (liste) => (Array.isArray(liste) && liste.length > 1 ? { numeros: liste.slice(0, -1), bonus: liste.at(-1) } : null);
/** Grille complète, en liste prête à envoyer (numéros croissants puis bonus) ; null si incomplète. */
const listeGrille = (g, loto) => (g && g.bonus !== null ? validerGrille([...g.numeros, g.bonus], lireReglesLoto(loto)) : null);

/** Grille en cours de remplissage selon sa cible : « joueur » ou « saisie:<place> ». */
function lireGrille(cible, code) {
  let g;
  let loto;
  if (cible === "joueur") {
    const profil = chargerProfil(code);
    const etat = lireEtat(store.get(`etat:${code}`));
    loto = etat?.loto;
    g = profil.grille ?? grilleDe(profil.recu) ?? grilleDe(etat?.monProno);
  } else {
    const place = Number(cible.split(":")[1]);
    const partie = chargerPartie(code);
    loto = partie.loto;
    g = grillesSaisie.get(place) ?? grilleDe(partie.pronostics[place]);
  }
  // Les règles ont pu changer avant le vote : on ne garde que ce qui entre encore dans la grille.
  const r = lireReglesLoto(loto);
  const numeros = [...new Set(g?.numeros ?? [])].filter((x) => Number.isInteger(x) && x >= 1 && x <= r.max).slice(0, r.nombres);
  const bonus = Number.isInteger(g?.bonus) && g.bonus >= 1 && g.bonus <= r.bonus ? g.bonus : null;
  return { numeros, bonus };
}

function ecrireGrille(cible, code, grille) {
  if (cible === "joueur") {
    const profil = chargerProfil(code);
    profil.grille = grille;
    sauverProfil(code, profil);
    const etat = lireEtat(store.get(`etat:${code}`));
    if (etat) envoiAutomatique(code, profil, etat, true);
  } else {
    grillesSaisie.set(Number(cible.split(":")[1]), grille);
  }
}

const boule = (x, classe = "") => `<span class="boule ${classe}">${x}</span>`;

function vueGrille(cible, loto, grille) {
  const r = lireReglesLoto(loto);
  const plein = grille.numeros.length >= r.nombres;
  const numeros = Array.from({ length: r.max }, (_, i) => {
    const x = i + 1;
    const coche = grille.numeros.includes(x);
    return `<button type="button" class="case-loto" data-action="loto-numero" data-cible="${esc(cible)}" data-n="${x}" aria-pressed="${coche}" ${!coche && plein ? "disabled" : ""}>${x}</button>`;
  }).join("");
  const bonus = Array.from({ length: r.bonus }, (_, i) => {
    const x = i + 1;
    return `<button type="button" class="case-loto case-bonus" data-action="loto-bonus" data-cible="${esc(cible)}" data-n="${x}" aria-pressed="${grille.bonus === x}">${x}</button>`;
  }).join("");
  const choisis = [...grille.numeros].sort((a, b) => a - b);
  return `
    <div class="actions"><button type="button" class="btn" data-action="loto-flash" data-cible="${esc(cible)}">⚡ Grille Flash : au hasard</button></div>
    <div class="grille-resume" aria-hidden="true">${choisis.map((x) => boule(x)).join("")}${Array.from({ length: r.nombres - choisis.length }, () => boule("?", "boule-vide")).join("")}${boule(grille.bonus ?? "?", grille.bonus ? "boule-bonus" : "boule-bonus boule-vide")}</div>
    <h3 id="titre-numeros-${esc(cible)}">${pluriel(r.nombres, "numéro", "numéros")} à cocher <span class="doux">(${grille.numeros.length}/${r.nombres})</span></h3>
    <div class="grille-loto" role="group" aria-labelledby="titre-numeros-${esc(cible)}">${numeros}</div>
    ${plein ? `<p class="ok">Pour changer un numéro, touchez-le pour le décocher, puis cochez-en un autre.</p>` : ""}
    <h3 id="titre-bonus-${esc(cible)}">Numéro bonus <span class="doux">(1 parmi ${r.bonus})</span></h3>
    <div class="grille-loto grille-bonus" role="group" aria-labelledby="titre-bonus-${esc(cible)}">${bonus}</div>
    ${
      grille.numeros.length || grille.bonus
        ? `<div class="actions"><button type="button" class="btn" data-action="loto-effacer" data-cible="${esc(cible)}">Réinitialiser la grille</button></div>`
        : ""
    }`;
}

function actionGrille(action, bouton, code) {
  const cible = bouton.dataset.cible;
  const x = Number(bouton.dataset.n);
  const g = lireGrille(cible, code);
  const grille = { numeros: [...g.numeros], bonus: g.bonus };
  if (action === "loto-flash") {
    const flash = grilleFlash(lireReglesLoto(cible === "joueur" ? lireEtat(store.get(`etat:${code}`))?.loto : chargerPartie(code)?.loto));
    grille.numeros = flash.numeros;
    grille.bonus = flash.bonus;
    annoncer(`Grille Flash : ${flash.numeros.join(", ")}, bonus ${flash.bonus}.`);
  } else if (action === "loto-effacer") {
    grille.numeros = [];
    grille.bonus = null;
    annoncer("Grille réinitialisée.");
  } else if (action === "loto-numero") {
    const i = grille.numeros.indexOf(x);
    if (i >= 0) grille.numeros.splice(i, 1);
    else grille.numeros.push(x);
    annoncer(i >= 0 ? `${x} décoché.` : `${x} coché.`);
  } else {
    grille.bonus = grille.bonus === x ? null : x;
    annoncer(grille.bonus ? `Numéro bonus : ${x}.` : "Numéro bonus retiré.");
  }
  ecrireGrille(cible, code, grille);
  rendre();
}

// --- Pronostics et classement (joueur, organisateur) ---------------------------------------------

const nomsCandidats = (candidats) => new Map(candidats.map((c) => [c.id, c.nom]));

/** partie : { candidats, joueurs, pronostics } ; resultat : top réel ou null (pas encore publié). */
function blocPronostics(partie, resultat) {
  if (modeDe(partie) === "loto") return blocGrilles(partie);
  if (!avecOrdre(partie)) return blocSelections(partie, resultat);
  const noms = nomsCandidats(partie.candidats);
  // Après les résultats, les joueurs sont dans l'ordre du classement ; avant, dans l'ordre d'arrivée.
  const places = resultat
    ? classement(partie.pronostics, resultat, partie.enTete).map((l) => String(l.place))
    : Object.keys(partie.joueurs).filter((k) => partie.pronostics[k]);
  const blocs = places
    .filter((k) => partie.joueurs[k] && partie.pronostics[k])
    .map((k) => {
      const prono = partie.pronostics[k];
      const ecarts = resultat ? detail(prono, resultat) : null;
      const total = ecarts ? ecarts.reduce((t, e) => t + e.ecart, 0) : null;
      const ligne = (id, i) => {
        const e = ecarts?.[i];
        const verdict = !e
          ? ""
          : e.ecart === 0
            ? `<span class="verdict exact">✓ pile</span>`
            : `<span class="verdict">${e.horsTop ? "hors top" : `rang réel ${e.reelle}`} · +${e.ecart}</span>`;
        return `<li><span class="nom-prono">${esc(noms.get(id))}</span>${verdict}</li>`;
      };
      return `<li class="prono-joueur">
          <h3>${esc(partie.joueurs[k].prenom)}${total === null ? "" : ` <span class="doux">écart ${total}</span>`}</h3>
          <ol class="top-prono" role="list">${prono.map(ligne).join("")}</ol>
        </li>`;
    });
  return `<h2>Les pronostics</h2>${blocs.length ? `<ul class="pronos" role="list">${blocs.join("")}</ul>` : `<p class="doux">Aucun pronostic.</p>`}`;
}

/** Sélections sans ordre des joueurs, avec, après les résultats, ce qui est dans le vrai top. */
function blocSelections(partie, resultat) {
  const noms = nomsCandidats(partie.candidats);
  const places = resultat
    ? classementSansOrdre(partie.pronostics, resultat).map((l) => String(l.place))
    : Object.keys(partie.joueurs).filter((k) => partie.pronostics[k]);
  const blocs = places
    .filter((k) => partie.joueurs[k] && partie.pronostics[k])
    .map((k) => {
      const prono = partie.pronostics[k];
      const ligne = (id) => {
        const rang = resultat ? resultat.indexOf(id) + 1 : 0;
        const verdict = !resultat ? "" : rang ? `<span class="verdict exact">✓ ${ordinal(rang)}</span>` : `<span class="verdict">hors top</span>`;
        return `<li><span class="nom-prono">${esc(noms.get(id))}</span>${verdict}</li>`;
      };
      const points = resultat ? prono.filter((id) => resultat.includes(id)).length : null;
      return `<li class="prono-joueur">
          <h3>${esc(partie.joueurs[k].prenom)}${points === null ? "" : ` <span class="doux">${pluriel(points, "point", "points")}</span>`}</h3>
          <ul class="top-prono sans-ordre" role="list">${prono.map(ligne).join("")}</ul>
        </li>`;
    });
  return `<h2>Les pronostics</h2>${blocs.length ? `<ul class="pronos" role="list">${blocs.join("")}</ul>` : `<p class="doux">Aucun pronostic.</p>`}`;
}

/** Une grille de loto en boules ; les numéros sortis (tirage en cours ou fini) sont mis en avant. */
function boulesGrille(grille, tirage) {
  const sortis = new Set(tirage?.numeros ?? []);
  const numeros = grille.slice(0, -1);
  const bonus = grille.at(-1);
  const bonusTrouve = tirage?.bonus != null && tirage.bonus === bonus;
  const lu = `${numeros.map((x) => (sortis.has(x) ? `${x} (sorti)` : x)).join(", ")}, bonus ${bonus}${bonusTrouve ? " (sorti)" : ""}`;
  return `<span class="sr-only">${lu}</span><span class="boules" aria-hidden="true">${numeros
    .map((x) => boule(x, sortis.has(x) ? "boule-sortie" : ""))
    .join("")}${boule(bonus, `boule-bonus${bonusTrouve ? " boule-sortie" : ""}`)}</span>`;
}

const resumeBons = (grille, tirage) => {
  const { numeros, bonus } = bonsNumeros(grille, tirage);
  return `${pluriel(numeros.length, "bon numéro", "bons numéros")}${bonus ? " + bonus" : ""}`;
};

/** Grilles des joueurs (après la clôture), triées par bons numéros dès que le tirage commence. */
function blocGrilles(partie) {
  const tirage = partie.tirage;
  const places = tirage?.numeros.length
    ? classementLoto(partie.pronostics, tirage).map((l) => String(l.place))
    : Object.keys(partie.joueurs).filter((k) => partie.pronostics[k]);
  const blocs = places
    .filter((k) => partie.joueurs[k] && partie.pronostics[k])
    .map((k) => {
      const g = partie.pronostics[k];
      return `<li class="prono-joueur">
          <h3>${esc(partie.joueurs[k].prenom)}${tirage?.numeros.length ? ` <span class="doux">${resumeBons(g, tirage)}</span>` : ""}</h3>
          ${boulesGrille(g, tirage)}
        </li>`;
    });
  return `<h2>Les grilles</h2>${blocs.length ? `<ul class="pronos" role="list">${blocs.join("")}</ul>` : `<p class="doux">Aucune grille.</p>`}`;
}

/** Boules tirées (et cases encore à tirer), la dernière sortie mise en avant. */
function vueTirage(loto, tirage, anime = true) {
  const r = lireReglesLoto(loto);
  const t = tirage ?? { numeros: [], bonus: null };
  const cases = Array.from({ length: r.nombres }, (_, i) =>
    t.numeros[i] ? boule(t.numeros[i], i === t.numeros.length - 1 && t.bonus === null ? (anime ? "boule-nouvelle" : "") : "") : boule("", "boule-vide")
  ).join("");
  const bonus = t.bonus ? boule(t.bonus, `boule-bonus${anime ? " boule-nouvelle" : ""}`) : boule("", "boule-bonus boule-vide");
  const derniere = t.bonus ? `Numéro bonus : ${t.bonus}` : t.numeros.length ? `Boule ${t.numeros.length} : ${t.numeros.at(-1)}` : "Le tirage va commencer";
  return `<div class="tirage" aria-hidden="true">${cases}<span class="tirage-plus">+</span>${bonus}</div>
    <p class="centre"><strong data-annonce="tirage">${derniere}</strong></p>`;
}

function blocTirageOrga(partie) {
  const t = partie.tirage ?? { numeros: [], bonus: null };
  const r = lireReglesLoto(partie.loto);
  const libelle = t.numeros.length < r.nombres ? `Tirer la boule ${t.numeros.length + 1} sur ${r.nombres}` : "Tirer le numéro bonus";
  return `
    <section class="carte">
      <h2>Tirage au sort</h2>
      ${vueTirage(partie.loto, t)}
      <div class="actions collant">
        <button type="button" class="btn btn-principal" data-action="tirer">${libelle}</button>
      </div>
      <p class="doux">Chaque boule apparaît aussitôt sur les téléphones. Le classement est publié tout seul après le numéro bonus.</p>
    </section>`;
}

function blocClassement(partie, resultat, maPlace) {
  if (modeDe(partie) === "loto") return blocClassementLoto(partie, maPlace);
  if (!avecOrdre(partie)) return blocClassementSansOrdre(partie, resultat, maPlace);
  const noms = nomsCandidats(partie.candidats);
  const lignes = classement(partie.pronostics, resultat, partie.enTete);
  const premiers = lignes.filter((l) => l.rang === 1).map((l) => partie.joueurs[l.place]?.prenom).filter(Boolean);
  const prenom = (l) => esc(partie.joueurs[l.place]?.prenom ?? "?");
  // Explication de chaque égalité d'écart départagée, sous le tableau.
  const departages = lignes
    .map((l, i) => {
      const prec = lignes[i - 1];
      if (l.departage === "exactes")
        return `${prenom(prec)} passe devant ${prenom(l)} (même écart) : ${prec.exactes} place${prec.exactes > 1 ? "s" : ""} exacte${prec.exactes > 1 ? "s" : ""} contre ${l.exactes}.`;
      if (l.departage === "heure")
        return `${prenom(prec)} passe devant ${prenom(l)} (même écart, mêmes places exactes) : la gagnante en tête ${
          prec.trouveA ? `depuis ${heure(prec.trouveA)}` : "plus tôt"
        }${l.trouveA ? `, contre ${heure(l.trouveA)}` : l.vainqueurTrouve ? "" : `, ${prenom(l)} ne l'avait pas en tête`}.`;
      return "";
    })
    .filter(Boolean);
  return `
    <section class="carte podium">
      ${
        premiers.length
          ? `<p class="surtitre centre">${premiers.length > 1 ? "Vainqueurs ex æquo" : "Vainqueur"}</p>
             <p class="vainqueur"><span class="trophee" aria-hidden="true">🏆</span>${premiers.map(esc).join(" et ")}</p>`
          : `<p>Personne n'a voté.</p>`
      }
      <table class="tableau-classement">
        <caption class="sr-only">Classement des joueurs</caption>
        <thead><tr><th scope="col">Rang</th><th scope="col">Joueur</th><th scope="col" class="num">Écart</th><th scope="col" class="num"><span aria-hidden="true">Exactes</span><span class="sr-only">Places exactes</span></th></tr></thead>
        <tbody>${lignes
          .map(
            (l) =>
              `<tr class="${l.place === maPlace ? "moi" : ""} ${l.rang <= 3 ? `rang-${l.rang}` : ""}"><td><span class="rang">${l.rang}</span></td><td>${prenom(l)}${l.place === maPlace ? ` <span class="vous">(vous)</span>` : ""}${
                l.vainqueurTrouve ? ` <span class="etoile" aria-hidden="true">★</span><span class="sr-only">, a trouvé le vainqueur</span>` : ""
              }</td><td class="num">${l.ecart}</td><td class="num">${l.exactes}</td></tr>`
          )
          .join("")}</tbody>
      </table>
      ${departages.length ? `<ul class="departages doux">${departages.map((d) => `<li>${d}</li>`).join("")}</ul>` : ""}
      <h2>Le vrai classement</h2>
      <ol class="classement-reel" role="list">${resultat.map((id) => `<li>${esc(noms.get(id))}</li>`).join("")}</ol>
    </section>`;
}

/** Podium et tableau de classement communs aux modes sans écart (colonnes données). */
function podium(partie, lignes, maPlace, colonnes, notes, apres) {
  const premiers = lignes.filter((l) => l.rang === 1).map((l) => partie.joueurs[l.place]?.prenom).filter(Boolean);
  const prenom = (l) => esc(partie.joueurs[l.place]?.prenom ?? "?");
  return `
    <section class="carte podium">
      ${
        premiers.length
          ? `<p class="surtitre centre">${premiers.length > 1 ? "Vainqueurs ex æquo" : "Vainqueur"}</p>
             <p class="vainqueur"><span class="trophee" aria-hidden="true">🏆</span>${premiers.map(esc).join(" et ")}</p>`
          : `<p>Personne n'a joué.</p>`
      }
      <table class="tableau-classement">
        <caption class="sr-only">Classement des joueurs</caption>
        <thead><tr><th scope="col">Rang</th><th scope="col">Joueur</th>${colonnes.map((c) => `<th scope="col" class="num">${c.titre}</th>`).join("")}</tr></thead>
        <tbody>${lignes
          .map(
            (l) =>
              `<tr class="${l.place === maPlace ? "moi" : ""} ${l.rang <= 3 ? `rang-${l.rang}` : ""}"><td><span class="rang">${l.rang}</span></td><td>${prenom(l)}${l.place === maPlace ? ` <span class="vous">(vous)</span>` : ""}</td>${colonnes
                .map((c) => `<td class="num">${c.valeur(l)}</td>`)
                .join("")}</tr>`
          )
          .join("")}</tbody>
      </table>
      ${notes.length ? `<ul class="departages doux">${notes.map((d) => `<li>${d}</li>`).join("")}</ul>` : ""}
      ${apres}
    </section>`;
}

function blocClassementSansOrdre(partie, resultat, maPlace) {
  const noms = nomsCandidats(partie.candidats);
  const lignes = classementSansOrdre(partie.pronostics, resultat);
  const prenom = (l) => esc(partie.joueurs[l.place]?.prenom ?? "?");
  const notes = lignes
    .map((l, i) => (l.departage === "gagnante" ? `${prenom(lignes[i - 1])} passe devant ${prenom(l)} (même nombre de points) en ayant choisi la gagnante.` : ""))
    .filter(Boolean);
  const colonnes = [
    { titre: "Points", valeur: (l) => l.trouves },
    { titre: `<span aria-hidden="true">★</span><span class="sr-only">A choisi la gagnante</span>`, valeur: (l) => (l.vainqueurTrouve ? "★" : "") },
  ];
  return podium(partie, lignes, maPlace, colonnes, notes, `<h2>Le vrai classement</h2>
      <ol class="classement-reel" role="list">${resultat.map((id) => `<li>${esc(noms.get(id))}</li>`).join("")}</ol>`);
}

function blocClassementLoto(partie, maPlace) {
  const lignes = classementLoto(partie.pronostics, partie.tirage);
  const prenom = (l) => esc(partie.joueurs[l.place]?.prenom ?? "?");
  const notes = lignes
    .map((l, i) => {
      const prec = lignes[i - 1];
      if (l.departage === "bonus") return `${prenom(prec)} passe devant ${prenom(l)} (autant de bons numéros) grâce au numéro bonus.`;
      if (l.departage === "proches")
        return `${prenom(prec)} passe devant ${prenom(l)} (autant de bons numéros) : numéros plus proches des boules tirées, écart total ${prec.ecart} contre ${l.ecart}.`;
      if (l.departage === "bonus-proche")
        return `${prenom(prec)} passe devant ${prenom(l)} (mêmes numéros à égalité) : bonus plus proche du bonus tiré, à ${prec.ecartBonus} contre ${l.ecartBonus}.`;
      return "";
    })
    .filter(Boolean);
  const colonnes = [
    { titre: `<span aria-hidden="true">Bons</span><span class="sr-only">Bons numéros</span>`, valeur: (l) => l.bons },
    { titre: "Bonus", valeur: (l) => (l.bonus ? `✓<span class="sr-only"> trouvé</span>` : "") },
    { titre: `<span aria-hidden="true">Écart</span><span class="sr-only">Écart des numéros aux boules tirées</span>`, valeur: (l) => l.ecart },
  ];
  return podium(partie, lignes, maPlace, colonnes, notes, `<h2>Le tirage</h2>${vueTirage(partie.loto, partie.tirage, false)}`);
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
      <p class="surtitre">Partie ${esc(code)}</p>
      <h1>Rejoindre la partie</h1>
      ${carteApercu(code)}
      <p class="doux">Votre prénom s'affichera dans la liste des joueurs et au classement.</p>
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
        // L'organisateur renvoie l'état à chaque reconnexion d'un téléphone : on ne redessine l'écran
        // que s'il a changé, sinon il « saute » à chaque arrivée d'un joueur.
        const inchange = JSON.stringify(store.get(`etat:${code}`)) === JSON.stringify(etat);
        store.set(`etat:${code}`, etat);
        envoiAutomatique(code, profil, etat);
        if (!inchange && surCettePage()) rendre();
      },
      surStatut: (s) => {
        statutJoueur = s;
        if (s === "relie") l.vuRelie = true;
        if (surCettePage()) rendre();
      },
      surRecu: () => surCettePage() && rendre(),
      etatLocal: () => store.get(`etat:${code}`),
    })
  );
  const etat = lireEtat(store.get(`etat:${code}`));
  if (etat) envoiAutomatique(code, profil, etat);
  return `
    <header class="entete">
      <p class="surtitre">Joueur · partie ${esc(code)}</p>
      <h1>${esc(etat?.nom || `Partie ${code}`)}</h1>
      <div class="statuts">${etat ? badgePhase(etat.phase, true) : ""}${pastilleJoueur(l)}</div>
      <p>Bonjour <strong>${esc(profil.prenom)}</strong> !</p>
    </header>
    ${etat ? corpsJoueur(code, profil, etat) : `<p class="doux">La liste des candidats s'affichera dès que votre téléphone sera relié à l'organisateur.</p>`}`;
}

const apercus = new Map(); // code → dernier aperçu reçu de l'organisateur

/**
 * Avant le prénom : ce que l'on rejoint (nom, type de jeu et règles en bref, joueurs déjà là), d'après
 * l'aperçu envoyé par l'organisateur. Un organisateur d'avant cet ajout n'en envoie pas : l'écran le dit
 * après quelques secondes, et l'on peut rejoindre quand même.
 */
function carteApercu(code) {
  // Cette page relie en ce moment des téléphones comme organisateur : l'aperçu ne doit pas couper sa liaison.
  if (liaison?.role === "orga") return "";
  const l = assurerLiaison("apercu", code, (rejoindre) => {
    setTimeout(() => liaison?.role === "apercu" && liaison.code === code && location.hash === `#/rejoindre/${code}` && rendre(), APERCU_LENT_MS + 100);
    return apercuPartie({
      rejoindre,
      surApercu: (a) => {
        const change = JSON.stringify(apercus.get(code)) !== JSON.stringify(a);
        apercus.set(code, a);
        if (change && location.hash === `#/rejoindre/${code}`) rendre();
      },
    });
  });
  const a = apercus.get(code);
  if (!a) {
    const lent = l.erreur || Date.now() - l.debut > APERCU_LENT_MS;
    return lent
      ? `<p class="doux">Les détails de cette partie ne sont pas disponibles pour l'instant. Vérifiez le code avec l'organisateur ; vous pouvez rejoindre quand même.</p>`
      : `<p class="doux statut-attente" data-annonce="apercu"><strong>Recherche de la partie…</strong></p>`;
  }
  const nom = a.nom || `Partie ${code}`;
  const [type, regle] =
    a.mode === "loto"
      ? ["Loto", `Cochez ${descriptionLoto(a.loto)} Le plus de bons numéros au tirage gagne ; le bonus départage.`]
      : a.ordre
        ? [`Pronostic du top ${a.n}`, `Classez ${a.n} candidats parmi ${a.candidats} dans l'ordre. Le plus petit écart avec le vrai classement gagne.`]
        : [`Pronostic de ${a.n} candidats`, `Choisissez ${a.n} candidats parmi ${a.candidats}, sans les classer. Un point par candidat qui finit dans le vrai top ${a.n}.`];
  const joueurs = a.joueurs ? `<strong>${pluriel(a.joueurs, "joueur", "joueurs")}</strong> ${a.joueurs > 1 ? "ont" : "a"} déjà rejoint.` : "Personne n'a encore rejoint : vous serez la première personne inscrite.";
  const phase = { vote: " Le vote est ouvert.", clos: " Le vote est clos.", resultats: " Les résultats sont publiés." }[a.phase] ?? "";
  return `
    <section class="carte apercu" aria-labelledby="titre-apercu" data-annonce="apercu" data-annonce-texte="${esc(`Vous allez rejoindre ${nom}, ${type}. ${a.joueurs ? `${pluriel(a.joueurs, "joueur", "joueurs")} déjà inscrit${a.joueurs > 1 ? "s" : ""}` : "aucun joueur pour l'instant"}.${phase}`)}">
      <p class="surtitre">Vous allez rejoindre</p>
      <h2 id="titre-apercu">${esc(nom)}</h2>
      <div class="statuts">${badgePhase(a.phase)}<span class="badge">${esc(type)}</span></div>
      <p>${esc(regle)} <a href="#/regles">Toutes les règles</a></p>
      <p>${joueurs}</p>
    </section>`;
}

function corpsJoueur(code, profil, etat) {
  const joueurs = Object.values(etat.joueurs);
  const noms = nomsCandidats(etat.candidats);
  const maPlace = profil.place;
  const loto = etat.mode === "loto";
  const listeJoueurs = `<h2>Joueurs (${joueurs.length})</h2><ul class="avatars" role="list">${joueurs
    .map((j) => `<li class="${j.aVote ? "a-vote" : ""}">${avatar(j.prenom)}${esc(j.prenom)}${j.aVote ? `<span class="sr-only">, a voté</span>` : ""}</li>`)
    .join("")}</ul>`;
  const monProno = (liste) => {
    if (!liste) return `<p>Vous n'avez pas voté.</p>`;
    if (loto) return boulesGrille(liste, etat.tirage);
    const balise = etat.ordre ? "ol" : "ul";
    return `<${balise} class="classement-reel${etat.ordre ? "" : " sans-ordre"}" role="list">${liste.map((id) => `<li>${esc(noms.get(id))}</li>`).join("")}</${balise}>`;
  };
  // Grille ou top en cours de composition, et ce qui partira à l'organisateur.
  const composer = () => {
    if (loto) {
      const g = lireGrille("joueur", code);
      return { vue: vueGrille("joueur", etat.loto, g), liste: listeGrille(g, etat.loto) ?? [...g.numeros, ...(g.bonus ? [g.bonus] : [])] };
    }
    const liste = lireBrouillon("joueur", code);
    return { vue: vueTop("joueur", etat.candidats, etat.n, liste, etat.ordre), liste };
  };
  const quoi = loto ? "votre grille" : etat.ordre ? `votre top ${etat.n}` : `vos ${etat.n} favoris`;
  switch (etat.phase) {
    case "preparation": {
      const { vue, liste } = composer();
      const complet = liste.length === etat.n;
      return `<div class="carte">
          <h2 class="titre-carte">${loto ? "Remplissez votre grille" : etat.ordre ? `Préparez votre top ${etat.n}` : `Choisissez vos ${etat.n} favoris`}</h2>
          <p class="doux">Le vote n'est pas encore ouvert, mais vous pouvez déjà ${loto ? "cocher vos numéros" : etat.ordre ? "classer vos favoris" : "faire votre choix"}.</p>
          ${loto ? `<p class="doux">${descriptionLoto(etat.loto)}</p>` : ""}
          ${vue}
          ${
            complet
              ? `<p class="ok">✓ ${loto ? "Grille prête" : etat.ordre ? "Top prêt" : "Choix prêt"} : envoi automatique à l'ouverture du vote. Vous pourrez encore ${loto ? "la" : "le"} modifier jusqu'à la clôture.</p>`
              : `<p class="doux">Complétez ${quoi} : envoi automatique à l'ouverture du vote.</p>`
          }
        </div>${listeJoueurs}`;
    }
    case "vote": {
      const { vue, liste } = composer();
      return `<div class="carte">
          <h2 class="titre-carte">${loto ? "Remplissez votre grille" : etat.ordre ? `Classez votre top ${etat.n}` : `Choisissez vos ${etat.n} favoris`}</h2>
          ${loto ? `<p class="doux">${descriptionLoto(etat.loto)}</p>` : ""}
          ${vue}
          ${etatEnvoi(profil, liste, etat)}
        </div>${listeJoueurs}`;
    }
    case "clos":
      if (loto) {
        return `<p class="annonce">Le vote est clos. Place au tirage !</p>
          <section class="carte"><h2>Tirage au sort</h2>${vueTirage(etat.loto, etat.tirage)}</section>
          <div class="carte"><h2>Votre grille${etat.monProno && etat.tirage?.numeros.length ? ` <span class="doux">· ${resumeBons(etat.monProno, etat.tirage)}</span>` : ""}</h2>${monProno(etat.monProno)}</div>
          ${blocPronostics(etat, null)}`;
      }
      return `<p class="annonce">Le vote est clos. Place aux résultats !</p>
        <div class="carte"><h2>Votre pronostic</h2>${monProno(etat.monProno)}</div>
        ${blocPronostics(etat, null)}`;
    case "resultats":
      if (loto) {
        return `${blocClassement(etat, etat.resultat, maPlace)}
          ${etat.monProno ? `<div class="carte"><h2>Votre grille <span class="doux">· ${resumeBons(etat.monProno, etat.tirage)}</span></h2>${monProno(etat.monProno)}</div>` : ""}
          ${blocPronostics(etat, etat.resultat)}`;
      }
      return `${blocClassement(etat, etat.resultat, maPlace)}
        ${etat.monProno ? `<div class="carte"><h2>Votre détail</h2>${tableDetail(etat.monProno, etat.resultat, noms, etat.ordre)}</div>` : ""}
        ${blocPronostics(etat, etat.resultat)}`;
    default:
      return "";
  }
}

const heure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Bandeau collé en bas de l'écran : où en est le pronostic chez l'organisateur. */
function etatEnvoi(profil, liste, etat) {
  // Seul le titre du bandeau est annoncé quand il change (#annonce), pas l'explication.
  const bandeau = (classe, titre, texte, lu = titre) =>
    `<div class="actions collant"><div class="statut-envoi ${classe}"><strong data-annonce="envoi" data-annonce-texte="${esc(lu)}">${titre}</strong><span>${texte}</span></div></div>`;
  if (profil.refus)
    return bandeau("statut-ko", "✕ Non pris en compte", `L'organisateur n'a pas accepté ce pronostic${profil.refus === "clos" ? " : le vote est clos" : ""}.`);
  const recu = profil.recu ?? etat.monProno;
  if (memeListe(recu, liste))
    return bandeau(
      "statut-ok",
      `✓ Pris en compte par l'organisateur${profil.recu && profil.recuA ? ` à ${heure(profil.recuA)}` : ""}`,
      "Chaque modification lui est envoyée automatiquement jusqu'à la clôture."
    );
  if (memeListe(profil.envoye, liste))
    return bandeau("statut-attente", "Envoi en cours…", "En attente de la confirmation de l'organisateur.");
  const [mot, incomplet, envoye] =
    etat.mode === "loto" ? ["Grille", "Grille incomplète", "Elle sera envoyée"] : etat.ordre ? ["Top", "Top incomplet", "Il sera envoyé"] : ["Choix", "Choix incomplet", "Il sera envoyé"];
  if (liste.length < etat.n && recu)
    return bandeau("statut-ko", incomplet, "L'organisateur garde votre dernier pronostic complet. Complétez-le pour envoyer le nouveau.");
  if (liste.length < etat.n)
    return bandeau("", `${mot} ${liste.length}/${etat.n}`, `${envoye} automatiquement dès ${etat.mode === "loto" ? "qu'elle" : "qu'il"} sera complet${etat.mode === "loto" ? "e" : ""}.`, `${mot} ${liste.length} sur ${etat.n}`);
  return bandeau("statut-attente", "Envoi en attente", "Il partira dès que votre téléphone sera relié à l'organisateur.");
}

function tableDetail(prono, resultat, noms, ordre = true) {
  if (!ordre) {
    const points = prono.filter((id) => resultat.includes(id)).length;
    return `<table>
      <caption class="sr-only">Détail de votre choix</caption>
      <thead><tr><th scope="col">Candidat</th><th scope="col">Rang réel</th><th scope="col">Point</th></tr></thead>
      <tbody>${prono
        .map((id) => {
          const rang = resultat.indexOf(id) + 1;
          return `<tr><td>${esc(noms.get(id))}</td><td>${rang || "hors top"}</td><td>${rang ? 1 : 0}</td></tr>`;
        })
        .join("")}</tbody>
      <tfoot><tr><td colspan="2">Total</td><td><strong>${points}</strong></td></tr></tfoot>
    </table>`;
  }
  const lignes = detail(prono, resultat);
  const total = lignes.reduce((s, l) => s + l.ecart, 0);
  return `<table>
      <caption class="sr-only">Détail de votre pronostic</caption>
      <thead><tr><th scope="col">Candidat</th><th scope="col">Prévu</th><th scope="col">Réel</th><th scope="col">Écart</th></tr></thead>
      <tbody>${lignes
        .map((l) => `<tr><td>${esc(noms.get(l.id))}</td><td>${l.prevue}</td><td>${l.horsTop ? "hors top" : l.reelle}</td><td>${l.ecart}</td></tr>`)
        .join("")}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td><strong>${total}</strong></td></tr></tfoot>
    </table>`;
}

function pastilleJoueur(l) {
  if (l.erreur) return `<p class="pastille pastille-ko">La liaison n'a pas pu démarrer. Rechargez la page.</p>`;
  if (statutJoueur === "plein") return `<p class="pastille pastille-ko">La partie est complète (${BORNES.joueursMax} joueurs).</p>`;
  if (statutJoueur === "relie") return `<p class="pastille pastille-ok" data-annonce="liaison">Relié à l'organisateur</p>`;
  const lent = !l.vuRelie && Date.now() - l.debut > LIAISON_LENTE_MS;
  return `<p class="pastille" data-annonce="liaison">${statutJoueur === "accueil" ? "Connexion à l'organisateur…" : "En attente de l'organisateur…"}</p>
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
    const champ = document.getElementById("prenom");
    const prenom = nettoyerPrenom(champ.value);
    signalerErreur(champ, document.getElementById("erreur-prenom"), prenom ? null : "Indiquez votre prénom.");
    if (!prenom) return;
    sauverProfil(code, { jeton: nouveauJeton(), prenom });
    rendre();
  });
}

/**
 * Envoi sans bouton, pendant le vote, d'un top complet : à chaque modification du joueur (modif),
 * et à l'ouverture du vote pour un top préparé avant, tant que rien n'a été envoyé ni saisi pour lui.
 */
function envoiAutomatique(code, profil, etat, modif = false) {
  if (etat.phase !== "vote") return;
  if (!modif && (profil.envoye || etat.monProno)) return;
  if (liaison?.role !== "joueur" || liaison.code !== code || !liaison.objet) return;
  const liste = etat.mode === "loto" ? listeGrille(lireGrille("joueur", code), etat.loto) : lireBrouillon("joueur", code);
  if (!liste || liste.length !== etat.n || memeListe(profil.envoye, liste)) return;
  liaison.objet.envoyerProno(liste);
}

// --- Écrans simples ----------------------------------------------------------------------------

function vueAccueil() {
  const orga = store.get("orga:dernier");
  const partie = orga && chargerPartie(orga);
  const joueur = store.get("joueur:dernier");
  return `
    <section class="accroche">
      <p class="surtitre">Eurovision · Miss France · Loto · entre amis</p>
      <h1>Faites vos pronos, <span class="surligne">la soirée commence.</span></h1>
      <p>Chacun classe son top sur son téléphone. À l'annonce des résultats, l'appli désigne le pronostic le plus proche.</p>
      <div class="actions">
        <a class="btn btn-principal btn-grand" href="#/orga">Organiser une partie</a>
        <a class="btn btn-grand" href="#/rejoindre">Rejoindre une partie</a>
      </div>
    </section>
    <ol class="etapes" role="list">
      <li><strong>L'organisateur crée la partie</strong><span>Il choisit les candidats et la taille du top, ou lance un loto.</span></li>
      <li><strong>Les amis rejoignent</strong><span>Avec un QR code, sans compte ni installation.</span></li>
      <li><strong>Chacun classe son top</strong><span>Jusqu'à la clôture du vote, puis place au verdict.</span></li>
    </ol>
    ${
      partie || joueur
        ? `<h2>Reprendre</h2><div class="actions reprendre">
            ${partie ? `<a class="btn" href="#/orga/${esc(orga)}">Ma partie « ${esc(partie.nom || orga)} » (organisateur)</a>` : ""}
            ${joueur ? `<a class="btn" href="#/rejoindre/${esc(joueur)}">La partie ${esc(joueur)} (joueur)</a>` : ""}
          </div>`
        : ""
    }`;
}

function vueSaisieCode() {
  return `
    <p class="surtitre">Joueur</p>
    <h1>Rejoindre une partie</h1>
    <p class="doux">Scannez le QR code de l'organisateur, ou tapez le code affiché sur son écran.</p>
    <form id="form-code" class="carte" novalidate>
      <label for="code">Code de la partie</label>
      <p class="doux" id="aide-code">6 lettres ou chiffres, affichés sur l'écran de l'organisateur.</p>
      <input type="text" id="code" class="code-saisie" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" required aria-describedby="aide-code">
      <p class="erreur" id="erreur-code" hidden>Ce code n'est pas valide : il fait 6 caractères.</p>
      <div class="actions"><button class="btn btn-principal" type="submit">Rejoindre</button></div>
    </form>`;
}

function brancherSaisieCode() {
  document.getElementById("form-code")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const champ = document.getElementById("code");
    const code = lireCode(champ.value);
    signalerErreur(champ, document.getElementById("erreur-code"), code ? null : "Ce code n'est pas valide : il fait 6 caractères.");
    if (code) location.hash = `#/rejoindre/${code}`;
  });
}

function vueRegles() {
  return `
    <p class="surtitre">Comment on joue</p>
    <h1>Règles</h1>
    <ol class="etapes" role="list">
      <li>L'organisateur crée la partie et prépare la liste des candidats.</li>
      <li>Les joueurs rejoignent avec le code ou le QR code.</li>
      <li>Quand l'organisateur ouvre le vote, chacun classe son top N (par exemple le top 5 de Miss France). On peut le préparer avant : il part tout seul à l'ouverture du vote, puis chaque modification est envoyée automatiquement.</li>
      <li>L'organisateur ferme le vote au début de l'annonce des résultats, puis saisit le classement réel.</li>
    </ol>
    <h2>Qui gagne ?</h2>
    <p>Pour chaque candidat de votre top, on compte l'écart entre la place que vous aviez prévue et sa vraie place. Un candidat absent du vrai top compte comme s'il était juste après le dernier. <strong>Le plus petit écart total gagne.</strong></p>
    <p>À égalité d'écart, on départage dans cet ordre :</p>
    <ol>
      <li><strong>le plus de places exactes</strong> ;</li>
      <li><strong>la gagnante placée 1re le plus tôt</strong> : on regarde depuis quand la vraie gagnante est en tête de votre top, d'après l'heure où l'organisateur a reçu ce pronostic (pas l'heure de votre téléphone). Les autres modifications ne comptent pas. Si vous ne l'avez pas mise 1re, vous passez après ceux qui l'ont fait ;</li>
      <li>sinon, ex æquo.</li>
    </ol>
    <div class="carte">
      <p class="titre-carte">Exemple, top 3, résultat réel : A, B, C.</p>
      <div class="defilant"><table>
        <caption class="sr-only">Exemple de calcul</caption>
        <thead><tr><th scope="col">Pronostic</th><th scope="col">Écarts</th><th scope="col">Total</th></tr></thead>
        <tbody>
          <tr><td>A, C, B</td><td>0 + 1 + 1</td><td><strong>2</strong></td></tr>
          <tr><td>B, A, D</td><td>1 + 1 + 1</td><td><strong>3</strong></td></tr>
          <tr><td>D, A, B</td><td>3 + 1 + 1</td><td><strong>5</strong></td></tr>
        </tbody>
      </table></div>
    </div>
    <h2>Sans deviner l'ordre</h2>
    <p>L'organisateur peut décider que l'ordre ne compte pas. Chacun choisit alors N candidats sans les classer, et marque <strong>un point par candidat qui finit dans le vrai top N</strong>. Le plus de points gagne ; à égalité, passe devant celui qui avait choisi la gagnante ; sinon, ex æquo.</p>
    <h2>Le loto</h2>
    <p>Comme au Loto : chacun coche ses numéros (par exemple 5 parmi 49) et <strong>un numéro bonus parmi 12</strong>, jusqu'à la clôture du vote. L'organisateur lance ensuite le tirage au sort, boule après boule, en direct sur tous les téléphones, puis le numéro bonus.</p>
    <p><strong>Le plus de bons numéros gagne.</strong> À égalité, on départage dans cet ordre :</p>
    <ol>
      <li><strong>le numéro bonus trouvé</strong> ;</li>
      <li><strong>les numéros les plus proches</strong> : pour chaque numéro joué, on compte l'écart avec la boule tirée la plus proche (0 pour un bon numéro), et le plus petit total passe devant. Utile à peu de joueurs, quand personne n'a de bon numéro ;</li>
      <li><strong>le bonus le plus proche</strong> du bonus tiré ;</li>
      <li>sinon, ex æquo.</li>
    </ol>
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

// --- Accessibilité : annonces, erreurs, focus et saisies gardés d'un rendu à l'autre ---------------
// Chaque rendu remplace tout le contenu de <main> (actions, messages de la liaison) : sans ce qui suit,
// le focus clavier retomberait sur <body> et un champ en cours de frappe serait vidé. Voir
// docs/accessibilite.md.

const zoneAnnonce = document.getElementById("annonce");
let annoncesEnAttente = [];
let minuteurAnnonce = null;
/** Message lu par les lecteurs d'écran (région live #annonce, hors de <main>, jamais recréée). */
function annoncer(texte) {
  if (!texte) return;
  annoncesEnAttente.push(texte);
  clearTimeout(minuteurAnnonce);
  minuteurAnnonce = setTimeout(() => {
    const message = annoncesEnAttente.join(" ");
    annoncesEnAttente = [];
    zoneAnnonce.textContent = "";
    setTimeout(() => (zoneAnnonce.textContent = message), 50); // vidée puis remplie : relue même si identique
  }, 100);
}

/** Erreur d'un champ (texte), ou null pour l'effacer : message lié au champ, focus sur le champ. */
function signalerErreur(champ, erreur, texte) {
  const decrit = (champ.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== erreur.id);
  if (texte) {
    erreur.textContent = texte;
    decrit.push(erreur.id);
    champ.setAttribute("aria-invalid", "true");
    // Déjà sur le champ (touche Entrée) : le focus ne bouge pas, donc on annonce l'erreur.
    if (document.activeElement === champ) annoncer(texte);
    else champ.focus();
  } else {
    champ.removeAttribute("aria-invalid");
  }
  erreur.hidden = !texte;
  if (decrit.length) champ.setAttribute("aria-describedby", decrit.join(" "));
  else champ.removeAttribute("aria-describedby");
}

const actif = (e) => !e.disabled && e.getClientRects().length > 0;
const focalisables = () => [...app.querySelectorAll("a[href], button, input, textarea, select, summary")].filter(actif);
const groupe = (action) => [...app.querySelectorAll(`[data-action="${CSS.escape(action)}"]`)].filter(actif);

// Actions qui changent d'écran ou de phase : le focus repart du début du contenu.
const ACTIONS_DEBUT = new Set(["modifier", "ouvrir-vote", "fermer-vote", "publier", "corriger", "annuler-correction"]);

function memoriserFocus() {
  const a = document.activeElement;
  if (!a || a === app || !app.contains(a)) return null;
  return {
    id: a.id,
    action: a.dataset.action,
    candidat: a.dataset.id,
    numero: a.dataset.n,
    href: a.getAttribute("href"),
    rang: focalisables().indexOf(a),
    rangGroupe: a.dataset.action ? groupe(a.dataset.action).indexOf(a) : -1,
    selection: a.id && typeof a.selectionStart === "number" ? [a.selectionStart, a.selectionEnd] : null,
  };
}

/** Élément qui reprend le focus : le même, sinon son plus proche équivalent dans le nouveau rendu. */
function elementEquivalent(f) {
  if (f.id) return document.getElementById(f.id);
  if (f.href) return focalisables().find((e) => e.getAttribute("href") === f.href);
  if (!f.action) return focalisables()[Math.min(f.rang, focalisables().length - 1)];
  if (ACTIONS_DEBUT.has(f.action)) return app;
  if (f.numero) {
    const memeCase = app.querySelector(`[data-action="${CSS.escape(f.action)}"][data-n="${CSS.escape(f.numero)}"]`);
    if (memeCase && actif(memeCase)) return memeCase;
  }
  const memeCandidat = f.candidat ? [...app.querySelectorAll(`.mini[data-id="${CSS.escape(f.candidat)}"]`)].filter(actif) : [];
  const exact = memeCandidat.find((e) => e.dataset.action === f.action);
  const dansGroupe = () => {
    const g = groupe(f.action);
    return g.length ? g[Math.min(f.rangGroupe, g.length - 1)] : null;
  };
  // Tuile ajoutée : on reste sur les tuiles (candidat suivant) ; top complet : sur le candidat ajouté.
  if (f.action === "top-ajouter") return dansGroupe() ?? memeCandidat.find((e) => e.dataset.action === "top-retirer");
  // Monter / descendre : on suit le candidat ; arrivé en haut ou en bas, l'autre flèche.
  return exact ?? memeCandidat[0] ?? dansGroupe() ?? focalisables()[Math.min(f.rang, focalisables().length - 1)];
}

function restaurerFocus(f) {
  const cible = elementEquivalent(f) ?? app;
  cible.focus({ preventScroll: true });
  if (cible !== app && f.selection && cible.id === f.id) {
    try {
      cible.setSelectionRange(...f.selection);
    } catch {
      // champ number : pas de sélection
    }
  }
}

/** Valeurs tapées (champs à id modifiés), remises après un nouveau rendu du même écran. */
const memoriserSaisies = () =>
  [...app.querySelectorAll("input[id], textarea[id]")].filter((e) => e.value !== e.defaultValue).map((e) => [e.id, e.value]);
function restaurerSaisies(saisies) {
  for (const [id, valeur] of saisies) {
    const champ = document.getElementById(id);
    if (champ && app.contains(champ)) champ.value = valeur;
  }
}

// Textes à annoncer quand ils changent sur un même écran (phase, liaison, envoi du pronostic…).
let textesAnnonces = new Map();
function annoncerChangements(memeEcran) {
  const textes = new Map(
    [...app.querySelectorAll("[data-annonce]")].map((e) => [
      e.dataset.annonce,
      (e.dataset.annonceTexte ?? e.textContent).replace(/[✓✕]/g, "").replace(/\s+/g, " ").trim(),
    ])
  );
  if (memeEcran) {
    for (const [cle, texte] of textes) if (texte && textesAnnonces.get(cle) !== texte) annoncer(/[.!?…]$/.test(texte) ? texte : `${texte}.`);
  }
  textesAnnonces = textes;
}

// Bandeaux collés en bas : la page garde une marge de défilement de leur hauteur, pour qu'un élément
// qui reçoit le focus ne passe pas dessous ; un bandeau trop haut (gros caractères, petit écran) n'est
// plus collé, sinon il cacherait la page.
function ajusterCollants() {
  let bas = 0;
  for (const barre of app.querySelectorAll(".actions.collant")) {
    barre.classList.remove("libre");
    if (barre.offsetHeight > window.innerHeight * 0.3) barre.classList.add("libre");
    else bas = Math.max(bas, barre.offsetHeight);
  }
  const racine = document.documentElement.style;
  const maj = document.getElementById("maj");
  const hautMaj = maj && !maj.hidden ? maj.offsetHeight : 0;
  racine.setProperty("--hauteur-barre", `${document.querySelector(".barre")?.offsetHeight ?? 0}px`);
  racine.setProperty("--marge-haut", `${(document.querySelector(".barre")?.offsetHeight ?? 0) + hautMaj}px`);
  racine.setProperty("--marge-bas", `${bas}px`);
}
window.addEventListener("resize", ajusterCollants);

/** Titre de l'onglet, lu par les lecteurs d'écran à chaque changement d'écran. */
function titrePage(route) {
  const titre = app.querySelector("h1")?.textContent.replace(/\s+/g, " ").trim();
  return route && titre ? `${titre} · Prono Party` : "Prono Party";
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
    recuperer: vueRecuperer,
  };
  const html = (vues[route] ?? vueAccueil)();
  if (!html) return;
  // Un nouveau rendu de la même page (liaison, nouveau joueur) garde l'état des <details> ouverts,
  // la position de défilement, le focus et les champs en cours de frappe.
  const meme = derniereRoute === location.hash;
  const ouverts = [...app.querySelectorAll("details")].map((d) => d.open);
  const defilement = window.scrollY;
  const titre = app.querySelector("h1")?.textContent;
  const focus = memoriserFocus();
  const saisies = memoriserSaisies();
  app.innerHTML = html;
  // Même écran : même adresse et même titre (la préparation et le tableau de bord partagent l'adresse).
  const memeEcran = meme && app.querySelector("h1")?.textContent === titre;
  if (meme) {
    app.querySelectorAll("details").forEach((d, i) => (d.open = ouverts[i] ?? d.open));
    window.scrollTo(0, defilement);
  }
  if (memeEcran) restaurerSaisies(saisies);
  document.title = titrePage(route);
  dessinerQr();
  brancherSaisieCode();
  brancherRecuperer();
  if (route === "orga" && code) {
    brancherPreparation(code);
    brancherOrga(code);
  }
  if (route === "rejoindre" && code) brancherJoueur(code);
  ajusterCollants();
  if (!meme) app.focus({ preventScroll: true });
  else if (focus) memeEcran ? restaurerFocus(focus) : app.focus({ preventScroll: true });
  annoncerChangements(memeEcran);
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
  if (action.startsWith("loto-")) return actionGrille(action, bouton, code);
  if (route === "orga") return actionOrga(action, bouton, code);
});

// --- Nouvelle version du site --------------------------------------------------------------------
// Le service worker (sw.js) cherche une nouvelle version et prend la main dès qu'elle est publiée ; un
// bandeau propose alors de recharger, sans l'imposer : la partie est enregistrée sur l'appareil.
const bandeauMaj = document.getElementById("maj");
function montrerMaj() {
  if (!bandeauMaj.hidden) return;
  bandeauMaj.hidden = false;
  ajusterCollants();
}
document.getElementById("maj-recharger").addEventListener("click", () => location.reload());
document.getElementById("maj-plus-tard").addEventListener("click", () => {
  bandeauMaj.hidden = true;
  ajusterCollants();
  annoncer("Mise à jour reportée : elle se fera au prochain chargement de la page.");
});

if ("serviceWorker" in navigator && window.isSecureContext) {
  // La première prise en main (première visite) n'est pas une mise à jour : pas de bandeau.
  let dejaControlee = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (dejaControlee) montrerMaj();
    dejaControlee = true;
  });
  navigator.serviceWorker
    .register("sw.js")
    .then((enregistrement) => {
      // Une page d'organisateur ou de joueur reste ouverte toute la soirée : on cherche une nouvelle
      // version à chaque retour au premier plan, et toutes les 10 minutes.
      const verifier = () => enregistrement.update().catch(() => {});
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && verifier());
      setInterval(verifier, 10 * 60 * 1000);
    })
    .catch(() => {});
}

window.addEventListener("hashchange", () => {
  edition = false;
  correction = false;
  rendre();
});
rendre();
