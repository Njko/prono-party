// Service worker : détecte les nouvelles versions du site et garde ses fichiers en cache (secours sans réseau).
// Incrémenter VERSION à chaque mise en ligne qui modifie un fichier du site : c'est ce changement
// d'octets dans sw.js qui fait apparaître le bandeau « Nouvelle version » sur les pages ouvertes.
const VERSION = "v1";
// Fichiers préchargés : tous doivent exister (tests/sw.test.js), sinon l'installation échoue.
const ASSETS = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/liaison.js",
  "js/loto.js",
  "js/modeles.js",
  "js/partie.js",
  "js/relais.js",
  "js/score.js",
  "js/turn.js",
  "vendor/trystero.min.js",
  "vendor/qrcode.min.js",
  "manifest.webmanifest",
  "icons/logo.svg",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Réseau d'abord (toujours la dernière version publiée), cache en secours.
self.addEventListener("fetch", (event) => {
  // Seules les requêtes GET vers ce site sont gérées : relais Nostr, TURN et liens externes passent tels quels.
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    // « no-cache » revalide auprès du serveur : pas d'ancien fichier servi par le cache HTTP (~10 min sur GitHub Pages).
    fetch(event.request, { cache: "no-cache" })
      .then((response) => {
        // Seules les réponses complètes vont en cache (GitHub Pages a déjà servi des fichiers vides).
        if (response.status === 200 && response.headers.get("content-length") !== "0") {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
