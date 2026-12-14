import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const racine = new URL("../", import.meta.url);
const sw = readFileSync(new URL("sw.js", racine), "utf8");
const assets = JSON.parse(sw.match(/const ASSETS = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, "]"));

test("sw.js : une version déclarée", () => {
  assert.match(sw, /const VERSION = "v\d+";/);
});

test("sw.js : chaque fichier préchargé existe (sinon l'installation échoue)", () => {
  for (const f of assets) assert.ok(f === "./" || existsSync(new URL(f, racine)), `fichier absent : ${f}`);
});

test("sw.js : tous les modules de js/ sont préchargés", () => {
  for (const f of readdirSync(new URL("js/", racine))) assert.ok(assets.includes(`js/${f}`), `sw.js : js/${f}`);
});
