// Calcul du vainqueur (voir docs/specification.md, « Calcul du vainqueur »). Module pur.
//
// Chaque candidat a une place réelle : sa place dans le top N réel, sinon N + 1.
// Écart d'un joueur = somme, sur ses N candidats pronostiqués, de |place pronostiquée − place réelle|.
// Le plus petit écart gagne. À égalité d'écart : 1) le plus de places exactes ; 2) la gagnante réelle
// placée 1re le plus tôt (heure de réception chez l'organisateur du prono où elle est passée en tête,
// la plus éloignée de la clôture) ; un joueur qui ne l'a pas en tête passe après ; 3) sinon ex aequo.

/** Écart total d'un pronostic par rapport au résultat réel (top N, dans l'ordre). */
export function ecart(pronostic, resultat) {
  const n = resultat.length;
  const placeReelle = new Map(resultat.map((id, i) => [id, i + 1]));
  return pronostic.reduce((total, id, i) => total + Math.abs(i + 1 - (placeReelle.get(id) ?? n + 1)), 0);
}

/** Détail d'un pronostic : pour chaque candidat pronostiqué, sa place réelle et l'écart. */
export function detail(pronostic, resultat) {
  const n = resultat.length;
  const placeReelle = new Map(resultat.map((id, i) => [id, i + 1]));
  return pronostic.map((id, i) => {
    const reelle = placeReelle.get(id) ?? n + 1;
    return { id, prevue: i + 1, reelle, horsTop: !placeReelle.has(id), ecart: Math.abs(i + 1 - reelle) };
  });
}

/** Nombre de candidats pronostiqués exactement à leur place réelle. */
export function placesExactes(pronostic, resultat) {
  return pronostic.reduce((total, id, i) => total + (resultat[i] === id ? 1 : 0), 0);
}

/**
 * Heure de mise en tête à garder pour un pronostic reçu par l'organisateur : l'heure de réception si
 * le 1er candidat change (ou s'il n'y avait pas de pronostic), sinon l'heure précédente. Elle dit
 * ainsi depuis quand le 1er candidat actuel est en tête, sans tenir compte des autres modifications.
 */
export function heureEnTete(ancien, ancienneHeure, nouveau, maintenant) {
  return Array.isArray(ancien) && ancien[0] === nouveau[0] && Number.isFinite(ancienneHeure) ? ancienneHeure : maintenant;
}

/**
 * Classement des joueurs.
 * pronostics : { [place]: [ids dans l'ordre] } ; les joueurs sans pronostic ne sont pas classés.
 * enTete : { [place]: heure (ms) depuis laquelle son 1er candidat est en tête }, facultatif.
 * Renvoie [{ place, ecart, exactes, vainqueurTrouve, trouveA, rang, departage }], du meilleur au
 * moins bon ; trouveA est l'heure de mise en tête de la gagnante (null si elle n'est pas 1re) ;
 * departage dit ce qui a séparé la ligne de la précédente à égalité d'écart (« exactes » ou
 * « heure »), sinon null. Des ex aequo partagent le même rang (1, 1, 3…).
 */
export function classement(pronostics, resultat, enTete = {}) {
  const lignes = Object.entries(pronostics)
    .filter(([, prono]) => Array.isArray(prono) && prono.length)
    .map(([place, prono]) => {
      const vainqueurTrouve = prono[0] === resultat[0];
      const heure = Number(enTete?.[place]);
      return {
        place: Number(place),
        ecart: ecart(prono, resultat),
        exactes: placesExactes(prono, resultat),
        vainqueurTrouve,
        trouveA: vainqueurTrouve && Number.isFinite(heure) ? heure : null,
      };
    });
  // Gagnante en tête sans heure connue (partie d'avant ce critère) : après les heures connues, mais
  // devant ceux qui ne l'ont pas en tête.
  const tot = (l) => l.trouveA ?? (l.vainqueurTrouve ? Number.MAX_VALUE : Infinity);
  const parHeure = (a, b) => (tot(a) === tot(b) ? 0 : tot(a) < tot(b) ? -1 : 1);
  const avant = (a, b) => a.ecart - b.ecart || b.exactes - a.exactes || parHeure(a, b);
  lignes.sort((a, b) => avant(a, b) || a.place - b.place);
  lignes.forEach((ligne, i) => {
    const prec = lignes[i - 1];
    ligne.rang = prec && avant(prec, ligne) === 0 ? prec.rang : i + 1;
    ligne.departage =
      !prec || prec.ecart !== ligne.ecart || ligne.rang === prec.rang ? null : prec.exactes !== ligne.exactes ? "exactes" : "heure";
  });
  return lignes;
}

// --- Partie sans ordre ----------------------------------------------------------------------------
// L'organisateur peut décider que l'ordre ne compte pas : chaque joueur choisit N candidats, et
// marque un point par candidat présent dans le top N réel. Le plus de points gagne ; à égalité, passe
// devant celui qui a choisi la gagnante ; sinon ex aequo.

/** Nombre de candidats choisis qui sont dans le top N réel. */
export function trouves(pronostic, resultat) {
  const reel = new Set(resultat);
  return pronostic.reduce((total, id) => total + (reel.has(id) ? 1 : 0), 0);
}

/**
 * Classement d'une partie sans ordre : [{ place, trouves, vainqueurTrouve, rang, departage }], du
 * meilleur au moins bon ; departage vaut « gagnante » quand le choix de la gagnante a séparé deux
 * joueurs à égalité de points.
 */
export function classementSansOrdre(pronostics, resultat) {
  const lignes = Object.entries(pronostics)
    .filter(([, prono]) => Array.isArray(prono) && prono.length)
    .map(([place, prono]) => ({ place: Number(place), trouves: trouves(prono, resultat), vainqueurTrouve: prono.includes(resultat[0]) }));
  const avant = (a, b) => b.trouves - a.trouves || Number(b.vainqueurTrouve) - Number(a.vainqueurTrouve);
  lignes.sort((a, b) => avant(a, b) || a.place - b.place);
  lignes.forEach((l, i) => {
    const prec = lignes[i - 1];
    l.rang = prec && avant(prec, l) === 0 ? prec.rang : i + 1;
    l.departage = prec && prec.trouves === l.trouves && l.rang !== prec.rang ? "gagnante" : null;
  });
  return lignes;
}
