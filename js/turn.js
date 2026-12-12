// Serveur relais TURN (Metered, palier gratuit) : quand deux téléphones sont derrière le NAT d'un
// opérateur mobile (4G/5G), la liaison WebRTC directe échoue souvent ; le TURN relaie alors les données.
// Sans TURN configuré (METERED.appli vide), rien ne change : STUN seul, comme avant.
//
// La clé API ci-dessous est publique par nature (elle est dans le JavaScript du site) : elle ne sert qu'à
// obtenir des identifiants TURN, pas à gérer le compte Metered. Le pire cas est qu'un tiers consomme le
// quota mensuel ; la liaison retombe alors sur STUN seul. Une clé se régénère dans le tableau de bord.
// L'origine ORIGINE_TURN est reprise dans la CSP d'index.html (tests/csp.test.js le vérifie).

export const METERED = { appli: "prono-party", cle: "91cc5302388a11d2151bb7ce5e06ebaa342e" };

export const ORIGINE_TURN = METERED.appli ? `https://${METERED.appli}.metered.live` : null;

const CLE_CACHE = "prono:turn";
const DUREE_CACHE_MS = 6 * 3600 * 1000;

/** Garde seulement des entrées { urls, username?, credential? } plausibles, en turn: ou turns:. */
export function nettoyerServeurs(brut) {
  if (!Array.isArray(brut)) return [];
  return brut
    .filter((s) => s && typeof s === "object")
    .map((s) => ({ urls: [s.urls].flat().filter((u) => typeof u === "string" && /^turns?:/i.test(u)), username: s.username, credential: s.credential }))
    .filter((s) => s.urls.length && typeof s.username === "string" && typeof s.credential === "string")
    .slice(0, 8);
}

/**
 * Identifiants TURN pour Trystero (option turnConfig). Ne lève jamais : en cas d'échec ou de délai
 * dépassé, renvoie [] et la liaison se fait sans relais.
 */
export async function serveursTurn({ origine = ORIGINE_TURN, cle = METERED.cle, fetch = globalThis.fetch, stockage = globalThis.localStorage, delai = 4000, maintenant = Date.now } = {}) {
  if (!origine || !cle || !fetch) return [];
  try {
    const cache = JSON.parse(stockage?.getItem(CLE_CACHE) ?? "null");
    if (cache && cache.expire > maintenant() && cache.origine === origine) {
      const serveurs = nettoyerServeurs(cache.serveurs);
      if (serveurs.length) return serveurs;
    }
  } catch {}
  try {
    const arret = new AbortController();
    const minuteur = setTimeout(() => arret.abort(), delai);
    const reponse = await fetch(`${origine}/api/v1/turn/credentials?apiKey=${encodeURIComponent(cle)}`, { signal: arret.signal }).finally(() => clearTimeout(minuteur));
    if (!reponse.ok) return [];
    const serveurs = nettoyerServeurs(await reponse.json());
    try {
      stockage?.setItem(CLE_CACHE, JSON.stringify({ origine, serveurs, expire: maintenant() + DUREE_CACHE_MS }));
    } catch {}
    return serveurs;
  } catch {
    return [];
  }
}
