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
