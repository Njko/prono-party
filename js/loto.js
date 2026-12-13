// Mode loto : grilles, tirage au sort et classement. Module pur, sans accès au navigateur.
//
// Comme le Loto de la Française des jeux : chaque joueur coche K numéros parmi 1…M et un numéro bonus
// parmi 1…12. L'organisateur tire au sort K boules, puis le numéro bonus. Le classement se fait au
// nombre de bons numéros, puis au bonus trouvé, puis (utile à peu de joueurs) aux numéros les plus
// proches des boules tirées, puis au bonus le plus proche ; sinon ex aequo.
//
// Une grille (pronostic ou tirage complet) est une liste de K + 1 entiers : les K numéros dans l'ordre
// croissant (pour un pronostic) ou de tirage (pour le résultat), puis le numéro bonus.

export const LOTO_DEFAUT = { nombres: 5, max: 49, bonus: 12 };
export const BORNES_LOTO = { nombresMin: 1, nombresMax: 10, maxMin: 10, maxMax: 90, bonus: 12 };

const entier = (v) => (typeof v === "number" || typeof v === "string") && /^\d{1,3}$/.test(String(v)) ? Number(v) : NaN;

/** Règles du loto ramenées dans leurs bornes : K numéros parmi M, bonus parmi 12. */
export function lireReglesLoto(brut) {
  const nombres = Math.max(BORNES_LOTO.nombresMin, Math.min(BORNES_LOTO.nombresMax, Math.round(Number(brut?.nombres)) || LOTO_DEFAUT.nombres));
  // Au moins deux fois plus de numéros que de cases à cocher, sinon le jeu n'a pas d'intérêt.
  const max = Math.max(BORNES_LOTO.maxMin, nombres * 2, Math.min(BORNES_LOTO.maxMax, Math.round(Number(brut?.max)) || LOTO_DEFAUT.max));
  return { nombres, max, bonus: BORNES_LOTO.bonus };
}

/** Grille d'un joueur : K numéros distincts dans 1…M puis un bonus dans 1…12. Remise en ordre, ou null. */
export function validerGrille(grille, regles) {
  if (!Array.isArray(grille) || grille.length !== regles.nombres + 1) return null;
  const valeurs = grille.map(entier);
  const numeros = valeurs.slice(0, -1);
  const bonus = valeurs.at(-1);
  if (!numeros.every((x) => x >= 1 && x <= regles.max)) return null;
  if (new Set(numeros).size !== numeros.length) return null;
  if (!(bonus >= 1 && bonus <= regles.bonus)) return null;
  return [...numeros.sort((a, b) => a - b), bonus];
}

/** Tirage (en cours ou fini) : { numeros: dans l'ordre de tirage, bonus: entier ou null }, ou null. */
export function lireTirage(brut, regles) {
  if (!brut || typeof brut !== "object" || !Array.isArray(brut.numeros)) return null;
  const numeros = brut.numeros.map(entier);
  if (numeros.length > regles.nombres || new Set(numeros).size !== numeros.length) return null;
  if (!numeros.every((x) => x >= 1 && x <= regles.max)) return null;
  const bonus = brut.bonus == null ? null : entier(brut.bonus);
  if (bonus !== null && !(bonus >= 1 && bonus <= regles.bonus && numeros.length === regles.nombres)) return null;
  return { numeros, bonus };
}

export const tirageFini = (tirage, regles) => Boolean(tirage) && tirage.numeros.length === regles.nombres && tirage.bonus !== null;

/** Résultat complet (liste de K + 1 entiers) d'un tirage fini ; null sinon. */
export const resultatTirage = (tirage, regles) => (tirageFini(tirage, regles) ? [...tirage.numeros, tirage.bonus] : null);

/**
 * Tire la boule suivante : un numéro pas encore sorti, puis le bonus une fois les K numéros tirés.
 * aleatoire(n) renvoie un entier uniforme dans 0…n−1. Renvoie le nouveau tirage (l'ancien n'est pas modifié).
 */
export function tirerBoule(tirage, regles, aleatoire = hasard) {
  const t = tirage ?? { numeros: [], bonus: null };
  if (tirageFini(t, regles)) return t;
  if (t.numeros.length === regles.nombres) return { numeros: [...t.numeros], bonus: 1 + aleatoire(regles.bonus) };
  const restants = Array.from({ length: regles.max }, (_, i) => i + 1).filter((x) => !t.numeros.includes(x));
  return { numeros: [...t.numeros, restants[aleatoire(restants.length)]], bonus: null };
}

/** Entier uniforme dans 0…n−1 tiré avec crypto.getRandomValues (sans biais de modulo). */
export function hasard(n) {
  const limite = Math.floor(0x100000000 / n) * n;
  const tab = new Uint32Array(1);
  do crypto.getRandomValues(tab);
  while (tab[0] >= limite);
  return tab[0] % n;
}

/** Grille Flash : K numéros et un bonus tirés au hasard, comme au Loto pour les indécis. */
export function grilleFlash(regles, aleatoire = hasard) {
  let t = null;
  for (let i = 0; i <= regles.nombres; i++) t = tirerBoule(t, regles, aleatoire);
  return { numeros: [...t.numeros].sort((a, b) => a - b), bonus: t.bonus };
}

/** Numéros d'une grille sortis au tirage (en cours ou fini), et bonus trouvé. */
export function bonsNumeros(grille, tirage) {
  const sortis = new Set(tirage?.numeros ?? []);
  const numeros = grille.slice(0, -1).filter((x) => sortis.has(x));
  return { numeros, bonus: tirage?.bonus != null && grille.at(-1) === tirage.bonus };
}

/**
 * Proximité d'une grille au tirage : pour chaque numéro joué, l'écart à la boule tirée la plus proche
 * (0 pour un bon numéro), additionné ; et l'écart entre le bonus joué et le bonus tiré (null si pas
 * encore tiré).
 */
export function proximite(grille, tirage) {
  const tires = tirage?.numeros ?? [];
  const ecarts = grille.slice(0, -1).map((x) => (tires.length ? Math.min(...tires.map((t) => Math.abs(x - t))) : 0));
  return { ecarts, numeros: ecarts.reduce((a, b) => a + b, 0), bonus: tirage?.bonus == null ? null : Math.abs(grille.at(-1) - tirage.bonus) };
}

/**
 * Classement des joueurs d'un loto : le plus de bons numéros, puis le bonus trouvé, puis le plus petit
 * écart total des numéros aux boules tirées, puis le bonus le plus proche ; sinon ex aequo.
 * grilles : { [place]: grille } ; tirage : { numeros, bonus }.
 * Renvoie [{ place, bons, bonus, ecart, ecartBonus, rang, departage }], du meilleur au moins bon ;
 * departage dit ce qui a séparé la ligne de la précédente à égalité de bons numéros : « bonus »,
 * « proches » ou « bonus-proche » (sinon null).
 */
export function classementLoto(grilles, tirage) {
  const lignes = Object.entries(grilles)
    .filter(([, g]) => Array.isArray(g) && g.length > 1)
    .map(([place, g]) => {
      const { numeros, bonus } = bonsNumeros(g, tirage);
      const p = proximite(g, tirage);
      return { place: Number(place), bons: numeros.length, bonus, ecart: p.numeros, ecartBonus: p.bonus ?? 0 };
    });
  const avant = (a, b) => b.bons - a.bons || Number(b.bonus) - Number(a.bonus) || a.ecart - b.ecart || a.ecartBonus - b.ecartBonus;
  lignes.sort((a, b) => avant(a, b) || a.place - b.place);
  lignes.forEach((l, i) => {
    const prec = lignes[i - 1];
    l.rang = prec && avant(prec, l) === 0 ? prec.rang : i + 1;
    l.departage =
      !prec || prec.bons !== l.bons || l.rang === prec.rang
        ? null
        : prec.bonus !== l.bonus
          ? "bonus"
          : prec.ecart !== l.ecart
            ? "proches"
            : "bonus-proche";
  });
  return lignes;
}
