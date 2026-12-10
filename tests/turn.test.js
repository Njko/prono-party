import test from "node:test";
import assert from "node:assert/strict";
import { serveursTurn, nettoyerServeurs } from "../js/turn.js";

const stockage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const REPONSE = [
  { urls: "stun:stun.relay.metered.ca:80" },
  { urls: "turn:standard.relay.metered.ca:80", username: "u", credential: "c" },
  { urls: "turns:standard.relay.metered.ca:443?transport=tcp", username: "u", credential: "c" },
];
const faux = (corps, ok = true) => {
  const appels = [];
  const fetch = async (url) => (appels.push(url), { ok, json: async () => corps });
  return { fetch, appels };
};

test("sans configuration : aucun serveur, aucun appel", async () => {
  const { fetch, appels } = faux(REPONSE);
  assert.deepEqual(await serveursTurn({ origine: null, cle: "", fetch }), []);
  assert.equal(appels.length, 0);
});

test("garde les serveurs turn(s) avec identifiants, puis sert le cache", async () => {
  const { fetch, appels } = faux(REPONSE);
  const s = stockage();
  const opts = { origine: "https://x.metered.live", cle: "k&1", fetch, stockage: s };
  const premiers = await serveursTurn(opts);
  assert.equal(premiers.length, 2);
  assert.ok(premiers.every((p) => p.urls.every((u) => /^turns?:/.test(u))));
  assert.equal(appels[0], "https://x.metered.live/api/v1/turn/credentials?apiKey=k%261");
  assert.deepEqual(await serveursTurn(opts), premiers);
  assert.equal(appels.length, 1);
});

test("erreur réseau, réponse refusée ou délai dépassé : liste vide", async () => {
  const base = { origine: "https://x.metered.live", cle: "k", stockage: stockage() };
  assert.deepEqual(await serveursTurn({ ...base, fetch: async () => { throw new Error("hors ligne"); } }), []);
  assert.deepEqual(await serveursTurn({ ...base, fetch: faux(REPONSE, false).fetch }), []);
  const lent = (url, { signal }) => new Promise((_, rejeter) => signal.addEventListener("abort", () => rejeter(new Error("abort"))));
  assert.deepEqual(await serveursTurn({ ...base, fetch: lent, delai: 20 }), []);
});

test("données douteuses écartées", () => {
  assert.deepEqual(nettoyerServeurs("x"), []);
  assert.deepEqual(nettoyerServeurs([{ urls: "javascript:1", username: "u", credential: "c" }, { urls: "turn:a", username: 1 }, null]), []);
});
