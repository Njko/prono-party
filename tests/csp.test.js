import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RELAIS } from "../js/relais.js";
import { ORIGINE_TURN } from "../js/turn.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
const directive = (nom) => csp.split(";").map((d) => d.trim().split(/\s+/)).find(([n]) => n === nom)?.slice(1);

test("connect-src : ce site, exactement les relais de js/relais.js et le TURN de js/turn.js", () => {
  assert.deepEqual(directive("connect-src"), ["'self'", ...RELAIS, ...(ORIGINE_TURN ? [ORIGINE_TURN] : [])]);
});

test("scripts et styles : seulement ce site", () => {
  assert.deepEqual(directive("script-src"), ["'self'"]);
  assert.deepEqual(directive("style-src"), ["'self'"]);
});

test("pas de script ni de style écrit dans le HTML", () => {
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\sstyle="/);
  assert.doesNotMatch(html, /\son[a-z]+="/);
});
