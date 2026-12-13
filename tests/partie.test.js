import test from "node:test";
import assert from "node:assert/strict";
import { nouveauCode, lireCode, nettoyerPrenom, validerPronostic, ALPHABET, LONGUEUR_CODE } from "../js/partie.js";

test("un nouveau code a la bonne longueur et l'alphabet sans ambiguïté", () => {
  for (let i = 0; i < 50; i++) {
    const code = nouveauCode();
    assert.equal(code.length, LONGUEUR_CODE);
    assert.ok([...code].every((c) => ALPHABET.includes(c)));
  }
});

test("lecture d'un code tapé", () => {
  assert.equal(lireCode(" abc-def "), "ABCDEF");
  assert.equal(lireCode("ABC"), null);
  assert.equal(lireCode("ABCDE0"), null);
});

test("prénom nettoyé", () => {
  assert.equal(nettoyerPrenom("  <Léa>  "), "Léa");
  assert.equal(nettoyerPrenom("x".repeat(30)).length, 20);
  assert.equal(nettoyerPrenom(null), "");
});

test("validation d'un pronostic", () => {
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(validerPronostic(["a", "c"], ids, 2), ["a", "c"]);
  assert.equal(validerPronostic(["a", "a"], ids, 2), null);
  assert.equal(validerPronostic(["a", "z"], ids, 2), null);
  assert.equal(validerPronostic(["a"], ids, 2), null);
  assert.equal(validerPronostic("a,b", ids, 2), null);
});

import { lireCandidats, bornerN, lireEtat, nouveauJeton, jetonValide } from "../js/partie.js";
import { MODELES } from "../js/modeles.js";

test("liste de candidats : une ligne par candidat, sans doublons ni lignes vides", () => {
  const liste = lireCandidats("France\n\n  Suède \nfrance\n<b>Italie</b>");
  assert.deepEqual(liste.map((c) => c.nom), ["France", "Suède", "b Italie /b"]);
  assert.deepEqual(liste.map((c) => c.id), ["c1", "c2", "c3"]);
});

test("taille du top bornée", () => {
  assert.equal(bornerN(5, 3), 3);
  assert.equal(bornerN(15, 40), 10);
  assert.equal(bornerN("x", 40), 1);
});

test("les modèles sont des listes recevables", () => {
  for (const modele of Object.values(MODELES)) {
    const liste = lireCandidats(modele.candidats.join("\n"));
    assert.equal(liste.length, modele.candidats.length);
    assert.deepEqual(liste.map((c) => c.nom), modele.candidats, "aucun nom raccourci ni modifié");
    assert.equal(bornerN(modele.n, liste.length), modele.n);
  }
});

test("jeton d'un téléphone", () => {
  assert.ok(jetonValide(nouveauJeton()));
  assert.ok(!jetonValide("abc"));
});

test("état reçu de l'organisateur : vérifié et nettoyé", () => {
  const etat = lireEtat({
    phase: "preparation",
    nom: "Soirée <Eurovision>",
    candidats: [{ id: "c1", nom: "France" }, { id: "c2", nom: "Suède" }, { id: "x", nom: "Pirate" }],
    n: 9,
    joueurs: { 1: { prenom: "Léa" }, 99: { prenom: "Trop" }, 2: { prenom: "" } },
  });
  assert.equal(etat.nom, "Soirée Eurovision");
  assert.deepEqual(etat.candidats.map((c) => c.id), ["c1", "c2"]);
  assert.equal(etat.n, 2);
  assert.deepEqual(etat.joueurs, { 1: { prenom: "Léa", aVote: false } });
  assert.equal(lireEtat({ phase: "inconnue", candidats: [] }), null);
});

test("état reçu : pronostics, pronostic personnel et résultat vérifiés", () => {
  const base = {
    candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }, { id: "c3", nom: "C" }],
    n: 2,
    joueurs: { 1: { prenom: "Léa" }, 2: { prenom: "Tom" } },
    pronostics: { 1: ["c1", "c2"], 2: ["c1", "c1"], 7: ["c1", "c2"] },
    monProno: ["c2", "c3"],
    resultat: ["c3", "c1"],
  };
  const clos = lireEtat({ ...base, phase: "clos" });
  assert.deepEqual(clos.pronostics, { 1: ["c1", "c2"] });
  assert.deepEqual(clos.monProno, ["c2", "c3"]);
  assert.equal(clos.resultat, null);
  assert.deepEqual(lireEtat({ ...base, phase: "resultats" }).resultat, ["c3", "c1"]);
});

test("état reçu : heures de mise en tête gardées pour les pronostics valides seulement", () => {
  const etat = lireEtat({
    phase: "resultats",
    candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }],
    n: 2,
    joueurs: { 1: { prenom: "Léa" }, 2: { prenom: "Tom" }, 3: { prenom: "Sam" } },
    pronostics: { 1: ["c1", "c2"], 2: ["c2", "c1"], 3: ["c1", "c2"] },
    enTete: { 1: 1765560000000, 2: "midi", 3: -5, 4: 12 },
    resultat: ["c1", "c2"],
  });
  assert.deepEqual(etat.enTete, { 1: 1765560000000 });
  assert.deepEqual(lireEtat({ phase: "clos", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }] }).enTete, {});
});

test("brouillon d'un joueur reporté sur une liste de candidats modifiée", async () => {
  const { reporterBrouillon } = await import("../js/partie.js");
  const candidats = [
    { id: "c1", nom: "Nouvelle" },
    { id: "c2", nom: "Suède" },
    { id: "c3", nom: "France" },
  ];
  assert.deepEqual(reporterBrouillon(["france", "Suède", "Disparue"], candidats, 3), ["c3", "c2"]);
  assert.deepEqual(reporterBrouillon(["France", "Suède", "Nouvelle"], candidats, 2), ["c3", "c2"]);
  assert.deepEqual(reporterBrouillon(null, candidats, 2), []);
});

test("lecture de l'aperçu d'une partie", async () => {
  const { lireApercu } = await import("../js/partie.js");
  assert.deepEqual(lireApercu({ phase: "preparation", nom: "Miss <b>", ordre: true, candidats: 31, n: 5, joueurs: 3 }), {
    phase: "preparation", mode: "classement", nom: "Miss b", joueurs: 3, ordre: true, candidats: 31, n: 5, loto: null,
  });
  assert.equal(lireApercu({ phase: "vote", candidats: 1, n: 1 }), null);
  assert.equal(lireApercu({ phase: "nimporte" }), null);
  assert.equal(lireApercu({ phase: "vote", candidats: 4, n: 9, ordre: false, joueurs: -2 }).n, 4);
  assert.equal(lireApercu({ phase: "vote", mode: "loto", joueurs: 999 }).joueurs, 40);
});
