# Prono Party : spécification de la version 1

Statut : **validée** le 9 décembre 2026.

## But

Prono Party permet à un groupe d'amis de faire des pronostics pendant une soirée de concours télévisé, en priorité **l'Eurovision** et **Miss France**. Un **organisateur** prépare la partie et l'anime ; les **joueurs** pronostiquent sur leur téléphone. À la fin, l'application désigne le joueur dont le pronostic est le plus proche du résultat réel.

Pas d'argent, pas de compte, pas de serveur de jeu : un site statique publié sur GitHub Pages, et une liaison directe (pair-à-pair) entre le navigateur de l'organisateur et les téléphones des joueurs.

## Ce qui est hors de la version 1

- Plusieurs langues (la V1 est en français seulement).
- Les parties sur plusieurs jours : la partie vit le temps d'une soirée, page de l'organisateur ouverte.
- D'autres formes de pronostic (score d'un match, questions libres, cotes, jetons).
- L'image Docker et Kubernetes d'agent_under_cover.

## Déroulé d'une partie

La partie passe par quatre phases, toujours dans cet ordre. Seul l'organisateur fait avancer la phase.

| Phase | Organisateur | Joueurs |
| --- | --- | --- |
| **1. Préparation** | Crée la partie : nom, liste des candidats, taille N du pronostic. Affiche le code et le QR code. | Rejoignent avec le code ou le QR code, saisissent leur prénom, consultent la liste des candidats et peuvent déjà préparer leur top N (gardé sur le téléphone, par noms de candidats : il suit les modifications de la liste). |
| **2. Vote ouvert** | Ouvre le vote. Voit qui a voté (pas le contenu des pronostics). | Classent leur top N ; peuvent le modifier tant que le vote est ouvert. Pas de bouton d'envoi : un top complet préparé avant l'ouverture part tout seul à l'ouverture (ou dès que le téléphone se relie), puis chaque modification d'un top complet est envoyée automatiquement. Un top incomplet n'est pas envoyé : l'organisateur garde le dernier complet. |
| **3. Vote clos** | Ferme le vote au début de l'annonce des résultats (second appui pour confirmer). Les pronostics reçus sont figés. | Voient leur pronostic figé et ceux des autres joueurs. |
| **4. Résultats** | Saisit le classement réel (top N), puis publie. | Voient le classement des joueurs, le vainqueur et le détail de leurs points. |

Avant de publier, l'organisateur peut corriger le classement réel ; après publication, il peut encore le corriger et republier (une erreur de saisie arrive vite en direct).

### Liste des candidats

- L'organisateur saisit les candidats un par un, ou part d'un **modèle** qu'il complète et corrige :
  - **Miss France** : les miss régionales (« Miss Alsace », « Miss Aquitaine »…), N = 5 par défaut (Miss France et ses quatre dauphines) ;
  - **Eurovision** : les pays habituellement participants, N = 10 par défaut.
- Les modèles ne prétendent pas connaître les participants d'une édition donnée : l'organisateur retire les absents et ajoute les nouveaux.
- La liste est figée à l'ouverture du vote.
- Bornes : 2 à 60 candidats, N entre 1 et le nombre de candidats (au plus 10).

### Pronostic d'un joueur

Le joueur choisit N candidats distincts et les met dans l'ordre (1er, 2e…). Sur téléphone : il touche un candidat de la liste pour l'ajouter à la première place libre, et peut monter, descendre ou retirer un candidat déjà placé. Un pronostic incomplet n'est pas envoyé.

## Calcul du vainqueur

Pour chaque joueur, on calcule un **écart total** ; **le plus petit écart gagne**.

1. Chaque candidat a une **place réelle** : sa place s'il est dans le top N réel, sinon **N + 1**.
2. Pour chacun des N candidats pronostiqués, écart = | place pronostiquée − place réelle |.
3. Écart total = somme des N écarts. Un pronostic parfait vaut 0.
4. **Égalité d'écart**, départagée dans cet ordre :
   1. **le plus de places exactes** (candidats pronostiqués à leur vraie place) ;
   2. **la gagnante placée 1re le plus tôt** : parmi les joueurs dont le pronostic final met la vraie gagnante en 1re place, passe devant celui qui l'a en tête depuis le plus longtemps, c'est-à-dire dont la dernière mise en tête est la plus éloignée de la clôture. L'heure retenue est celle de **réception chez l'organisateur** (pas l'heure du téléphone, qu'on peut modifier) ; pour un joueur sans téléphone, c'est l'heure de saisie par l'organisateur. L'organisateur garde, par joueur, l'heure depuis laquelle son 1er candidat est en tête : elle change seulement quand le 1er candidat change, pas pour les autres modifications. Un joueur qui n'a pas mis la gagnante 1re passe après ceux qui l'ont fait ;
   3. sinon, les joueurs sont **ex aequo** (même rang, le rang suivant saute : 1, 1, 3).

   Le nombre de modifications n'est pas un critère : chaque modification part toute seule, et le compter pénaliserait un simple glisser.
   Sous le classement, chaque égalité d'écart départagée est expliquée (places exactes, ou heures de mise en tête).

Exemple, N = 3, résultat réel : A, B, C.

| Joueur | Pronostic | Écarts | Total |
| --- | --- | --- | --- |
| Léa | A, C, B | 0 + 1 + 1 | **2** |
| Tom | B, A, D | 1 + 1 + 1 (D hors top : place 4) | **3** |
| Sam | D, A, B | 3 + 1 + 1 | **5** |

Léa gagne. Un joueur qui n'a pas voté à la clôture n'est pas classé.

Le calcul vit dans un module pur (`js/score.js`), couvert par des tests `node --test`.

## Partie sans ordre (ajout du 13 décembre 2026)

À la préparation, l'organisateur peut décocher **« Deviner l'ordre »** (coché par défaut, et pour les parties créées avant l'option). Chaque joueur choisit alors N candidats sans les classer.

- Un point par candidat choisi qui finit dans le top N réel. **Le plus de points gagne.**
- À égalité de points, passe devant celui qui avait choisi la gagnante ; sinon ex aequo.
- L'organisateur saisit toujours le vrai top N dans l'ordre, la gagnante en premier.
- Calcul : `classementSansOrdre` dans `js/score.js`. L'option circule dans l'état (`ordre: false`).

## Mode loto (ajout du 13 décembre 2026)

À la préparation, l'organisateur choisit le type de partie **Loto** au lieu de **Classement**, comme le Loto de la Française des jeux :

- Règles : K numéros à cocher (5 par défaut, de 1 à 10) parmi 1 à M (49 par défaut, de 10 à 90, au moins 2K), plus **un numéro bonus parmi 12**.
- Préparation et vote : chaque joueur coche sa grille, ou touche « Grille Flash » (numéros et bonus au hasard, demande de Nicolas) ; « Réinitialiser la grille » la vide (préparable avant l'ouverture, envoyée toute seule dès qu'elle est complète, comme un top). L'organisateur peut saisir la grille d'un joueur sans téléphone.
- Vote clos : l'organisateur **tire au sort** les boules une à une (`crypto.getRandomValues`, sans biais), puis le numéro bonus. Chaque boule apparaît aussitôt sur les téléphones, avec les bons numéros de chaque grille mis en avant. Après le numéro bonus, les résultats sont publiés tout seuls (pas de correction : le tirage fait foi).
- Classement : **le plus de bons numéros**, puis le numéro bonus trouvé, puis (choix de Nicolas le 13 décembre, pour les parties à peu de joueurs) **les numéros les plus proches** : somme, sur les numéros joués, de l'écart à la boule tirée la plus proche (0 pour un bon numéro), le plus petit total passe devant ; puis le bonus le plus proche du bonus tiré ; sinon ex aequo. Le tableau affiche cet écart et chaque égalité départagée est expliquée.
- Données : `mode: "loto"`, `loto: { nombres, max, bonus }`, `tirage: { numeros, bonus }` dans la partie et l'état ; une grille est une liste de K + 1 entiers (numéros croissants, puis bonus). Module pur `js/loto.js` (tests `tests/loto.test.js`). La récupération d'une partie reprend aussi le mode, les règles et les boules déjà tirées.

## Liaison pair-à-pair

Reprise du labo d'agent_under_cover (commit `44883df`, `js/labo.js`) :

- **WebRTC** via la bibliothèque [Trystero](https://github.com/dmotz/trystero) (licence MIT), copiée dans `vendor/`, sans CDN.
- **Mise en relation** par des relais publics du protocole Nostr, listés dans `js/relais.js` et repris dans la CSP (`connect-src`). Les messages de mise en relation sont chiffrés avec le code de la partie ; les relais voient les adresses IP. Ensuite l'échange est direct et chiffré (DTLS). Le navigateur interroge des serveurs STUN publics pour découvrir son adresse. Si la liaison directe échoue (NAT des opérateurs 4G/5G), elle passe par un relais TURN Metered (`js/turn.js`, ajouté le 2026-12-12).
- **Topologie en étoile** : les téléphones se relient à l'organisateur, jamais entre eux.

### Places et salles

Dans agent_under_cover, le nombre de places était connu d'avance. Ici, les joueurs arrivent librement ; on procède donc en deux temps :

1. **Accueil** : le téléphone rejoint la salle `<code>-accueil`, où l'organisateur l'attend, et demande une place en envoyant son prénom.
2. L'organisateur lui attribue la **première place libre** (1, 2, 3…) et la lui renvoie. Le téléphone quitte l'accueil et rejoint la salle `<code>-<place>`, que l'organisateur a ouverte.

Le téléphone mémorise sa place (`localStorage`) : après une veille ou un rechargement, il retourne directement dans sa salle. L'organisateur ouvre d'avance un petit nombre de salles libres et en ajoute au fil des arrivées (au plus 40 joueurs).

Le code de la partie (6 caractères aléatoires) sert de mot de passe des salles : le lien et le QR code le contiennent après le `#`, il ne transite donc jamais vers GitHub Pages.

### Messages

L'organisateur fait autorité : c'est lui qui accepte ou refuse un pronostic selon la phase.

| Sens | Message | Contenu |
| --- | --- | --- |
| Téléphone → organisateur | `bonjour` | jeton, prénom et, s'il en a une, sa place (accueil) |
| Organisateur → téléphone | `place` | numéro de place attribué (accueil) ; ou `{ apercu }` à chaque pair qui arrive dans l'accueil (et à tout l'accueil quand il change) : nom, type de jeu et ses règles (top N parmi X, avec ou sans ordre, ou loto K/M), phase et nombre de joueurs inscrits, affichés avant le prénom. Sans numéro de place, il est ignoré par les téléphones d'avant cet ajout |
| Organisateur → téléphones | `etat` | phase, nom de la partie, candidats, N, prénoms et « a voté » de chaque joueur ; après la clôture, tous les pronostics et les heures de mise en tête (départage) ; après publication, le résultat réel et le classement |
| Téléphone → organisateur | `prono` | liste ordonnée de N identifiants de candidats |
| Organisateur → téléphone | `recu` | accusé de réception du pronostic (ou refus : vote non ouvert, vote clos, pronostic invalide) |
| Téléphone → organisateur | `sauvegarde` | seulement quand l'état reçu porte `reprise` (organisateur qui récupère la partie) : sa copie de l'état et son dernier pronostic accusé, pour reconstituer la partie sur un autre appareil |
| Téléphone → organisateur | `ignore` | l'état reçu vient d'une autre page d'organisateur que celle qu'il suit (ou il est allégé sans base connue) : l'organisateur renverra l'état complet la prochaine fois |

Tant que le vote est ouvert, l'organisateur **ne diffuse pas** le contenu des pronostics, pour qu'aucun joueur ne copie les autres. L'état complet est renvoyé à chaque téléphone qui (re)joint sa salle.

**Volume** (les liaisons entre téléphones en 4G/5G passent par le relais TURN, dont le quota est compté en octets) : l'organisateur ne renvoie pas un `etat` identique au dernier envoyé dans une salle (le changement de top d'un joueur ne change rien pour les autres, sauf son premier vote) ; il n'y joint les champs fixes (`nom`, `mode`, `ordre`, `loto`, `candidats`, `n`) que s'ils ont changé, sinon l'état part avec `jeu: "idem"` et le téléphone reprend ceux du dernier état complet de cet organisateur. Sur une soirée simulée (15 joueurs, 31 candidates, 25 changements de top chacun, 11 reconnexions chacun), le volume passe de 14,5 Mo à 1 Mo.

Toutes les données reçues sont vérifiées et nettoyées (prénom tronqué à 20 caractères, identifiants de candidats existants et distincts, longueur N).

### Persistance

- **Organisateur** : tout l'état de la partie (candidats, phase, joueurs, pronostics avec leur heure de mise en tête, résultat) est enregistré dans `localStorage`. Si la page est rechargée ou le téléphone redémarre, la partie reprend où elle en était et les joueurs se reconnectent.
- **Joueur** : place, prénom et dernier pronostic dans `localStorage` ; le pronostic est renvoyé à la reconnexion s'il n'a pas été accusé.
- **Un seul onglet organisateur** par partie (verrou Web Locks) ; une alerte prévient l'organisateur si la sauvegarde échoue. Si l'appareil de l'organisateur perd la partie, **« Récupérer une partie »** (`#/recuperer`) la reconstitue sur un autre appareil à partir des téléphones des joueurs. Détails et protocole de test : [robustesse.md](robustesse.md).

### Si la liaison échoue

Un réseau d'entreprise, l'isolation des appareils sur certains Wi-Fi ou un opérateur mobile peuvent bloquer WebRTC (le relais TURN en rattrape la plupart). Pour ne pas perdre un joueur :

- une pastille indique l'état de la liaison, chez l'organisateur (joueurs reliés) comme chez le joueur ;
- au bout de 20 secondes sans liaison, le joueur est invité à essayer un autre réseau (4G/5G ou Wi-Fi) ;
- en dernier recours, **l'organisateur saisit lui-même le pronostic** d'un joueur sur son appareil, avant la clôture. Le joueur verra le classement sur l'écran de l'organisateur ;
- l'organisateur peut aussi ajouter un **joueur sans téléphone** et saisir son pronostic de la même façon.

## Écrans

Routeur sur le fragment d'URL, comme agent_under_cover :

- `#/` accueil : « Organiser une partie », « Rejoindre une partie » (saisie du code) ;
- `#/orga` création de partie, `#/orga/<code>` tableau de bord de l'organisateur (phase en cours, joueurs, bouton de la phase suivante, QR code) ;
- `#/rejoindre/<code>` puis `#/jouer/<code>` côté joueur ;
- `#/regles` règle du jeu et calcul des points.

Le tableau de bord de l'organisateur est lisible au vidéoprojecteur ou sur la télévision (grand QR code, classement en grand).

## Contraintes techniques

- Site statique : HTML, CSS, JavaScript (modules ES), sans framework, sans dépendance npm ni étape de build ; publié sur GitHub Pages depuis `main`.
- CSP stricte en balise meta : `default-src 'self'`, `connect-src 'self'` plus les seuls relais listés et l'API du relais TURN. Pas de script ni de style écrit dans le HTML.
- Aucun autre domaine contacté (ni CDN, ni police web, ni analytics), en dehors des relais, des serveurs STUN et du relais TURN.
- Tests `node --test` (Node 18+) : calcul des points, validation des messages, modèles de candidats.
- Hors ligne et application installable (service worker, manifeste) : souhaitable, pas indispensable pour la V1.

## Étapes de réalisation

1. **Cadrage** : ce document.
2. **Socle** : page unique, CSP, routeur, `vendor/trystero.min.js`, tests, publication GitHub Pages.
3. **Avant le vote** : création de la partie, candidats et modèles, accueil des joueurs et attribution des places.
4. **Vote et résultats** : ouverture et clôture du vote, saisie du résultat, calcul et diffusion du classement.

## Décisions

- Pas de pronostic bonus en plus du top N dans la version 1.
- Les pronostics de tous les joueurs deviennent visibles à la clôture du vote, pas avant.
