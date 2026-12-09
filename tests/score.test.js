import test from "node:test";
import assert from "node:assert/strict";
import { ecart, classement } from "../js/score.js";

const resultat = ["A", "B", "C"];

test("exemple de la spécification", () => {
  assert.equal(ecart(["A", "C", "B"], resultat), 2);
  assert.equal(ecart(["B", "A", "D"], resultat), 3);
  assert.equal(ecart(["D", "A", "B"], resultat), 5);
  const lignes = classement({ 1: ["D", "A", "B"], 2: ["A", "C", "B"], 3: ["B", "A", "D"] }, resultat);
  assert.deepEqual(lignes.map((l) => [l.place, l.ecart, l.rang]), [[2, 2, 1], [3, 3, 2], [1, 5, 3]]);
});

test("pronostic parfait : écart nul", () => {
  assert.equal(ecart(["A", "B", "C"], resultat), 0);
});

test("égalité départagée par le vainqueur trouvé", () => {
  // B, A, C et A, C, B : écart 2 chacun ; le second a trouvé A.
  const lignes = classement({ 1: ["B", "A", "C"], 2: ["A", "C", "B"] }, resultat);
  assert.deepEqual(lignes.map((l) => [l.place, l.rang, l.vainqueurTrouve]), [[2, 1, true], [1, 2, false]]);
});

test("ex aequo : même rang, puis le rang suivant saute", () => {
  const lignes = classement({ 1: ["A", "C", "B"], 2: ["A", "C", "B"], 3: ["D", "E", "F"] }, resultat);
  assert.deepEqual(lignes.map((l) => l.rang), [1, 1, 3]);
});

test("les joueurs sans pronostic ne sont pas classés", () => {
  assert.equal(classement({ 1: ["A", "B", "C"], 2: [] }, resultat).length, 1);
});

import { detail } from "../js/score.js";

test("détail d'un pronostic", () => {
  assert.deepEqual(detail(["B", "A", "D"], resultat), [
    { id: "B", prevue: 1, reelle: 2, horsTop: false, ecart: 1 },
    { id: "A", prevue: 2, reelle: 1, horsTop: false, ecart: 1 },
    { id: "D", prevue: 3, reelle: 4, horsTop: true, ecart: 1 },
  ]);
});
