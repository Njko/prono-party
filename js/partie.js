// Code de partie et validation des données reçues. Module pur, sans accès au navigateur.

// Sans 0/O, 1/I/L : un code se dicte et se tape sans ambiguïté.
export const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LONGUEUR_CODE = 6;

export const BORNES = { candidatsMin: 2, candidatsMax: 60, nMax: 10, joueursMax: 40, prenomMax: 20 };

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
