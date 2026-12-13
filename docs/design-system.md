# Design system de Prono Party

Inspiration : les applis de paris sportifs (Winamax, Betclic, Unibet, DraftKings…), dont on reprend les codes qui marchent sur téléphone, sans leur côté « argent » :

- **fond sombre** profond, pensé pour une soirée devant la télé ;
- **une couleur d'action unique et vive** (citron électrique), réservée au bouton principal et à la sélection ;
- **badge « en direct »** rose qui pulse quand le vote est ouvert ;
- **tuiles de candidats** façon boutons de cote, en grille, avec un « + » ;
- **coupon** : le top en cours se compose comme un coupon de pari, et le bouton d'envoi reste collé en bas de l'écran ;
- **podium** or, argent, bronze pour les rangs et le classement.

Tout est dans `css/style.css`, sans police web (la CSP l'interdit) : on s'appuie sur les polices du système, en graisses fortes. Thème **sombre uniquement** (`color-scheme: dark`).

## Jetons

| Jeton | Valeur | Usage |
| --- | --- | --- |
| `--fond` | `#0c0a1a` | Fond de page (avec halos violet et rose) |
| `--surface`, `--surface-2`, `--surface-3` | `#16132c`, `#211c40`, `#2c2654` | Cartes, boutons secondaires, tuiles |
| `--bord`, `--bord-doux` | `#332c5e`, `#262046` | Bordures décoratives (cartes, pastilles) |
| `--bord-champ` | `#726aab` | Contour des champs, des tuiles de candidats et des boutons du top (3:1 minimum) |
| `--texte`, `--doux`, `--tres-doux` | `#f5f3ff`, `#a8a2cc`, `#948ebc` | Texte principal, secondaire, discret |
| `--accent` / `--sur-accent` | `#c6ff3d` / `#10140a` | Action principale, sélection, surtitres |
| `--rose` | `#ff3d7f` | Direct (vote ouvert) |
| `--violet` | `#8b5cff` | Dégradés, avatars |
| `--or`, `--argent`, `--bronze` | `#ffc940`, `#cfd6e6`, `#e39a5f` | Rangs 1, 2, 3 ; vote clos (or) |
| `--succes`, `--danger` | `#3ddc84`, `#ff5468` | Relié, reçu ; erreurs, action irréversible (fond du bouton danger assombri en `#d93848`, badge « Vote ouvert » en `#d81b5a`, pour le texte blanc) |
| `--rayon-s`, `--rayon`, `--rayon-l`, `--pilule` | 10, 16, 22 px, 999 px | Champs ; tuiles ; cartes ; boutons et badges |

Contrastes (WCAG 2.2 AA) : tout texte atteint 4,5:1 sur la surface où il est posé, y compris `--tres-doux` sur `--surface-3` ; tout contour qui permet de repérer un champ ou un bouton atteint 3:1. Voir `docs/accessibilite.md`.

Règles : le citron n'apparaît qu'une fois par écran en grand (le bouton principal) ; le texte posé sur le citron, l'or, l'argent ou le bronze est toujours foncé.

## Composants

| Classe | Rôle |
| --- | --- |
| `.surtitre` | Petite ligne en capitales, citron, au-dessus d'un titre (« Organisateur · partie K7PX4M ») |
| `.entete`, `.statuts` | En-tête d'écran : surtitre, titre, rangée de badges et pastilles |
| `.badge` (+ `-live`, `-or`, `-accent`) | Phase de la partie : avant le vote, vote ouvert (pulse), vote clos, résultats |
| `.pastille` (+ `-ok`, `-ko`) | État de la liaison pair-à-pair, avec un point de couleur |
| `.btn`, `.btn-principal`, `.btn-danger`, `.btn-grand` | Boutons en pilule ; un seul principal par écran |
| `.actions.collant` | Rangée d'action collée en bas de l'écran (envoyer, publier, enregistrer) |
| `.carte`, `details.carte` | Bloc en relief ; version repliable avec chevron |
| `.billet` | Carte du code de partie, découpée comme un ticket |
| `.top` | Coupon : places numérotées (1 or, 2 argent, 3 bronze, puis citron), places libres en pointillés |
| `.choix`, `.choix-btn` | Grille de tuiles de candidats à ajouter |
| `.avatar`, `.avatars`, `.joueurs` | Initiale en pastille dégradée ; liste des joueurs (coche verte : a voté) |
| `.podium`, `.vainqueur`, `.rang`, `tr.rang-1…3`, `tr.moi` | Résultats : trophée, médailles, ma ligne surlignée |
| `.classement-reel` | Liste numérotée du vrai classement |
| `.accroche`, `.etapes` | Accueil : bandeau d'accroche, étapes numérotées (aussi dans les règles) |
| `.annonce` | Message fort de transition (« Le vote est clos ») |

## Accessibilité

- Contrastes AA : texte clair sur fond sombre, texte foncé sur citron et métaux.
- Focus visible partout (contour citron), sauf sur `<main>` qui reçoit le focus à chaque changement d'écran.
- Cibles tactiles d'au moins 40 px ; animations coupées avec `prefers-reduced-motion`.
