# Robustesse aux coupures

Objectif : **aucun pronostic accusé ne se perd**, même si l'organisateur (l'hôte) perd le réseau, recharge ou ferme sa page, ou si un joueur passe en mode avion.

## Les stratégies en place

### 1. L'organisateur fait autorité et enregistre avant d'accuser

- Tout l'état de la partie (candidats, phase, joueurs, pronostics, résultat) est dans le `localStorage` de l'organisateur (`prono:orga:<code>`).
- Quand un pronostic arrive (`prono`), l'organisateur l'**enregistre d'abord**, puis répond `recu` (`enregistrerProno` dans `js/app.js`). Un joueur qui voit « ✓ Pris en compte par l'organisateur à HH:MM:SS » a donc la garantie que son top est sur l'appareil de l'organisateur.
- Au rechargement, la partie est relue et l'organisateur rouvre la salle de chaque joueur connu (`liaisonOrga` dans `js/liaison.js`).

### 2. Le joueur renvoie tant que ce n'est pas accusé

- Le dernier top envoyé (`profil.envoye`) est gardé dans le `localStorage` du téléphone (`prono:joueur:<code>`), avec le dernier top accusé (`profil.recu`).
- À chaque reconnexion à l'organisateur, le téléphone renvoie `envoye` s'il diffère de `recu` (`liaisonJoueur`). Le joueur peut donc modifier son top pendant une coupure : la modification part dès le retour de la liaison.
- Renvoyer un même top ne pose aucun problème : l'organisateur remplace le pronostic de la place, l'opération est idempotente.
- Le bandeau du joueur dit où il en est : « Envoi en cours… » tant que l'accusé manque, « ✓ Pris en compte… » ensuite.

### 3. Reconnexion automatique

- Trystero 0.27 se reconnecte seul aux relais Nostr au retour du réseau (événement `online`) et quand l'écran se rallume (`visibilitychange`). Les deux côtés se retrouvent sans rechargement.
- Le jeton du téléphone lui rend la même place ; un téléphone qui connaît sa place retourne directement dans sa salle.
- L'écran de l'organisateur demande à rester allumé (Wake Lock), car une page en veille perd la liaison.

### 4. Une seule page organisateur par partie (Web Locks)

- Deux onglets organisateur auraient chacun leur copie de la partie en mémoire : le dernier qui enregistre effacerait les pronostics reçus par l'autre.
- L'onglet qui ouvre la partie prend le verrou `prono-party:orga:<code>` (`navigator.locks`) et le garde tant qu'il est ouvert. Un second onglet affiche « Partie déjà ouverte » et attend ; à la fermeture du premier, il prend le relais tout seul en **relisant** la partie enregistrée (pas sa copie en mémoire).
- Le verrou ne vaut que dans un même navigateur : deux navigateurs ou deux appareils ne partagent pas le `localStorage`, ce ne sont donc pas les mêmes parties.

### 5. Alerte si la sauvegarde échoue

- Si le navigateur refuse l'écriture (stockage plein ou interdit), l'organisateur voit en rouge « Vos votes ne sont pas sauvegardés sur cet appareil » : la partie continue en mémoire, mais un rechargement la perdrait.
- Limite : la navigation privée de Safari accepte l'écriture mais efface tout à la fermeture de l'onglet, ce que la page ne peut pas détecter.

### 6. Derniers recours

- L'organisateur peut **saisir lui-même** le pronostic d'un joueur, ou ajouter un joueur sans téléphone.
- Une modification qui arrive **après la clôture** est refusée (« Non pris en compte : le vote est clos ») : l'organisateur garde le dernier top accusé. C'est voulu.

## Consignes pour l'organisateur

- Navigation normale (pas privée), un seul onglet, téléphone ou ordinateur branché.
- Après une coupure ou une fermeture, rouvrir le site et choisir « Reprendre › Ma partie ».
- Si un joueur reste « hors ligne » plus d'une minute après le retour du réseau, recharger la page de l'organisateur.

## Protocole de test (manuel)

Le mode « hors ligne » des outils de développement de Chrome **ne coupe pas WebRTC** : il faut un vrai mode avion ou couper le Wi-Fi.

Une partie de test, vote ouvert, un joueur qui a voté (✓).

| # | Action | Attendu |
| --- | --- | --- |
| 1 | Recharger la page de l'organisateur | Le joueur reste « a voté » ; il est relié de nouveau en quelques secondes |
| 2 | Le joueur modifie son top juste après | La modification est enregistrée chez l'organisateur |
| 3 | Fermer la page de l'organisateur ; le joueur modifie son top (« Envoi en cours… ») ; rouvrir via « Reprendre » | La modification faite pendant la fermeture arrive toute seule |
| 4 | Couper le Wi-Fi de l'organisateur sans toucher à l'onglet ; le joueur modifie son top ; rallumer le Wi-Fi | Liaison rétablie sans rechargement, modification reçue |
| 5 | Joueur en mode avion, il modifie son top, puis sort du mode avion | ✓ en quelques secondes avec une nouvelle heure |
| 6 | Ouvrir la partie dans un second onglet ; fermer le premier | Le second affiche « Partie déjà ouverte », puis prend le relais avec tous les pronostics |
| 7 | Clôturer pendant qu'un joueur est coupé avec une modification en attente | Refus côté joueur ; l'organisateur garde le top précédent |

Tests 1 à 5 passés le 12/12/2026 sur le site en ligne : organisateur sur ordinateur (Wi-Fi), joueur sur téléphone en 5G. Reprise en 3 s après le mode avion du joueur et en une dizaine de secondes après le retour du Wi-Fi de l'organisateur.

## Pistes non retenues pour la version 1

- **Hôte de secours** : faire reprendre la partie par un autre appareil demanderait de recopier l'état (et les jetons) sur un second appareil.
- **Restauration par les joueurs** : chaque téléphone pourrait renvoyer son dernier top accusé à chaque reconnexion, pour reconstituer les pronostics si l'organisateur perdait son stockage. Sans intérêt tant que la partie elle-même (code, joueurs) vit sur un seul appareil.
