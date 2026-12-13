// Liaison pair-à-pair entre l'organisateur et les téléphones (voir docs/specification.md,
// « Liaison pair-à-pair »). Topologie en étoile : un téléphone ne parle qu'à l'organisateur.
//
//   1. Accueil : le téléphone rejoint la salle « <code>-accueil » et envoie « bonjour » (jeton, prénom).
//      L'organisateur lui attribue une place (« place ») et ouvre la salle « <code>-<place> ».
//   2. Le téléphone quitte l'accueil et rejoint sa salle ; il y reçoit l'état de la partie (« etat »).
//   3. Pendant le vote, le téléphone envoie son pronostic (« prono ») ; l'organisateur l'accepte ou le
//      refuse selon la phase et répond (« recu »).
//   Le jeton, gardé par le téléphone, lui rend la même place s'il repasse par l'accueil.
//   4. Sauvegarde chez les joueurs (voir docs/robustesse.md) : à chaque liaison, le téléphone envoie
//      à l'organisateur sa copie de l'état et son dernier pronostic accusé (« sauvegarde »). Sans
//      organisateur dans sa salle depuis quelques secondes, il repasse aussi par l'accueil en donnant
//      sa place : un organisateur qui récupère la partie sur un autre appareil (partie.reprise) le
//      retrouve ainsi et reconstitue la partie à partir de ces sauvegardes.
//   5. Aperçu : à l'arrivée d'un pair dans l'accueil, l'organisateur lui envoie un aperçu de la partie
//      (nom, type de jeu, nombre de joueurs) par l'action « place », sous la forme { apercu } : un
//      téléphone qui n'a pas encore donné son prénom l'affiche (apercuPartie) ; les téléphones d'avant
//      cet ajout l'ignorent (pas de numéro de place), le protocole reste donc compatible.
//
// `rejoindre(salle)` ouvre une salle (Trystero en vrai, un faux réseau dans les tests) et renvoie un
// objet { makeAction(nom) → { send(données, { target }), onMessage(fn) }, onPeerJoin, onPeerLeave, leave }.

import { nettoyerPrenom, jetonValide, lireApercu, lireEtat, memePrenom, nouveauJeton, BORNES } from "./partie.js";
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

/** Sans organisateur dans sa salle depuis ce délai, le téléphone se signale aussi à l'accueil. */
export const DELAI_SECOURS_MS = 8000;

/**
 * Un téléphone qui suit un organisateur ignore l'état envoyé par une autre page d'organisateur
 * (identifiant d'hôte différent) tant que le sien est dans la salle, et encore ce délai après l'avoir
 * vu pour la dernière fois : une page « Récupérer » n'est suivie que si l'ancien organisateur a disparu.
 */
export const DELAI_BASCULE_MS = 90_000;

/** Intervalle du rappel de présence entre pages d'organisateur. */
export const RAPPEL_PRESENCE_MS = 5000;

const lireHote = (h) => (typeof h === "string" ? h.slice(0, 40) : "");

/**
 * Champs fixes de la partie (« jeu ») : les plus lourds (la liste des candidats), qui ne changent
 * presque jamais. L'organisateur ne les renvoie à un téléphone que s'ils ont changé depuis son dernier
 * envoi dans cette salle, ou à l'arrivée du téléphone ; sinon l'état part avec jeu: "idem" et le
 * téléphone reprend les champs qu'il a déjà. Cela réduit beaucoup le volume relayé (TURN).
 */
export const CHAMPS_JEU = ["nom", "mode", "ordre", "loto", "candidats", "n"];

const sansJeu = (etat) => {
  const leger = { ...etat, jeu: "idem" };
  for (const k of CHAMPS_JEU) delete leger[k];
  return leger;
};
const signatureJeu = (etat) => JSON.stringify(CHAMPS_JEU.map((k) => etat[k] ?? null));

const envoyer = (action, donnees, cible) => Promise.resolve(action.send(donnees, cible ? { target: cible } : undefined)).catch(() => {});

// --- Organisateur ------------------------------------------------------------------------------

/**
 * partie : état de l'organisateur (modifié ici : joueurs) ; sauver() l'enregistre.
 * etatPublic(place) : ce que voit le téléphone de cette place. surChange() : de quoi redessiner l'écran.
 * surProno(place, liste) : { ok: true, liste } si le pronostic est accepté, sinon { ok: false, raison }.
 */
export function liaisonOrga({
  rejoindre,
  partie,
  sauver,
  etatPublic,
  surProno = () => ({ ok: false }),
  surSauvegarde = () => false,
  surChange = () => {},
  apercu = () => null,
}) {
  const salles = new Map(); // place → { room, etat }
  const pairs = new Map(); // identifiant du pair → place
  let ferme = false;
  // Identifiant de cette page d'organisateur, joint à chaque état envoyé : les téléphones s'y tiennent.
  // Une partie récupérée (nouvelle partie enregistrée, sans identifiant) en reçoit un nouveau.
  if (!partie.hote) {
    partie.hote = nouveauJeton();
    partie.hoteDepuis = Date.now();
    sauver();
  }
  // reprise : la partie est récupérée ; les téléphones envoient alors leur sauvegarde (voir plus bas).
  const etatSigne = (n) => ({ ...etatPublic(n), hote: partie.hote, ...(partie.reprise ? { reprise: true } : {}) });

  // Les pages d'organisateur d'une même partie se signalent entre elles dans la salle « hotes ».
  // Deux pages ne doivent jamais organiser en même temps : la plus ancienne (partie.hoteDepuis, gardé
  // d'un rechargement à l'autre) garde la main, l'autre se met en pause (elle quitte toutes les salles
  // des joueurs et n'envoie plus rien). Une page « Récupérer » s'efface donc devant l'organisateur
  // d'origine s'il est encore là. « Prendre la main » (hoteDepuis = 0) inverse l'ordre.
  let pause = false;
  const autres = new Map(); // pair → { pause }
  const hotes = rejoindre("hotes");
  const presence = hotes.makeAction("hote");
  hotes.onError?.(() => {});
  const maPresence = () => ({ hote: partie.hote, depuis: partie.hoteDepuis ?? 0, pause });
  hotes.onPeerJoin((p) => envoyer(presence, maPresence(), idPair(p)));
  // Rappel régulier : un message de présence perdu (liaison lente, arrivée simultanée) ne doit pas
  // laisser deux pages organiser en même temps.
  const rappel = setInterval(() => !ferme && envoyer(presence, maPresence()), RAPPEL_PRESENCE_MS);
  rappel.unref?.();
  presence.onMessage((data, expediteur) => {
    const h = lireHote(data?.hote);
    if (ferme || !h || h === partie.hote) return;
    autres.set(idPair(expediteur), { pause: Boolean(data?.pause) });
    const depuis = Number(data?.depuis);
    const prioritaire = Number.isFinite(depuis) && !data?.pause &&
      (depuis < (partie.hoteDepuis ?? 0) || (depuis === (partie.hoteDepuis ?? 0) && h < partie.hote));
    if (prioritaire) mettreEnPause();
    surChange();
  });
  hotes.onPeerLeave((p) => {
    if (autres.delete(idPair(p))) surChange();
  });

  function mettreEnPause() {
    if (pause) return;
    pause = true;
    accueil.leave();
    salles.forEach(({ room }) => room.leave());
    salles.clear();
    pairs.clear();
    envoyer(presence, maPresence());
  }

  const accueil = rejoindre("accueil");
  const bonjour = accueil.makeAction("bonjour");
  const place = accueil.makeAction("place");
  accueil.onError?.(() => {});
  // Aperçu pour le téléphone qui arrive (rien tant que le jeu est inconnu, en début de récupération).
  // Sans pair désigné : à tout l'accueil, seulement si l'aperçu a changé (joueurs, phase, nom…).
  let dernierApercu = null;
  const envoyerApercu = (pair) => {
    const a = apercu();
    if (!a || ferme || pause) return;
    const texte = JSON.stringify(a);
    if (!pair && texte === dernierApercu) return;
    if (!pair) dernierApercu = texte;
    envoyer(place, { apercu: a }, pair);
  };
  accueil.onPeerJoin((p) => envoyerApercu(idPair(p)));

  bonjour.onMessage((data, expediteur) => {
    const pair = idPair(expediteur);
    if (ferme || pause || !jetonValide(data?.jeton)) return;
    const prenom = nettoyerPrenom(data?.prenom);
    if (!prenom) return;
    const aCeJeton = (j) => j.jeton === data.jeton || (Array.isArray(j.jetons) && j.jetons.includes(data.jeton));
    let n = Object.keys(partie.joueurs).find((k) => aCeJeton(partie.joueurs[k]));
    // Même prénom qu'un joueur déjà inscrit avec un téléphone, mais jeton inconnu : c'est en général la
    // même personne sur un autre navigateur (lien rouvert ailleurs, navigation privée). Elle retrouve sa
    // place au lieu d'en créer une seconde ; son nouveau jeton s'ajoute aux anciens.
    // Idem pour un joueur ajouté « sans téléphone » par l'organisateur qui rejoint ensuite avec le sien.
    const homonyme = n ? undefined : Object.keys(partie.joueurs).find((k) => memePrenom(partie.joueurs[k].prenom, prenom));
    const demandee = Number(data?.place);
    const libre = (k) => !partie.joueurs[k] || !partie.joueurs[k].jeton;
    if (n) {
      n = Number(n);
      if (partie.joueurs[n].prenom !== prenom) partie.joueurs[n].prenom = prenom;
    } else if (partie.reprise && Number.isInteger(demandee) && demandee >= 1 && demandee <= BORNES.joueursMax && libre(demandee)) {
      // Partie récupérée : le téléphone reprend la place que lui avait donnée l'ancien organisateur.
      n = demandee;
      partie.joueurs[n] = { prenom, jeton: data.jeton };
    } else if (homonyme) {
      n = Number(homonyme);
      const j = partie.joueurs[n];
      if (!j.jeton) j.jeton = data.jeton;
      else j.jetons = [...new Set([...(Array.isArray(j.jetons) ? j.jetons : []), data.jeton])].slice(-5);
    } else {
      const prises = Object.keys(partie.joueurs).map(Number);
      if (prises.length >= BORNES.joueursMax) return envoyer(place, { plein: true }, pair);
      if (partie.reprise) {
        // Partie récupérée : les petits numéros sont ceux des joueurs de l'ancien organisateur, pas
        // encore tous revenus. Un nouveau venu prend la plus haute place libre pour n'en évincer aucun.
        n = BORNES.joueursMax;
        while (partie.joueurs[n]) n--;
      } else {
        n = prises.length ? Math.max(...prises) + 1 : 1;
      }
      partie.joueurs[n] = { prenom, jeton: data.jeton };
    }
    sauver();
    ouvrir(n);
    envoyer(place, { place: n }, pair);
    diffuser();
    surChange();
  });

  function ouvrir(n) {
    if (pause || salles.has(n)) return;
    const room = rejoindre(String(n));
    const etat = room.makeAction("etat");
    const prono = room.makeAction("prono");
    const recu = room.makeAction("recu");
    const sauvegarde = room.makeAction("sauvegarde");
    const ignore = room.makeAction("ignore");
    room.onError?.(() => {});
    // Le téléphone suit une autre page d'organisateur et a ignoré notre état : le prochain envoi
    // repartira complet, au cas où il nous suivrait alors (bascule après le départ de l'autre page).
    ignore.onMessage(() => {
      const s = salles.get(n);
      if (s) s.dernier = s.jeu = null;
    });
    sauvegarde.onMessage((data) => {
      if (ferme || !surSauvegarde(n, data)) return;
      diffuser();
      surChange();
    });
    prono.onMessage((data, expediteur) => {
      if (ferme) return;
      envoyer(recu, surProno(n, data?.liste), idPair(expediteur));
      diffuser();
      surChange();
    });
    room.onPeerJoin((p) => {
      const pair = idPair(p);
      pairs.set(pair, n);
      envoyerEtat(n, pair);
      surChange();
    });
    room.onPeerLeave((p) => {
      pairs.delete(idPair(p));
      surChange();
    });
    salles.set(n, { room, etat, dernier: null, jeu: null });
  }

  /**
   * Envoie l'état de la place n : à un pair qui arrive (complet), ou à toute la salle. Dans ce second
   * cas, rien ne part si l'état n'a pas changé depuis le dernier envoi dans cette salle (un pronostic
   * d'un joueur ne change en général rien pour les autres), et la liste des candidats ne part que si
   * elle a changé.
   */
  function envoyerEtat(n, pair) {
    const s = salles.get(n);
    if (!s) return;
    const complet = etatSigne(n);
    const tout = JSON.stringify(complet);
    const jeu = signatureJeu(complet);
    if (pair && tout === s.dernier) return envoyer(s.etat, complet, pair); // les autres l'ont déjà
    if (!pair && tout === s.dernier) return;
    // Un pair qui arrive reçoit l'état complet ; l'envoi part alors à toute la salle, pour que ses
    // éventuels autres pairs restent au même point que ce que retient s.dernier.
    envoyer(s.etat, pair || jeu !== s.jeu ? complet : sansJeu(complet));
    s.dernier = tout;
    s.jeu = jeu;
  }

  function diffuser() {
    if (pause) return;
    for (const n of salles.keys()) envoyerEtat(n);
    envoyerApercu(); // à jour pour ceux qui hésitent encore à l'accueil
  }

  Object.keys(partie.joueurs).forEach((k) => ouvrir(Number(k)));

  return {
    diffuser,
    ouvrir,
    /** Places dont le téléphone est relié en ce moment. */
    relies: () => new Set(pairs.values()),
    /** Vrai si une autre page d'organisateur de cette partie est ouverte en ce moment. */
    autreHote: () => autres.size > 0,
    /** Vrai si l'autre page ouverte est en pause (cette page garde la main). */
    autreEnPause: () => [...autres.values()].every((a) => a.pause),
    /** Vrai si cette page s'est effacée devant une autre page d'organisateur plus ancienne. */
    enPause: () => pause,
    fermer() {
      ferme = true;
      clearInterval(rappel);
      hotes.leave();
      if (!pause) accueil.leave();
      salles.forEach(({ room }) => room.leave());
    },
  };
}

// --- Aperçu avant de rejoindre ----------------------------------------------------------------

/**
 * Téléphone qui n'a pas encore donné son prénom : il attend dans l'accueil l'aperçu de la partie, sans
 * rien envoyer (un organisateur d'avant cet ajout n'envoie rien : l'écran s'en passe).
 * surApercu(aperçu vérifié) à chaque aperçu reçu.
 */
export function apercuPartie({ rejoindre, surApercu }) {
  const room = rejoindre("accueil");
  const place = room.makeAction("place");
  room.makeAction("bonjour"); // les autres téléphones de l'accueil disent bonjour à tous les pairs
  room.onError?.(() => {});
  let ferme = false;
  place.onMessage((data) => {
    const a = !ferme && lireApercu(data?.apercu);
    if (a) surApercu(a);
  });
  return {
    fermer() {
      ferme = true;
      room.leave();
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
export function liaisonJoueur({
  rejoindre,
  profil,
  sauver,
  surEtat,
  surStatut = () => {},
  surRecu = () => {},
  etatLocal = () => null,
  delaiSecours = DELAI_SECOURS_MS,
  delaiBascule = DELAI_BASCULE_MS,
  maintenant = () => Date.now(),
}) {
  let accueil = null;
  let salle = null;
  let actionProno = null;
  let ferme = false;
  let relie = false;
  let minuteur = null;
  let pairHote = null; // pair de la salle qui envoie l'état de l'organisateur suivi
  let jeuRecu = null; // champs fixes (candidats…) du dernier état complet accepté, pour les états allégés
  const enAttente = () => profil.envoye && JSON.stringify(profil.envoye) !== JSON.stringify(profil.recu);

  // secours : le téléphone a déjà une place mais personne ne lui répond dans sa salle ; il garde sa
  // salle et se signale aussi à l'accueil, en donnant sa place.
  function rejoindreAccueil(secours = false) {
    if (!secours) surStatut("accueil");
    const room = rejoindre("accueil");
    accueil = room;
    const bonjour = room.makeAction("bonjour");
    const place = room.makeAction("place");
    room.onError?.(() => {});
    room.onPeerJoin((p) => envoyer(bonjour, { jeton: profil.jeton, prenom: profil.prenom, place: profil.place ?? null }, idPair(p)));
    place.onMessage((data) => {
      if (ferme || accueil !== room) return;
      if (data?.plein) return salle ? undefined : surStatut("plein");
      const n = Number(data?.place);
      if (!Number.isInteger(n) || n < 1 || n > BORNES.joueursMax) return;
      quitterAccueil();
      if (salle && n === profil.place) return;
      salle?.leave();
      salle = null;
      profil.place = n;
      sauver();
      rejoindreSalle();
    });
  }

  function quitterAccueil() {
    accueil?.leave();
    accueil = null;
  }

  function armerSecours() {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => {
      if (!ferme && salle && !relie && !accueil) rejoindreAccueil(true);
    }, delaiSecours);
  }

  function rejoindreSalle() {
    surStatut("attente");
    relie = false;
    const room = rejoindre(String(profil.place));
    salle = room;
    const etat = room.makeAction("etat");
    actionProno = room.makeAction("prono");
    const recu = room.makeAction("recu");
    const sauvegarde = room.makeAction("sauvegarde");
    const ignore = room.makeAction("ignore");
    let sauvegardeEnvoyee = false; // une fois par arrivée d'organisateur dans la salle
    room.onError?.(() => {});
    room.onPeerJoin((p) => {
      if (salle !== room) return;
      sauvegardeEnvoyee = false;
      relie = true;
      clearTimeout(minuteur);
      quitterAccueil();
      surStatut("relie");
      const pair = idPair(p);
      if (enAttente()) envoyer(actionProno, { liste: profil.envoye }, pair);
    });
    recu.onMessage((data, expediteur) => {
      if (ferme || (pairHote && idPair(expediteur) !== pairHote)) return;
      if (data?.ok && Array.isArray(data.liste)) {
        // Identifiants de candidats (texte) ou numéros de loto (nombres), gardés tels quels.
        profil.recu = data.liste.map((x) => (typeof x === "number" ? x : String(x)));
        profil.recuA = Date.now();
        profil.refus = null;
      } else {
        profil.refus = typeof data?.raison === "string" ? data.raison.slice(0, 20) : "refus";
      }
      sauver();
      surRecu();
    });
    room.onPeerLeave((p) => {
      if (salle !== room) return;
      if (idPair(p) === pairHote) {
        pairHote = null;
        profil.hoteVuA = maintenant();
        sauver();
      }
      relie = false;
      surStatut("attente");
      armerSecours();
    });
    armerSecours();
    etat.onMessage((brut, expediteur) => {
      if (ferme || !brut || typeof brut !== "object") return;
      // Organisateur qui récupère la partie : il reconstitue la partie avec les sauvegardes des téléphones.
      // Sinon rien n'est envoyé : la sauvegarde (copie complète de l'état) pèserait à chaque reconnexion.
      if (brut.reprise === true && !sauvegardeEnvoyee && salle === room) {
        sauvegardeEnvoyee = true;
        envoyer(sauvegarde, { etat: etatLocal(), recu: profil.recu ?? null, recuA: profil.recuA ?? null }, idPair(expediteur));
      }
      // État allégé (jeu: "idem") : les candidats sont ceux du dernier état complet de cet organisateur.
      const allege = brut.jeu === "idem";
      if (allege && (!jeuRecu || jeuRecu.hote !== lireHote(brut.hote))) return void envoyer(ignore, {}, idPair(expediteur));
      const data = allege ? { ...brut, ...jeuRecu.champs } : brut;
      const lu = lireEtat(data);
      if (!lu) return;
      const h = lireHote(data?.hote);
      const pair = idPair(expediteur);
      const sonHote = !profil.hote || h === profil.hote;
      const disparu = !pairHote && maintenant() - (profil.hoteVuA ?? 0) > delaiBascule;
      if (!sonHote && !disparu) return void envoyer(ignore, {}, pair); // une autre page d'organisateur : ignorée
      pairHote = pair;
      if (profil.hote !== h || maintenant() - (profil.hoteVuA ?? 0) > 10_000) {
        profil.hote = h;
        profil.hoteVuA = maintenant();
        sauver();
      }
      if (!allege) jeuRecu = { hote: h, champs: Object.fromEntries(CHAMPS_JEU.map((k) => [k, data[k]])) };
      surEtat(lu);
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
      clearTimeout(minuteur);
      accueil?.leave();
      salle?.leave();
    },
  };
}
