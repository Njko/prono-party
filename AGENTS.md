# Consignes pour les agents de code

Prono Party : pronostics entre amis pendant une soirée de concours télévisé (Eurovision, Miss France), avec ou sans ordre à deviner, ou loto avec tirage au sort. Site **100 % statique** en français : HTML, CSS et JavaScript (modules ES), sans framework, sans dépendance npm ni étape de build. Publié sur GitHub Pages depuis `main`. Spécification : `docs/specification.md`.

## Git

On travaille **directement sur `main`** : pas de branche, pas de pull request.

## Commandes

```bash
npm test    # tests node --test (Node 18+), après toute modification de js/ ou d'index.html
npm start   # serveur local : http://localhost:8000
```

## Structure

| Chemin | Rôle |
| --- | --- |
| `index.html` | Page unique (CSP en balise meta) |
| `js/app.js` | Écrans et routeur (fragment d'URL `#/…`), état dans `localStorage` (clés `prono:orga:<code>`, `prono:joueur:<code>`, `prono:etat:<code>`) |
| `js/liaison.js` | Liaison pair-à-pair : salle d'accueil, attribution des places, salle par joueur, messages `bonjour`, `place` (ou aperçu de la partie avant le prénom), `etat` (allégé sans changement des candidats), `prono`, `recu`, `sauvegarde` (en récupération), `ignore` |
| `js/modeles.js` | Modèles de candidats (Miss France, Eurovision) |
| `js/partie.js` | Code de partie, nettoyage et validation des données reçues (module pur) |
| `js/score.js` | Calcul de l'écart, des places exactes et du classement des joueurs, départage des ex aequo ; classement sans ordre (module pur) |
| `js/loto.js` | Mode loto : règles, grilles, tirage au sort, classement aux bons numéros puis au bonus (module pur) |
| `js/relais.js` | Relais Nostr de mise en relation, repris dans la CSP |
| `js/turn.js` | Relais TURN Metered (réseaux mobiles 4G/5G) : clé API publique, origine reprise dans la CSP |
| `vendor/` | Trystero (WebRTC) et qrcode-generator, copiés localement |
| `sw.js` | Service worker : réseau d'abord, cache en secours ; son changement d'octets (`VERSION`) déclenche le bandeau « Nouvelle version » (`montrerMaj` dans `js/app.js`) |
| `css/style.css` | Styles : thème sombre unique, jetons et composants décrits dans `docs/design-system.md` |
| `tests/` | Tests `node --test` ; `tests/faux-reseau.js` simule Trystero en mémoire pour tester `js/liaison.js` |

### Routes

`#/` accueil ; `#/orga` nouvelle partie, `#/orga/<code>` tableau de bord de l'organisateur (selon la phase : préparation, vote, clos, résultats), `#/orga/<code>/saisie/<place>` pronostic saisi par l'organisateur pour un joueur ; `#/rejoindre` saisie du code, `#/rejoindre/<code>` côté joueur (aperçu de la partie et prénom, puis attente et candidats) ; `#/regles` règles ; `#/recuperer` récupérer une partie perdue avec son code.

## Liaison réseau (comment ça marche)

- `js/app.js` ouvre **une seule liaison à la fois** (`assurerLiaison`) : organisateur (`liaisonOrga`) ou joueur (`liaisonJoueur`), toutes deux dans `js/liaison.js`, indépendantes du transport : elles reçoivent une fonction `rejoindre(salle)`.
- En production, `rejoindre` vient de `rejoindreTrystero(code)` : il charge `vendor/trystero.min.js` et, **en parallèle**, `serveursTurn()` (`js/turn.js`), puis ouvre les salles `<code>-accueil` et `<code>-<place>` avec `appId`, le code comme mot de passe, les relais Nostr (`relayConfig`) et les serveurs TURN (`turnConfig`, ajoutés aux STUN par défaut de Trystero ; ne pas passer `rtcConfig.iceServers`, qui remplacerait ces STUN).
- `serveursTurn()` appelle `https://prono-party.metered.live/api/v1/turn/credentials?apiKey=…`, ne garde que les entrées `turn:`/`turns:` avec identifiants (`nettoyerServeurs`), les met en cache 6 h dans `localStorage` (`prono:turn`) et **ne lève jamais** : erreur, refus ou délai de 4 s → `[]`, liaison sans relais.
- Messages : accueil `bonjour` → `place` ; salle du joueur `etat` (organisateur → joueur), `prono` → `recu`. L'organisateur fait autorité ; tout message reçu passe par `js/partie.js`.
- Piège Trystero 0.27 : `onPeerJoin`, `onPeerLeave` et `onMessage` reçoivent un objet `{ peerId, … }`, pas une chaîne (`idPair`).
- Tests : `tests/faux-reseau.js` remplace Trystero en mémoire ; `tests/turn.test.js` couvre `js/turn.js` avec un faux `fetch`. Pour un test navigateur sans réseau, remplacer `vendor/trystero.min.js` par un faux à base de `BroadcastChannel`.
- Coupures : stratégies (enregistrer avant d'accuser, renvoi tant que non accusé, un seul onglet organisateur par verrou Web Locks, alerte si `localStorage` refuse d'écrire, récupération de la partie sur un autre appareil depuis les sauvegardes des téléphones : `partie.reprise`, message `sauvegarde`, `restaurer` dans `js/app.js`) et protocole de test dans `docs/robustesse.md`. Le mode hors ligne des DevTools ne coupe pas WebRTC.
- Vérifier le relais : dans la page en ligne, `serveursTurn()` puis deux `RTCPeerConnection` avec `iceTransportPolicy: "relay"` doivent échanger un message (candidats de type `relay`).

## Règles à respecter

- **Nouvelle version** : à chaque commit qui modifie un fichier servi (HTML, CSS, JS, icônes…), incrémenter `VERSION` dans `sw.js` (`v1` → `v2`…) ; sans cela, les pages déjà ouvertes ne proposent pas la mise à jour. Un nouveau module de `js/` s'ajoute à `ASSETS` (`tests/sw.test.js` le vérifie).

- **Pas d'autre domaine contacté** que les relais de `js/relais.js`, le TURN de `js/turn.js` (et les serveurs STUN du navigateur) : ni CDN, ni police web, ni API, ni analytics. Une dépendance tierce se copie dans `vendor/`.
- **Pas de backend** : l'état reste dans `localStorage` et circule en pair-à-pair, organisateur ↔ joueurs, jamais entre joueurs.
- **CSP stricte** : pas de `<script>` en ligne, pas d'attribut `style="…"`, pas de `on…=""`. Si la liste des relais ou le TURN change, mettez à jour `js/relais.js` / `js/turn.js` **et** la CSP d'`index.html` (`tests/csp.test.js` le vérifie).
- **Accessibilité** (WCAG 2.2 AA) : le focus, les saisies et les annonces vocales survivent aux nouveaux rendus grâce à `rendre()` ; toute nouvelle action annonce son résultat (`annoncer`, `data-annonce`), tout champ signale ses erreurs avec `signalerErreur`. Détails et règles : `docs/accessibilite.md`.
- **Données reçues** : toujours nettoyées et validées (`js/partie.js`) avant usage ; texte inséré dans le HTML toujours échappé.
