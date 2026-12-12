import test from "node:test";
import assert from "node:assert/strict";
import { ecart, classement, heureEnTete, placesExactes } from "../js/score.js";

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

const reel4 = ["A", "B", "C", "D"];

test("égalité d'écart départagée par les places exactes", () => {
  // Top 4 réel A, B, C, D. A, C, B, D : écart 2. B, C, A, D : écart 4, 1 exacte (D).
  // B, A, D, C : écart 4, aucune exacte.
  const lignes = classement({ 1: ["B", "A", "D", "C"], 2: ["B", "C", "A", "D"], 3: ["A", "C", "B", "D"] }, reel4);
  assert.deepEqual(
    lignes.map((l) => [l.place, l.ecart, l.exactes, l.rang, l.departage]),
    [[3, 2, 2, 1, null], [2, 4, 1, 2, null], [1, 4, 0, 3, "exactes"]]
  );
});

test("les places exactes passent avant la gagnante trouvée le plus tôt", () => {
  // A, C, D, B : écart 4, 1 exacte. A, D, C, B : écart 4, 2 exactes, gagnante mise en tête plus tard.
  const lignes = classement({ 1: ["A", "C", "D", "B"], 2: ["A", "D", "C", "B"] }, reel4, { 1: 1000, 2: 9000 });
  assert.deepEqual(lignes.map((l) => [l.place, l.exactes, l.rang]), [[2, 2, 1], [1, 1, 2]]);
});

test("puis la gagnante placée 1re le plus tôt", () => {
  // Même pronostic : le joueur 2 a mis A en tête plus tôt.
  const lignes = classement({ 1: ["A", "C", "B"], 2: ["A", "C", "B"] }, resultat, { 1: 5000, 2: 2000 });
  assert.deepEqual(
    lignes.map((l) => [l.place, l.rang, l.trouveA, l.departage]),
    [[2, 1, 2000, null], [1, 2, 5000, "heure"]]
  );
});

test("sans la gagnante en tête : après ceux qui l'ont, ex aequo entre eux", () => {
  // C, A, B et B, C, A : écart 4, aucune exacte, ni l'un ni l'autre n'a A en tête → ex aequo.
  const egaux = classement({ 1: ["C", "A", "B"], 2: ["B", "C", "A"] }, resultat, { 1: 1, 2: 2 });
  assert.deepEqual(egaux.map((l) => [l.rang, l.trouveA, l.departage]), [[1, null, null], [1, null, null]]);
  // A, D, B, C (écart 4, 1 exacte, A en tête) devant B, C, A, D (écart 4, 1 exacte), même mis plus tard.
  const lignes = classement({ 1: ["B", "C", "A", "D"], 2: ["A", "D", "B", "C"] }, reel4, { 1: 100, 2: 7000 });
  assert.deepEqual(lignes.map((l) => [l.place, l.rang, l.departage]), [[2, 1, null], [1, 2, "heure"]]);
});

test("gagnante en tête sans heure connue : derrière une heure connue, devant les autres", () => {
  const lignes = classement({ 1: ["A", "C", "B"], 2: ["A", "C", "B"], 3: ["A", "C", "B"] }, resultat, { 3: 4000 });
  assert.deepEqual(lignes.map((l) => [l.place, l.rang]), [[3, 1], [1, 2], [2, 2]]);
  const sansTete = classement({ 1: ["A", "C", "B"], 2: ["C", "A", "B"] }, resultat);
  // Écarts 2 et 3 : pas d'égalité ici, simple contrôle que l'absence d'heures ne casse rien.
  assert.deepEqual(sansTete.map((l) => l.place), [1, 2]);
});

test("heure de mise en tête : seule la 1re place compte", () => {
  assert.equal(heureEnTete(undefined, undefined, ["A", "B"], 100), 100);
  assert.equal(heureEnTete(["A", "B"], 100, ["A", "C"], 200), 100);
  assert.equal(heureEnTete(["A", "B"], 100, ["B", "A"], 200), 200);
  assert.equal(heureEnTete(["B", "A"], 200, ["A", "B"], 300), 300);
  assert.equal(heureEnTete(["A", "B"], undefined, ["A", "B"], 400), 400);
});

test("places exactes", () => {
  assert.equal(placesExactes(["A", "C", "B"], resultat), 1);
  assert.equal(placesExactes(["A", "B", "C"], resultat), 3);
  assert.equal(placesExactes(["D", "A", "B"], resultat), 0);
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
