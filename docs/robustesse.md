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

### 6. Récupérer la partie sur un autre appareil

Si l'appareil de l'organisateur est perdu, cassé ou a tout effacé, les téléphones des joueurs servent de sauvegarde.

- **Côté joueur** : chaque téléphone garde la copie de l'état reçue de l'organisateur (`prono:etat:<code>` : nom, candidats, taille du top, phase, prénoms des joueurs, son pronostic, et tous les pronostics après la clôture) et son dernier pronostic accusé, avec l'heure de l'accusé. Il l'envoie (message `sauvegarde`) à un organisateur dont l'état porte `reprise`, une fois à chaque arrivée de celui-ci dans sa salle ; un organisateur habituel ne la reçoit pas (volume relayé).
- **Secours par l'accueil** : un téléphone qui a une place mais ne trouve personne dans sa salle depuis 8 secondes rejoint aussi la salle d'accueil et s'y signale avec son jeton, son prénom et sa place. Il quitte l'accueil dès que l'organisateur lui répond ou réapparaît dans sa salle. Avec l'organisateur habituel, cela ne change rien : il retrouve le joueur par son jeton.
- **Côté organisateur** : « Récupérer une partie » (`#/recuperer`, lien sous le formulaire « Préparer la partie ») crée sur le nouvel appareil une partie vide avec le même code, marquée `reprise`. Un écran d'attente s'affiche jusqu'au premier téléphone. En reprise, un téléphone inconnu qui annonce une place libre la reprend (avec son jeton).
- **Reconstitution** (`restaurer` dans `js/app.js`) : la première sauvegarde valable donne le nom, les candidats, la taille du top et la phase ; les suivantes ajoutent les joueurs manquants et les pronostics manquants, et font avancer la phase si une copie est plus récente. Un pronostic déjà connu n'est jamais remplacé par une sauvegarde. Ensuite, la partie continue normalement : les modifications pendant le vote sont acceptées comme d'habitude.
- **Limites** : les pronostics des joueurs sans téléphone ne sont connus des autres téléphones qu'après la clôture (avant, l'organisateur doit les ressaisir). Pour le départage, l'heure « en tête depuis » d'un pronostic récupéré pendant le vote est celle de l'accusé sur le téléphone du joueur (l'heure exacte de l'ancien organisateur est perdue). Les données viennent des téléphones des joueurs : c'est un outil entre amis, pas une preuve.
- À n'utiliser que si l'ancien appareil ne peut plus servir : deux organisateurs actifs se disputeraient les joueurs.
- **Un seul organisateur suivi** (ajouté après la soirée Miss France 2027, où une seconde page d'organisateur oubliée envoyait un autre classement et faisait alterner les écrans) : chaque page d'organisateur a un identifiant (`partie.hote`), joint à chaque état envoyé. Le téléphone retient le premier qu'il reçoit (`profil.hote`) et ignore l'état d'une autre page tant que son organisateur est dans la salle, puis encore 90 secondes après l'avoir vu partir (`DELAI_BASCULE_MS`, `js/liaison.js`). Une page « Récupérer » a un nouvel identifiant : elle n'est suivie qu'une fois l'ancien organisateur disparu. Les accusés de réception d'une autre page sont aussi ignorés.
- **Une seule page organise** : les pages d'organisateur d'une même partie se signalent dans une salle `hotes`. La plus ancienne (`partie.hoteDepuis`, conservé d'un rechargement à l'autre) garde la main ; l'autre **se met en pause** : elle quitte les salles des joueurs, n'envoie plus rien, ne reçoit plus de pronostics et affiche « Page en pause », avec un bouton « Prendre la main ici » (priorité maximale, l'autre page se met alors en pause). La page qui a la main affiche une alerte tant qu'une autre est ouverte. Une page « Récupérer » s'efface donc devant l'organisateur d'origine s'il est encore là.
- **Reprise sans éviction** : pendant une récupération, un téléphone inconnu qui arrive sans place prend la plus haute place libre (40, 39…), pour ne pas occuper la place d'un ancien joueur pas encore revenu (cas de Laetitia, soirée Miss France 2027).

### 7. Derniers recours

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
| 8 | Ouvrir « Récupérer une partie » sur un autre appareil avec le code, l'ancien organisateur étant fermé | Écran « Récupération de la partie », puis en moins d'une minute : candidats, phase, joueurs et pronostics accusés reconstitués ; les modifications suivantes sont acceptées |

Test 8 vérifié le 12/12/2026 en navigateur avec un faux réseau (BroadcastChannel) : partie, top accusé et modification suivante retrouvés. Tests 1 à 5 passés le 12/12/2026 sur le site en ligne : organisateur sur ordinateur (Wi-Fi), joueur sur téléphone en 5G. Reprise en 3 s après le mode avion du joueur et en une dizaine de secondes après le retour du Wi-Fi de l'organisateur.

## Pistes non retenues pour la version 1

- **Hôte de secours actif** : un second appareil qui suivrait la partie en direct pour prendre le relais sans interruption. La récupération par les téléphones des joueurs (stratégie 6) couvre le besoin sans second organisateur.
