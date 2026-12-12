# Accessibilité

Objectif : WCAG 2.2 niveau AA, au clavier comme au lecteur d'écran (VoiceOver, TalkBack). Audit du 12 décembre 2026 : 16 écrans testés avec axe-core, au clavier, à 320 px de large et avec le texte à 200 %.

## Ce que fait `js/app.js`

Chaque rendu remplace tout le contenu de `<main>`, à chaque action comme à chaque message de la liaison (un joueur qui vote fait redessiner l'écran de tous les autres). `rendre()` compense :

- **Focus** : l'élément qui avait le focus le retrouve (même `id`, même `href`, ou même `data-action` et même candidat `data-id`). S'il a disparu, son plus proche équivalent : la tuile suivante après un ajout, l'autre flèche quand un candidat arrive en haut ou en bas, le bouton de même rang après un retrait. Les actions qui changent de phase (`ACTIONS_DEBUT`) renvoient le focus au début de `<main>`. Un nouvel écran (autre adresse, ou autre `<h1>` à la même adresse) aussi.
- **Saisies** : un champ à `id` modifié garde sa valeur. Après un envoi réussi, videz le champ avant de redessiner.
- **Annonces** : `annoncer(texte)` écrit dans `#annonce` (région live hors de `<main>`, jamais recréée). Une région live recréée avec son texte n'est pas lue : ne pas compter sur `role="status"` dans le HTML rendu.
  - Les actions annoncent leur résultat (« Alsace : 3e place. », « Joueur ajouté : Léa. »).
  - Un élément marqué `data-annonce="<clé>"` est annoncé quand son texte change sur le même écran (phase, liaison, envoi du pronostic, nombre de votants) ; `data-annonce-texte` remplace le texte lu.
- **Erreurs** : `signalerErreur(champ, erreur, texte | null)` affiche le message, le lie au champ (`aria-describedby`, `aria-invalid`) et y met le focus, ou l'annonce si le focus y est déjà.
- **Titre de l'onglet** : `<h1> · Prono Party`, mis à jour à chaque rendu.
- **Bandeaux collés** (`.actions.collant`) : `ajusterCollants()` règle `scroll-padding` à leur hauteur (et à celle de la barre du haut), pour qu'un élément qui reçoit le focus ne soit jamais dessous. Un bandeau plus haut que 30 % de l'écran (gros caractères) n'est plus collé (classe `libre`).
- **Confirmation de clôture** : fenêtre `<dialog>` modale d'`index.html`, sans délai ; « Annuler » a le focus ; Échap ou Annuler le rendent au bouton « Fermer le vote ».

## Règles pour la suite

- Une nouvelle action qui change l'état : annoncer son résultat, ou marquer le texte qui change avec `data-annonce`.
- Un nouveau champ : `<label for>`, un `id`, ses erreurs par `signalerErreur`.
- Un nouveau bouton icône : `aria-label`, et `data-id` s'il agit sur un candidat (pour retrouver le focus).
- Couleurs : texte 4,5:1 minimum, bords de champs et composants 3:1 (voir `docs/design-system.md`).

## Petits téléphones (iPhone 13 mini, 375 px)

- Coupon du top : sous 26rem, le nom prend toute la ligne et le portrait et les boutons passent dessous (avant, la ligne débordait de 7 px et les noms s'écrasaient sur 5 lignes).
- Cibles tactiles : boutons du coupon et liens « portrait » de 40 × 40 px au moins (WCAG 2.5.8 demande 24).
- Badge « Vote ouvert » assombri (#d81b5a, 4,97:1 avec le blanc).

## Reste à faire (rapport d'audit, lots 2 et 3)

- Contrastes : bouton danger (3,12:1), `--tres-doux` sur les cartes (3,8 à 4,3:1), bords des champs (1,55:1).
- Tableau du classement qui déborde à 320 px ; coupon en gros caractères.
- Sémantique : `role="list"` sur les listes sans puces, place du candidat dans les libellés, « (vous) », légendes de tableaux, informations portées par `title` ou par la couleur.
