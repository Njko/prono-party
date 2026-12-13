import test from "node:test";
import assert from "node:assert/strict";
import { lireReglesLoto, validerGrille, lireTirage, tirerBoule, tirageFini, resultatTirage, classementLoto, bonsNumeros, proximite, grilleFlash } from "../js/loto.js";
import { lireEtat, validerProno } from "../js/partie.js";
import { classementSansOrdre } from "../js/score.js";

const regles = lireReglesLoto({ nombres: 5, max: 49 });

test("règles : bornes et valeurs par défaut", () => {
  assert.deepEqual(lireReglesLoto(null), { nombres: 5, max: 49, bonus: 12 });
  assert.deepEqual(lireReglesLoto({ nombres: 50, max: 500 }), { nombres: 10, max: 90, bonus: 12 });
  // Au moins deux fois plus de numéros que de cases à cocher.
  assert.deepEqual(lireReglesLoto({ nombres: 8, max: 10 }), { nombres: 8, max: 16, bonus: 12 });
});

test("grille : remise en ordre, refus des grilles invalides", () => {
  assert.deepEqual(validerGrille([40, 3, 17, 8, 22, 7], regles), [3, 8, 17, 22, 40, 7]);
  assert.equal(validerGrille([3, 3, 17, 8, 22, 7], regles), null, "doublon");
  assert.equal(validerGrille([50, 3, 17, 8, 22, 7], regles), null, "hors grille");
  assert.equal(validerGrille([1, 3, 17, 8, 22, 13], regles), null, "bonus hors 1…12");
  assert.equal(validerGrille([1, 3, 17, 8, 7], regles), null, "trop court");
  assert.equal(validerGrille([1.5, 3, 17, 8, 22, 7], regles), null, "non entier");
  assert.equal(validerGrille("1,2,3", regles), null);
});

test("tirage : K numéros distincts puis le bonus", () => {
  let suite = [0, 0, 0, 0, 0, 11];
  let t = null;
  for (let i = 0; i < 6; i++) t = tirerBoule(t, regles, () => suite.shift());
  assert.deepEqual(t, { numeros: [1, 2, 3, 4, 5], bonus: 12 });
  assert.ok(tirageFini(t, regles));
  assert.deepEqual(resultatTirage(t, regles), [1, 2, 3, 4, 5, 12]);
  assert.deepEqual(tirerBoule(t, regles, () => 0), t, "plus rien à tirer");
  // Au hasard réel : jamais deux fois le même numéro.
  for (let essai = 0; essai < 50; essai++) {
    let r = null;
    for (let i = 0; i < 6; i++) r = tirerBoule(r, regles);
    assert.equal(new Set(r.numeros).size, 5);
    assert.ok(r.bonus >= 1 && r.bonus <= 12);
  }
});

test("tirage reçu : validé", () => {
  assert.deepEqual(lireTirage({ numeros: [4, 9], bonus: null }, regles), { numeros: [4, 9], bonus: null });
  assert.equal(lireTirage({ numeros: [4, 9], bonus: 3 }, regles), null, "bonus avant la fin");
  assert.equal(lireTirage({ numeros: [4, 4] }, regles), null);
});

test("classement : bons numéros, puis bonus, sinon ex aequo", () => {
  const tirage = { numeros: [1, 2, 3, 4, 5], bonus: 7 };
  const lignes = classementLoto(
    {
      1: [1, 2, 10, 11, 12, 7], // 2 + bonus
      2: [1, 2, 3, 11, 12, 8], // 3
      3: [1, 2, 10, 11, 12, 8], // 2
      4: [1, 2, 20, 21, 22, 9], // 2
    },
    tirage
  );
  assert.deepEqual(lignes.map((l) => [l.place, l.bons, l.bonus, l.rang, l.departage]), [
    [2, 3, false, 1, null],
    [1, 2, true, 2, null],
    [3, 2, false, 3, "bonus"],
    [4, 2, false, 4, "proches"],
  ]);
  assert.deepEqual(bonsNumeros([1, 9, 10, 11, 12, 7], { numeros: [1], bonus: null }), { numeros: [1], bonus: false });
});

test("état d'un loto reçu par un téléphone", () => {
  const brut = {
    phase: "clos",
    mode: "loto",
    loto: { nombres: 5, max: 49 },
    joueurs: { 1: { prenom: "Léa" } },
    pronostics: { 1: [5, 4, 3, 2, 1, 6] },
    monProno: [5, 4, 3, 2, 1, 6],
    tirage: { numeros: [3, 30], bonus: null },
  };
  const etat = lireEtat(brut);
  assert.equal(etat.mode, "loto");
  assert.deepEqual(etat.pronostics[1], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(etat.tirage, { numeros: [3, 30], bonus: null });
  assert.equal(etat.resultat, null);
  const fini = lireEtat({ ...brut, phase: "resultats", tirage: { numeros: [3, 30, 1, 2, 9], bonus: 6 } });
  assert.deepEqual(fini.resultat, [3, 30, 1, 2, 9, 6]);
  assert.deepEqual(validerProno([1, 2, 3, 4, 5, 6], etat), [1, 2, 3, 4, 5, 6]);
});

test("partie sans ordre : un point par candidat du vrai top, la gagnante départage", () => {
  const etat = lireEtat({ phase: "vote", ordre: false, n: 2, candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }, { id: "c3", nom: "C" }] });
  assert.equal(etat.ordre, false);
  assert.equal(lireEtat({ ...etat, ordre: undefined }).ordre, true, "parties d'avant l'option : ordre deviné");
  const lignes = classementSansOrdre({ 1: ["C", "B"], 2: ["B", "A"], 3: ["A", "C"], 4: ["C", "D"] }, ["A", "B"]);
  assert.deepEqual(lignes.map((l) => [l.place, l.trouves, l.rang, l.departage]), [
    [2, 2, 1, null],
    [3, 1, 2, null],
    [1, 1, 3, "gagnante"],
    [4, 0, 4, null],
  ]);
});

test("peu de joueurs : numéros les plus proches, puis bonus le plus proche", () => {
  const tirage = { numeros: [10, 20, 30, 40, 49], bonus: 6 };
  assert.deepEqual(proximite([9, 21, 33, 1, 45, 5], tirage), { ecarts: [1, 1, 3, 9, 4], numeros: 18, bonus: 1 });
  const lignes = classementLoto(
    {
      1: [1, 2, 3, 4, 5, 6], // écart 9+8+7+6+5 = 35, bonus trouvé
      2: [11, 19, 31, 39, 48, 12], // écart 5, bonus à 6
      3: [12, 18, 32, 38, 47, 7], // écart 10, bonus à 1
      4: [12, 18, 32, 38, 47, 4], // écart 10, bonus à 2
      5: [12, 18, 32, 38, 47, 8], // idem 4 : ex aequo
    },
    tirage
  );
  assert.deepEqual(lignes.map((l) => [l.place, l.ecart, l.rang, l.departage]), [
    [1, 35, 1, null],
    [2, 5, 2, "bonus"],
    [3, 10, 3, "proches"],
    [4, 10, 4, "bonus-proche"],
    [5, 10, 4, null],
  ]);
});

test("grille Flash : une grille complète et valide", () => {
  for (let i = 0; i < 50; i++) {
    const g = grilleFlash(regles);
    assert.deepEqual(validerGrille([...g.numeros, g.bonus], regles), [...g.numeros, g.bonus]);
  }
});
