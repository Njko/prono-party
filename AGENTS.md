# Consignes pour les agents de code

Prono Party : pronostics entre amis pendant une soirée de concours télévisé (Eurovision, Miss France). Site **100 % statique** en français : HTML, CSS et JavaScript (modules ES), sans framework, sans dépendance npm ni étape de build. Publié sur GitHub Pages depuis `main`. Spécification : `docs/specification.md`.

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
| `js/liaison.js` | Liaison pair-à-pair : salle d'accueil, attribution des places, salle par joueur, messages `bonjour`, `place`, `etat`, `prono`, `recu` |
| `js/modeles.js` | Modèles de candidats (Miss France, Eurovision) |
| `js/partie.js` | Code de partie, nettoyage et validation des données reçues (module pur) |
| `js/score.js` | Calcul de l'écart et du classement des joueurs (module pur) |
| `js/relais.js` | Relais Nostr de mise en relation, repris dans la CSP |
| `js/turn.js` | Relais TURN Metered (réseaux mobiles 4G/5G) : clé API publique, origine reprise dans la CSP |
| `vendor/` | Trystero (WebRTC) et qrcode-generator, copiés localement |
| `css/style.css` | Styles : thème sombre unique, jetons et composants décrits dans `docs/design-system.md` |
| `tests/` | Tests `node --test` ; `tests/faux-reseau.js` simule Trystero en mémoire pour tester `js/liaison.js` |

### Routes

`#/` accueil ; `#/orga` nouvelle partie, `#/orga/<code>` tableau de bord de l'organisateur (selon la phase : préparation, vote, clos, résultats), `#/orga/<code>/saisie/<place>` pronostic saisi par l'organisateur pour un joueur ; `#/rejoindre` saisie du code, `#/rejoindre/<code>` côté joueur (prénom, puis attente et candidats) ; `#/regles` règles.

## Règles à respecter

- **Pas d'autre domaine contacté** que les relais de `js/relais.js`, le TURN de `js/turn.js` (et les serveurs STUN du navigateur) : ni CDN, ni police web, ni API, ni analytics. Une dépendance tierce se copie dans `vendor/`.
- **Pas de backend** : l'état reste dans `localStorage` et circule en pair-à-pair, organisateur ↔ joueurs, jamais entre joueurs.
- **CSP stricte** : pas de `<script>` en ligne, pas d'attribut `style="…"`, pas de `on…=""`. Si la liste des relais ou le TURN change, mettez à jour `js/relais.js` / `js/turn.js` **et** la CSP d'`index.html` (`tests/csp.test.js` le vérifie).
- **Données reçues** : toujours nettoyées et validées (`js/partie.js`) avant usage ; texte inséré dans le HTML toujours échappé.
