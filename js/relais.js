// Relais publics (protocole Nostr) par lesquels les navigateurs se trouvent avant de se relier
// directement (WebRTC). Ils ne voient passer que des messages de mise en relation chiffrés avec le code
// de la partie, et les adresses IP. Liste reprise dans la CSP d'index.html (connect-src) :
// tests/csp.test.js vérifie que les deux restent identiques.
export const RELAIS = [
  "wss://relay.primal.net",
  "wss://relay.nostr.net",
  "wss://relay.snort.social",
  "wss://nostr-pub.wellorder.net",
  "wss://relay.ditto.pub",
];
