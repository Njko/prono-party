# Prono Party

Pronostics entre amis pendant une soirée de concours télévisé (Eurovision, Miss France). Un organisateur prépare la liste des candidats et anime la partie ; les joueurs classent leur top sur leur téléphone ; l'application désigne le pronostic le plus proche du résultat.

Site statique (GitHub Pages), liaison pair-à-pair entre l'organisateur et les joueurs.

Voir la [spécification de la version 1](docs/specification.md).

## Comment ça marche

### Une partie

1. **L'organisateur** ouvre le site, choisit un modèle (Miss France, Eurovision) ou saisit ses candidats, et la taille du top à pronostiquer. Une partie reçoit un **code** ; un QR code et un lien permettent de la rejoindre.
2. **Les joueurs** scannent le QR code (ou saisissent le code), donnent leur prénom et peuvent préparer leur top tout de suite.
3. L'organisateur **ouvre le vote** : chaque top complet part tout seul vers l'organisateur, et chaque modification aussi ; le joueur voit « Pris en compte par l'organisateur à HH:MM:SS ».
4. Au début de l'annonce des résultats, l'organisateur **ferme le vote** : plus aucune modification n'est acceptée et les pronostics deviennent visibles.
5. L'organisateur **saisit le classement réel** ; l'application calcule pour chaque joueur l'écart entre son top et le résultat, et désigne le vainqueur (écart le plus petit).

Il n'y a **aucun serveur à nous** : toute la partie vit dans le navigateur de l'organisateur (`localStorage`), qui fait autorité, et les téléphones lui parlent directement.

### La liaison entre les téléphones

![Schéma de la mise en relation](docs/mise-en-relation.svg)

Les téléphones se relient à l'organisateur en **pair-à-pair (WebRTC)**, avec la bibliothèque [Trystero](https://github.com/dmotz/trystero) copiée dans `vendor/`. Trois sortes de serveurs tiers interviennent, aucun ne voit le contenu de la partie :

| Étape | Qui | À quoi ça sert |
| --- | --- | --- |
| Se trouver | Relais publics **Nostr** (`js/relais.js`) | Les téléphones et l'organisateur s'échangent leurs coordonnées de connexion, chiffrées avec le code de la partie. |
| Se voir | Serveurs **STUN** publics | Chaque appareil découvre son adresse publique, pour tenter une liaison directe. |
| Passer malgré l'opérateur | Relais **TURN** [Metered](https://www.metered.ca/) (`js/turn.js`) | En 4G/5G, le NAT de l'opérateur bloque souvent la liaison directe : les messages transitent alors par ce relais, toujours chiffrés de bout en bout (DTLS). |

Le choix entre liaison directe et relais TURN est **automatique** : le navigateur essaie tous les chemins et garde celui qui marche. Si le relais TURN ne répond pas en 4 secondes, la partie démarre sans lui (liaison directe seulement).

Si un joueur n'arrive pas à se relier malgré tout, l'organisateur peut **saisir son pronostic lui-même**, ou ajouter un joueur sans téléphone.

### Coupures de réseau

Un pronostic accusé (« ✓ Pris en compte ») est enregistré chez l'organisateur et survit à une coupure, un rechargement ou une fermeture de sa page ; une modification faite pendant une coupure part toute seule au retour de la liaison. Si l'appareil de l'organisateur perd la partie, « Récupérer une partie » la reconstitue sur un autre appareil à partir des téléphones des joueurs. Stratégies, consignes et protocole de test : [docs/robustesse.md](docs/robustesse.md).

### Le relais TURN (Metered)

- Compte Metered de Nicolas, espace « prono-party », palier **Free Trial** : 500 Mo par mois, sans carte bancaire. Une partie n'échange que quelques kilo-octets, et seulement pour les téléphones qui ne passent pas en direct.
- Au-delà du quota, le relais s'arrête jusqu'au mois suivant, **sans frais** ; les parties retombent sur la liaison directe.
- La clé API est dans le code du site, donc publique : elle ne sert qu'à obtenir les identifiants de l'identifiant TURN « prono-party-site ». En cas d'abus, la régénérer dans le [tableau de bord Metered](https://dashboard.metered.ca/) (TURN Server, Credentials) et la remplacer dans `js/turn.js`.
- Pour s'en passer, vider `METERED` dans `js/turn.js` et retirer son adresse de la CSP d'`index.html`.

## Développer

```bash
npm start   # http://localhost:8000
npm test
```

Consignes de code : [AGENTS.md](AGENTS.md).
