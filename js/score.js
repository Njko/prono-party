// Calcul du vainqueur (voir docs/specification.md, « Calcul du vainqueur »). Module pur.
//
// Chaque candidat a une place réelle : sa place dans le top N réel, sinon N + 1.
// Écart d'un joueur = somme, sur ses N candidats pronostiqués, de |place pronostiquée − place réelle|.
// Le plus petit écart gagne ; à égalité, passe devant qui a trouvé le vainqueur ; sinon ex aequo.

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

/**
 * Classement des joueurs.
 * pronostics : { [place]: [ids dans l'ordre] } ; les joueurs sans pronostic ne sont pas classés.
 * Renvoie [{ place, ecart, vainqueurTrouve, rang }], du meilleur au moins bon ; des ex aequo
 * partagent le même rang (1, 1, 3…).
 */
export function classement(pronostics, resultat) {
  const lignes = Object.entries(pronostics)
    .filter(([, prono]) => Array.isArray(prono) && prono.length)
    .map(([place, prono]) => ({
      place: Number(place),
      ecart: ecart(prono, resultat),
      vainqueurTrouve: prono[0] === resultat[0],
    }));
  const avant = (a, b) => a.ecart - b.ecart || Number(b.vainqueurTrouve) - Number(a.vainqueurTrouve);
  lignes.sort((a, b) => avant(a, b) || a.place - b.place);
  lignes.forEach((ligne, i) => {
    ligne.rang = i > 0 && avant(lignes[i - 1], ligne) === 0 ? lignes[i - 1].rang : i + 1;
  });
  return lignes;
}
