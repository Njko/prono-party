// Liaison pair-à-pair entre l'organisateur et les téléphones (voir docs/specification.md,
// « Liaison pair-à-pair »). Topologie en étoile : un téléphone ne parle qu'à l'organisateur.
//
//   1. Accueil : le téléphone rejoint la salle « <code>-accueil » et envoie « bonjour » (jeton, prénom).
//      L'organisateur lui attribue une place (« place ») et ouvre la salle « <code>-<place> ».
//   2. Le téléphone quitte l'accueil et rejoint sa salle ; il y reçoit l'état de la partie (« etat »).
//   3. Pendant le vote, le téléphone envoie son pronostic (« prono ») ; l'organisateur l'accepte ou le
//      refuse selon la phase et répond (« recu »).
//   Le jeton, gardé par le téléphone, lui rend la même place s'il repasse par l'accueil.
//
// `rejoindre(salle)` ouvre une salle (Trystero en vrai, un faux réseau dans les tests) et renvoie un
// objet { makeAction(nom) → { send(données, { target }), onMessage(fn) }, onPeerJoin, onPeerLeave, leave }.

import { nettoyerPrenom, jetonValide, lireEtat, BORNES } from "./partie.js";
import { RELAIS } from "./relais.js";
import { serveursTurn } from "./turn.js";

export const APP_ID = "njko.github.io/prono-party";

/** Ouverture d'une salle avec Trystero (chargé à la demande) ; le code de la partie sert de mot de passe. */
export async function rejoindreTrystero(code) {
  const [{ joinRoom }, turnConfig] = await Promise.all([import("../vendor/trystero.min.js"), serveursTurn()]);
  return (salle) =>
    joinRoom(
      { appId: APP_ID, password: code, identity: "none", relayConfig: { urls: RELAIS, warnOnRelayFailure: false }, turnConfig },
      `${code}-${salle}`
    );
}

// Trystero passe aux écouteurs un objet { peerId, userId, … } ; on n'en garde que l'identifiant.
const idPair = (pair) => (typeof pair === "string" ? pair : pair?.peerId);

const envoyer = (action, donnees, cible) => Promise.resolve(action.send(donnees, cible ? { target: cible } : undefined)).catch(() => {});

// --- Organisateur ------------------------------------------------------------------------------

/**
 * partie : état de l'organisateur (modifié ici : joueurs) ; sauver() l'enregistre.
 * etatPublic(place) : ce que voit le téléphone de cette place. surChange() : de quoi redessiner l'écran.
 * surProno(place, liste) : { ok: true, liste } si le pronostic est accepté, sinon { ok: false, raison }.
 */
export function liaisonOrga({ rejoindre, partie, sauver, etatPublic, surProno = () => ({ ok: false }), surChange = () => {} }) {
  const salles = new Map(); // place → { room, etat }
  const pairs = new Map(); // identifiant du pair → place
  let ferme = false;

  const accueil = rejoindre("accueil");
  const bonjour = accueil.makeAction("bonjour");
  const place = accueil.makeAction("place");
  accueil.onError?.(() => {});

  bonjour.onMessage((data, expediteur) => {
    const pair = idPair(expediteur);
    if (ferme || !jetonValide(data?.jeton)) return;
    const prenom = nettoyerPrenom(data?.prenom);
    if (!prenom) return;
    let n = Object.keys(partie.joueurs).find((k) => partie.joueurs[k].jeton === data.jeton);
    if (n) {
      n = Number(n);
      if (partie.joueurs[n].prenom !== prenom) partie.joueurs[n].prenom = prenom;
    } else {
      const prises = Object.keys(partie.joueurs).map(Number);
      if (prises.length >= BORNES.joueursMax) return envoyer(place, { plein: true }, pair);
      n = prises.length ? Math.max(...prises) + 1 : 1;
      partie.joueurs[n] = { prenom, jeton: data.jeton };
    }
    sauver();
    ouvrir(n);
    envoyer(place, { place: n }, pair);
    diffuser();
    surChange();
  });

  function ouvrir(n) {
    if (salles.has(n)) return;
    const room = rejoindre(String(n));
    const etat = room.makeAction("etat");
    const prono = room.makeAction("prono");
    const recu = room.makeAction("recu");
    room.onError?.(() => {});
    prono.onMessage((data, expediteur) => {
      if (ferme) return;
      envoyer(recu, surProno(n, data?.liste), idPair(expediteur));
      diffuser();
      surChange();
    });
    room.onPeerJoin((p) => {
      const pair = idPair(p);
      pairs.set(pair, n);
      envoyer(etat, etatPublic(n), pair);
      surChange();
    });
    room.onPeerLeave((p) => {
      pairs.delete(idPair(p));
      surChange();
    });
    salles.set(n, { room, etat });
  }

  function diffuser() {
    for (const [n, { etat }] of salles) envoyer(etat, etatPublic(n));
  }

  Object.keys(partie.joueurs).forEach((k) => ouvrir(Number(k)));

  return {
    diffuser,
    ouvrir,
    /** Places dont le téléphone est relié en ce moment. */
    relies: () => new Set(pairs.values()),
    fermer() {
      ferme = true;
      accueil.leave();
      salles.forEach(({ room }) => room.leave());
    },
  };
}

// --- Joueur ------------------------------------------------------------------------------------

/**
 * profil : { jeton, prenom, place? } du téléphone ; sauver() l'enregistre.
 * surEtat(état vérifié), surStatut("accueil" | "relie" | "attente" | "plein"), surRecu() après un
 * accusé de réception (profil.recu ou profil.refus mis à jour).
 * Le dernier pronostic envoyé (profil.envoye) est renvoyé à chaque reconnexion tant qu'il n'est pas accusé.
 */
export function liaisonJoueur({ rejoindre, profil, sauver, surEtat, surStatut = () => {}, surRecu = () => {} }) {
  let accueil = null;
  let salle = null;
  let actionProno = null;
  let ferme = false;
  const enAttente = () => profil.envoye && JSON.stringify(profil.envoye) !== JSON.stringify(profil.recu);

  function rejoindreAccueil() {
    surStatut("accueil");
    accueil = rejoindre("accueil");
    const bonjour = accueil.makeAction("bonjour");
    const place = accueil.makeAction("place");
    accueil.onError?.(() => {});
    accueil.onPeerJoin((p) => envoyer(bonjour, { jeton: profil.jeton, prenom: profil.prenom }, idPair(p)));
    place.onMessage((data) => {
      if (ferme) return;
      if (data?.plein) return surStatut("plein");
      const n = Number(data?.place);
      if (!Number.isInteger(n) || n < 1 || n > BORNES.joueursMax) return;
      profil.place = n;
      sauver();
      accueil.leave();
      accueil = null;
      rejoindreSalle();
    });
  }

  function rejoindreSalle() {
    surStatut("attente");
    salle = rejoindre(String(profil.place));
    const etat = salle.makeAction("etat");
    actionProno = salle.makeAction("prono");
    const recu = salle.makeAction("recu");
    salle.onError?.(() => {});
    salle.onPeerJoin((p) => {
      surStatut("relie");
      if (enAttente()) envoyer(actionProno, { liste: profil.envoye }, idPair(p));
    });
    recu.onMessage((data) => {
      if (ferme) return;
      if (data?.ok && Array.isArray(data.liste)) {
        profil.recu = data.liste.map(String);
        profil.recuA = Date.now();
        profil.refus = null;
      } else {
        profil.refus = typeof data?.raison === "string" ? data.raison.slice(0, 20) : "refus";
      }
      sauver();
      surRecu();
    });
    salle.onPeerLeave(() => surStatut("attente"));
    etat.onMessage((data) => {
      const lu = lireEtat(data);
      if (lu && !ferme) surEtat(lu);
    });
  }

  if (profil.place) rejoindreSalle();
  else rejoindreAccueil();

  return {
    /** Envoie le pronostic ; il sera renvoyé à la reconnexion tant que l'organisateur ne l'a pas accusé. */
    envoyerProno(liste) {
      profil.envoye = [...liste];
      profil.refus = null;
      sauver();
      if (actionProno) envoyer(actionProno, { liste: profil.envoye });
    },
    fermer() {
      ferme = true;
      accueil?.leave();
      salle?.leave();
    },
  };
}
