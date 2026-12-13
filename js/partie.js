// Code de partie et validation des données reçues. Module pur, sans accès au navigateur.

import { lireReglesLoto, validerGrille, lireTirage, resultatTirage } from "./loto.js";

// Sans 0/O, 1/I/L : un code se dicte et se tape sans ambiguïté.
export const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LONGUEUR_CODE = 6;

export const BORNES = { candidatsMin: 2, candidatsMax: 60, nMax: 10, joueursMax: 40, prenomMax: 20, nomMax: 40 };

export const PHASES = ["preparation", "vote", "clos", "resultats"];

// Modes de jeu : « classement » (top N de candidats, ordre à deviner ou non) ou « loto ».
export const MODES = ["classement", "loto"];
export const modeDe = (jeu) => (jeu?.mode === "loto" ? "loto" : "classement");
/** Vrai si l'ordre du top compte (par défaut, et pour les parties créées avant l'option). */
export const avecOrdre = (jeu) => jeu?.ordre !== false;

/**
 * Pronostic d'un joueur selon le jeu ({ mode, candidats, n, loto }) : top de candidats ou grille de
 * loto. Renvoie la liste nettoyée, ou null si elle n'est pas recevable.
 */
export function validerProno(liste, jeu) {
  if (modeDe(jeu) === "loto") return validerGrille(liste, lireReglesLoto(jeu.loto));
  return validerPronostic(liste, jeu.candidats.map((c) => c.id), jeu.n);
}

/** Nouveau code de partie, tiré au hasard (crypto.getRandomValues). */
export function nouveauCode(aleatoire = (tableau) => crypto.getRandomValues(tableau)) {
  const octets = aleatoire(new Uint8Array(LONGUEUR_CODE));
  return Array.from(octets, (o) => ALPHABET[o % ALPHABET.length]).join("");
}

/** Code tapé par un joueur, remis en forme ; null s'il n'est pas valide. */
export function lireCode(saisie) {
  const code = String(saisie ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== LONGUEUR_CODE) return null;
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** Prénom nettoyé (espaces, caractères de balisage, longueur) ; chaîne vide s'il n'en reste rien. */
export function nettoyerPrenom(saisie) {
  return String(saisie ?? "")
    .replace(/[<>\n\r\t|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BORNES.prenomMax);
}

/** Deux prénoms identiques aux majuscules, accents et espaces près (« Raton 🦝 » = « raton🦝 »). */
export function memePrenom(a, b) {
  const cle = (p) => nettoyerPrenom(p).normalize("NFD").replace(/[\u0300-\u036f\s]/g, "").toLocaleLowerCase("fr");
  return cle(a) !== "" && cle(a) === cle(b);
}

/**
 * Pronostic reçu d'un téléphone : N identifiants de candidats existants et distincts.
 * Renvoie la liste nettoyée, ou null si le pronostic n'est pas recevable.
 */
export function validerPronostic(pronostic, idsCandidats, n) {
  if (!Array.isArray(pronostic) || pronostic.length !== n) return null;
  const connus = new Set(idsCandidats);
  const liste = pronostic.map(String);
  if (!liste.every((id) => connus.has(id))) return null;
  return new Set(liste).size === n ? liste : null;
}

/** Texte court nettoyé (nom de partie, nom de candidat). */
export function nettoyerTexte(saisie, max = BORNES.nomMax) {
  return String(saisie ?? "")
    .replace(/[<>\n\r\t|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Liste de candidats tapée par l'organisateur, un par ligne : doublons et lignes vides retirés. */
export function lireCandidats(texte) {
  const vus = new Set();
  const noms = [];
  for (const ligne of String(texte ?? "").split("\n")) {
    const nom = nettoyerTexte(ligne);
    const cle = nom.toLocaleLowerCase("fr");
    if (!nom || vus.has(cle)) continue;
    vus.add(cle);
    noms.push(nom);
  }
  return noms.slice(0, BORNES.candidatsMax).map((nom, i) => ({ id: `c${i + 1}`, nom }));
}

/** Taille du top demandée, ramenée entre 1 et min(nMax, nombre de candidats). */
export function bornerN(n, nbCandidats) {
  const max = Math.min(BORNES.nMax, nbCandidats);
  return Math.max(1, Math.min(max, Math.round(Number(n)) || 1));
}

/** Jeton aléatoire d'un téléphone : il retrouve sa place après une coupure. */
export function nouveauJeton(aleatoire = (tableau) => crypto.getRandomValues(tableau)) {
  return Array.from(aleatoire(new Uint8Array(12)), (o) => o.toString(16).padStart(2, "0")).join("");
}

export const jetonValide = (jeton) => typeof jeton === "string" && /^[0-9a-f]{24}$/.test(jeton);

/**
 * État de la partie reçu de l'organisateur par un téléphone, vérifié et nettoyé ; null s'il n'est pas
 * recevable.
 */
export function lireEtat(brut) {
  if (!brut || typeof brut !== "object") return null;
  if (!PHASES.includes(brut.phase)) return null;
  const mode = modeDe(brut);
  let candidats = [];
  let n = 0;
  let loto = null;
  if (mode === "loto") {
    loto = lireReglesLoto(brut.loto);
    n = loto.nombres + 1;
  } else {
    if (!Array.isArray(brut.candidats)) return null;
    candidats = brut.candidats
      .slice(0, BORNES.candidatsMax)
      .map((c) => ({ id: String(c?.id ?? "").slice(0, 8), nom: nettoyerTexte(c?.nom) }))
      .filter((c) => /^c\d{1,2}$/.test(c.id) && c.nom);
    if (candidats.length < BORNES.candidatsMin) return null;
    n = bornerN(brut.n, candidats.length);
  }
  const jeu = { mode, candidats, n, loto };
  const joueurs = {};
  for (const [cle, j] of Object.entries(brut.joueurs && typeof brut.joueurs === "object" ? brut.joueurs : {})) {
    const place = Number(cle);
    const prenom = nettoyerPrenom(j?.prenom);
    if (Number.isInteger(place) && place >= 1 && place <= BORNES.joueursMax && prenom) {
      joueurs[place] = { prenom, aVote: Boolean(j?.aVote) };
    }
  }
  const pronostics = {};
  for (const [cle, liste] of Object.entries(brut.pronostics && typeof brut.pronostics === "object" ? brut.pronostics : {})) {
    const valide = validerProno(liste, jeu);
    if (joueurs[cle] && valide) pronostics[cle] = valide;
  }
  // Heures de mise en tête (départage des ex aequo), seulement pour les pronostics gardés.
  const enTete = {};
  for (const [cle, heure] of Object.entries(brut.enTete && typeof brut.enTete === "object" ? brut.enTete : {})) {
    if (pronostics[cle] && Number.isFinite(heure) && heure > 0) enTete[cle] = heure;
  }
  // Loto : tirage visible en direct pendant la phase « clos », complet aux résultats.
  const tirage = mode === "loto" && (brut.phase === "clos" || brut.phase === "resultats") ? lireTirage(brut.tirage, loto) : null;
  const resultat =
    brut.phase !== "resultats" ? null : mode === "loto" ? resultatTirage(tirage, loto) : validerPronostic(brut.resultat, candidats.map((c) => c.id), n);
  return {
    phase: brut.phase,
    mode,
    ordre: mode === "classement" ? avecOrdre(brut) : false,
    loto,
    nom: nettoyerTexte(brut.nom),
    candidats,
    n,
    joueurs,
    pronostics,
    enTete,
    monProno: validerProno(brut.monProno, jeu),
    tirage,
    resultat,
  };
}

/**
 * Brouillon d'un joueur, gardé par noms de candidats, reporté sur la liste actuelle : l'organisateur
 * peut encore modifier les candidats (et donc leurs identifiants) ou la taille du top avant le vote.
 * Les candidats disparus sont retirés ; renvoie la liste d'identifiants actuels, N au plus.
 */
export function reporterBrouillon(noms, candidats, n) {
  if (!Array.isArray(noms)) return [];
  const parNom = new Map(candidats.map((c) => [c.nom.toLocaleLowerCase("fr"), c.id]));
  const ids = noms.map((nom) => parNom.get(String(nom).toLocaleLowerCase("fr"))).filter(Boolean);
  return [...new Set(ids)].slice(0, n);
}

/**
 * Aperçu de la partie envoyé par l'organisateur à un téléphone qui n'a pas encore donné son prénom :
 * nom, type de jeu et ses règles en bref, nombre de joueurs déjà inscrits, phase. Null s'il n'est pas
 * recevable.
 */
export function lireApercu(brut) {
  if (!brut || typeof brut !== "object" || !PHASES.includes(brut.phase)) return null;
  const mode = modeDe(brut);
  const joueurs = Math.round(Number(brut.joueurs));
  const apercu = {
    phase: brut.phase,
    mode,
    nom: nettoyerTexte(brut.nom),
    joueurs: Number.isFinite(joueurs) ? Math.max(0, Math.min(BORNES.joueursMax, joueurs)) : 0,
  };
  if (mode === "loto") return { ...apercu, ordre: false, loto: lireReglesLoto(brut.loto) };
  const candidats = Math.round(Number(brut.candidats));
  if (!Number.isFinite(candidats) || candidats < BORNES.candidatsMin) return null;
  const nb = Math.min(BORNES.candidatsMax, candidats);
  return { ...apercu, ordre: avecOrdre(brut), candidats: nb, n: bornerN(brut.n, nb), loto: null };
}
