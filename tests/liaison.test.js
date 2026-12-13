import test from "node:test";
import assert from "node:assert/strict";
import { liaisonOrga, liaisonJoueur, apercuPartie } from "../js/liaison.js";
import { nouveauJeton } from "../js/partie.js";
import { fauxReseau } from "./faux-reseau.js";

const attendre = () => new Promise((ok) => setTimeout(ok, 5));

function preparer() {
  const reseau = fauxReseau();
  const partie = {
    nom: "Test",
    phase: "preparation",
    candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }],
    n: 2,
    joueurs: {},
  };
  const etatPublic = () => ({
    phase: partie.phase,
    nom: partie.nom,
    candidats: partie.candidats,
    n: partie.n,
    joueurs: Object.fromEntries(Object.entries(partie.joueurs).map(([k, j]) => [k, { prenom: j.prenom }])),
  });
  const orga = liaisonOrga({ rejoindre: reseau(), partie, sauver() {}, etatPublic });
  function joueur(prenom, profil = { jeton: nouveauJeton(), prenom }) {
    const recu = { etats: [], statuts: [] };
    const l = liaisonJoueur({
      rejoindre: reseau(),
      profil,
      sauver() {},
      surEtat: (e) => recu.etats.push(e),
      surStatut: (s) => recu.statuts.push(s),
    });
    return { profil, recu, l };
  }
  return { partie, orga, joueur };
}

test("deux joueurs reçoivent chacun une place et l'état de la partie", async () => {
  const { partie, orga, joueur } = preparer();
  const lea = joueur("Léa");
  const tom = joueur("Tom");
  await attendre();
  assert.deepEqual([lea.profil.place, tom.profil.place].sort(), [1, 2]);
  assert.equal(partie.joueurs[lea.profil.place].prenom, "Léa");
  assert.deepEqual(orga.relies(), new Set([1, 2]));
  const dernier = lea.recu.etats.at(-1);
  assert.equal(dernier.nom, "Test");
  assert.deepEqual(Object.values(dernier.joueurs).map((j) => j.prenom).sort(), ["Léa", "Tom"]);
  assert.ok(lea.recu.statuts.includes("relie"));
});

test("un téléphone qui repasse par l'accueil retrouve sa place grâce à son jeton", async () => {
  const { partie, joueur } = preparer();
  const lea = joueur("Léa");
  await attendre();
  lea.l.fermer();
  const retour = joueur("Léa", { jeton: lea.profil.jeton, prenom: "Léa" });
  await attendre();
  assert.equal(retour.profil.place, lea.profil.place);
  assert.equal(Object.keys(partie.joueurs).length, 1);
});

test("un téléphone qui connaît sa place va directement dans sa salle", async () => {
  const { orga, joueur } = preparer();
  const lea = joueur("Léa");
  await attendre();
  lea.l.fermer();
  await attendre();
  assert.deepEqual(orga.relies(), new Set());
  const retour = joueur("Léa", { ...lea.profil });
  await attendre();
  assert.ok(!retour.recu.statuts.includes("accueil"));
  assert.deepEqual(orga.relies(), new Set([lea.profil.place]));
});

test("un bonjour sans jeton valide est ignoré", async () => {
  const { partie, joueur } = preparer();
  joueur("Pirate", { jeton: "faux", prenom: "Pirate" });
  await attendre();
  assert.deepEqual(partie.joueurs, {});
});

test("pronostic : accepté pendant le vote, renvoyé à la reconnexion, refusé après la clôture", async () => {
  const reseau = fauxReseau();
  const partie = { phase: "preparation", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: {}, pronostics: {} };
  const surProno = (place, liste) => {
    if (partie.phase !== "vote") return { ok: false, raison: "ferme" };
    partie.pronostics[place] = liste;
    return { ok: true, liste };
  };
  const etatPublic = () => ({ phase: partie.phase, nom: "", candidats: partie.candidats, n: 2, joueurs: { 1: { prenom: "Léa" } } });
  liaisonOrga({ rejoindre: reseau(), partie, sauver() {}, etatPublic, surProno });
  const profil = { jeton: nouveauJeton(), prenom: "Léa" };
  const joueur = liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat() {} });
  await attendre();

  joueur.envoyerProno(["c2", "c1"]);
  await attendre();
  assert.equal(profil.refus, "ferme");
  assert.deepEqual(partie.pronostics, {});

  partie.phase = "vote";
  joueur.fermer();
  const retour = liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat() {} });
  await attendre();
  assert.deepEqual(partie.pronostics[1], ["c2", "c1"]);
  assert.deepEqual(profil.recu, ["c2", "c1"]);

  partie.phase = "clos";
  retour.envoyerProno(["c1", "c2"]);
  await attendre();
  assert.deepEqual(partie.pronostics[1], ["c2", "c1"]);
  assert.equal(profil.refus, "ferme");
});

test("organisateur perdu : un nouvel organisateur en reprise retrouve le joueur à sa place et reçoit sa sauvegarde", async () => {
  const reseau = fauxReseau();
  const candidats = [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }];
  const ancienne = { phase: "vote", candidats, n: 2, joueurs: {}, pronostics: {} };
  const ancien = liaisonOrga({
    rejoindre: reseau(),
    partie: ancienne,
    sauver() {},
    etatPublic: (place) => ({ phase: ancienne.phase, nom: "Soirée", candidats, n: 2, joueurs: { 1: { prenom: "Léa" } }, monProno: ancienne.pronostics[place] ?? null }),
    surProno: (place, liste) => {
      ancienne.pronostics[place] = liste;
      return { ok: true, liste };
    },
  });
  const profil = { jeton: nouveauJeton(), prenom: "Léa" };
  let copie = null;
  const statuts = [];
  const joueur = liaisonJoueur({
    rejoindre: reseau(),
    profil,
    sauver() {},
    surEtat: (e) => (copie = e),
    surStatut: (s) => statuts.push(s),
    etatLocal: () => copie,
    delaiSecours: 10,
  });
  await attendre();
  joueur.envoyerProno(["c2", "c1"]);
  await attendre();
  assert.equal(profil.place, 1);
  assert.deepEqual(profil.recu, ["c2", "c1"]);

  // L'ancien organisateur disparaît ; le nouveau part d'une partie vide.
  ancien.fermer();
  const nouvelle = { reprise: true, phase: "preparation", candidats: [], n: 1, joueurs: {}, pronostics: {} };
  const sauvegardes = [];
  liaisonOrga({
    rejoindre: reseau(),
    partie: nouvelle,
    sauver() {},
    etatPublic: () => ({}),
    surSauvegarde: (place, data) => {
      sauvegardes.push({ place, data });
      return true;
    },
  });
  await new Promise((ok) => setTimeout(ok, 40));
  assert.equal(profil.place, 1, "le joueur garde sa place");
  assert.equal(nouvelle.joueurs[1].jeton, profil.jeton);
  assert.equal(sauvegardes.length, 1);
  assert.equal(sauvegardes[0].place, 1);
  assert.deepEqual(sauvegardes[0].data.recu, ["c2", "c1"]);
  assert.equal(sauvegardes[0].data.etat.phase, "vote");
  assert.equal(statuts.at(-1), "relie");
  joueur.fermer();
});

test("hors reprise, une place demandée par un jeton inconnu n'est pas accordée", async () => {
  const reseau = fauxReseau();
  const partie = { phase: "vote", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: { 3: { prenom: "Max", jeton: nouveauJeton() } }, pronostics: {} };
  liaisonOrga({ rejoindre: reseau(), partie, sauver() {}, etatPublic: () => ({}) });
  const profil = { jeton: nouveauJeton(), prenom: "Intrus", place: 7 };
  const joueur = liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat() {}, delaiSecours: 10 });
  await new Promise((ok) => setTimeout(ok, 40));
  assert.equal(profil.place, 4, "nouvelle place, après les places prises");
  assert.equal(partie.joueurs[7], undefined);
  assert.equal(partie.joueurs[3].prenom, "Max");
  joueur.fermer();
});

test("un second navigateur avec le même prénom retrouve la place du joueur au lieu d'en créer une", async () => {
  const { partie, orga, joueur } = preparer();
  const raton = joueur("Raton 🦝");
  await attendre();
  const autre = joueur("raton🦝");
  await attendre();
  assert.equal(Object.keys(partie.joueurs).length, 1);
  assert.equal(autre.profil.place, raton.profil.place);
  assert.deepEqual(orga.relies(), new Set([raton.profil.place]));
  // L'ancien navigateur garde sa place lui aussi.
  raton.l.fermer();
  const retour = joueur("Raton 🦝", { jeton: raton.profil.jeton, prenom: "Raton 🦝" });
  await attendre();
  assert.equal(retour.profil.place, raton.profil.place);
  assert.equal(Object.keys(partie.joueurs).length, 1);
});

test("un prénom différent obtient toujours sa propre place", async () => {
  const { partie, joueur } = preparer();
  joueur("Léa");
  joueur("Léo");
  await attendre();
  assert.equal(Object.keys(partie.joueurs).length, 2);
});

test("un joueur ajouté sans téléphone qui rejoint ensuite avec le sien récupère sa place", async () => {
  const { partie, orga, joueur } = preparer();
  partie.joueurs[1] = { prenom: "Stéphanie" };
  const steph = joueur("Stephanie");
  await attendre();
  assert.equal(steph.profil.place, 1);
  assert.equal(Object.keys(partie.joueurs).length, 1);
  assert.equal(partie.joueurs[1].jeton, steph.profil.jeton);
  assert.deepEqual(orga.relies(), new Set([1]));
});

test("deux pages d'organisateur : chacune voit l'autre, le téléphone reste sur la première", async () => {
  const reseau = fauxReseau();
  const base = () => ({ nom: "A", phase: "preparation", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: {} });
  const partieA = base();
  const etatDe = (partie) => () => ({ phase: partie.phase, nom: partie.nom, candidats: partie.candidats, n: partie.n, joueurs: {} });
  const orgaA = liaisonOrga({ rejoindre: reseau(), partie: partieA, sauver() {}, etatPublic: etatDe(partieA) });
  const profil = { jeton: nouveauJeton(), prenom: "Léa" };
  const etats = [];
  const joueurL = liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat: (e) => etats.push(e.nom) });
  await attendre();
  assert.equal(profil.hote, partieA.hote);
  // Une seconde page (récupération) avec un autre nom de partie.
  const partieB = { ...base(), nom: "B", joueurs: JSON.parse(JSON.stringify(partieA.joueurs)) };
  const orgaB = liaisonOrga({ rejoindre: reseau(), partie: partieB, sauver() {}, etatPublic: etatDe(partieB) });
  await attendre();
  assert.notEqual(partieB.hote, partieA.hote);
  assert.ok(orgaA.autreHote() && orgaB.autreHote());
  orgaB.diffuser();
  orgaA.diffuser();
  orgaB.diffuser();
  await attendre();
  assert.ok(!etats.includes("B"), "l'état de la seconde page est ignoré");
  assert.equal(etats.at(-1), "A");
  orgaB.fermer();
  await attendre();
  assert.ok(!orgaA.autreHote());
  joueurL.fermer();
});

test("organisateur disparu : le téléphone suit la nouvelle page après le délai de bascule", async () => {
  const reseau = fauxReseau();
  let horloge = 1_000_000;
  const maintenant = () => horloge;
  const base = (nom) => ({ nom, phase: "preparation", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: {} });
  const etatDe = (partie) => () => ({ phase: partie.phase, nom: partie.nom, candidats: partie.candidats, n: partie.n, joueurs: {} });
  const partieA = base("A");
  const orgaA = liaisonOrga({ rejoindre: reseau(), partie: partieA, sauver() {}, etatPublic: etatDe(partieA) });
  const profil = { jeton: nouveauJeton(), prenom: "Léa" };
  const etats = [];
  const joueurL = liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat: (e) => etats.push(e.nom), maintenant, delaiSecours: 1e9 });
  await attendre();
  const partieB = { ...base("B"), joueurs: JSON.parse(JSON.stringify(partieA.joueurs)) };
  orgaA.fermer();
  await attendre();
  const orgaB = liaisonOrga({ rejoindre: reseau(), partie: partieB, sauver() {}, etatPublic: etatDe(partieB) });
  await attendre();
  assert.equal(etats.at(-1), "A", "trop tôt : l'ancien organisateur vient de partir");
  horloge += 91_000;
  orgaB.diffuser();
  await attendre();
  assert.equal(etats.at(-1), "B");
  assert.equal(profil.hote, partieB.hote);
  orgaB.fermer();
  joueurL.fermer();
});

test("doublon d'hôte : la page la plus récente se met en pause et n'émet plus rien", async () => {
  const reseau = fauxReseau();
  const base = (nom) => ({ nom, phase: "preparation", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: {} });
  const etatDe = (partie) => () => ({ phase: partie.phase, nom: partie.nom, candidats: partie.candidats, n: partie.n, joueurs: {} });
  const partieA = base("A");
  const orgaA = liaisonOrga({ rejoindre: reseau(), partie: partieA, sauver() {}, etatPublic: etatDe(partieA) });
  const profil = { jeton: nouveauJeton(), prenom: "Léa" };
  liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat() {} });
  await attendre();
  const partieB = { ...base("B"), joueurs: JSON.parse(JSON.stringify(partieA.joueurs)), hote: nouveauJeton(), hoteDepuis: partieA.hoteDepuis + 1000 };
  const orgaB = liaisonOrga({ rejoindre: reseau(), partie: partieB, sauver() {}, etatPublic: etatDe(partieB) });
  await attendre();
  assert.ok(orgaB.enPause(), "la page récente s'efface");
  assert.ok(!orgaA.enPause(), "la page d'origine garde la main");
  assert.ok(orgaA.autreHote() && orgaA.autreEnPause());
  assert.deepEqual(orgaB.relies(), new Set());
  assert.deepEqual(orgaA.relies(), new Set([profil.place]));
  // Un nouveau joueur n'est inscrit que par la page qui a la main.
  liaisonJoueur({ rejoindre: reseau(), profil: { jeton: nouveauJeton(), prenom: "Tom" }, sauver() {}, surEtat() {} });
  await attendre();
  assert.equal(Object.keys(partieA.joueurs).length, 2);
  assert.equal(Object.keys(partieB.joueurs).length, 1);
});

test("« Prendre la main » (hoteDepuis = 0) : c'est l'autre page qui se met en pause", async () => {
  const reseau = fauxReseau();
  const base = (nom) => ({ nom, phase: "preparation", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: {} });
  const etatDe = (partie) => () => ({ phase: partie.phase, nom: partie.nom, candidats: partie.candidats, n: partie.n, joueurs: {} });
  const partieA = base("A");
  const orgaA = liaisonOrga({ rejoindre: reseau(), partie: partieA, sauver() {}, etatPublic: etatDe(partieA) });
  await attendre();
  const partieB = { ...base("B"), hote: nouveauJeton(), hoteDepuis: 0 };
  const orgaB = liaisonOrga({ rejoindre: reseau(), partie: partieB, sauver() {}, etatPublic: etatDe(partieB) });
  await attendre();
  assert.ok(orgaA.enPause());
  assert.ok(!orgaB.enPause());
});

test("reprise : un nouveau venu prend la plus haute place libre et n'évince pas un ancien joueur", async () => {
  const reseau = fauxReseau();
  const partie = { reprise: true, phase: "preparation", candidats: [], n: 1, joueurs: {}, pronostics: {} };
  liaisonOrga({ rejoindre: reseau(), partie, sauver() {}, etatPublic: () => ({}) });
  const nico = { jeton: nouveauJeton(), prenom: "Nicolas" };
  liaisonJoueur({ rejoindre: reseau(), profil: nico, sauver() {}, surEtat() {} });
  await attendre();
  assert.equal(nico.place, 40);
  // L'ancienne joueuse n° 1 revient ensuite avec sa place : elle la retrouve.
  const laetitia = { jeton: nouveauJeton(), prenom: "Laetitia", place: 1 };
  liaisonJoueur({ rejoindre: reseau(), profil: laetitia, sauver() {}, surEtat() {}, delaiSecours: 10 });
  await new Promise((ok) => setTimeout(ok, 40));
  assert.equal(laetitia.place, 1);
  assert.equal(partie.joueurs[1].prenom, "Laetitia");
});

// --- Volume relayé ------------------------------------------------------------------------------

/** Réseau qui compte les messages envoyés par action. */
function reseauCompte() {
  const reseau = fauxReseau();
  const envois = [];
  const client = () => {
    const rejoindre = reseau();
    return (nom) => {
      const room = rejoindre(nom);
      const makeAction = room.makeAction.bind(room);
      room.makeAction = (action) => {
        const a = makeAction(action);
        const send = a.send;
        a.send = (data, options) => (envois.push({ action, data }), send(data, options));
        return a;
      };
      return room;
    };
  };
  return { client, envois };
}

test("volume : un état inchangé ne repart pas, et la liste des candidats ne part qu'une fois", async () => {
  const { client, envois } = reseauCompte();
  const partie = { nom: "Test", phase: "vote", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }, { id: "c3", nom: "C" }], n: 2, joueurs: {}, pronostics: {} };
  const etatPublic = (place) => ({
    phase: partie.phase,
    nom: partie.nom,
    candidats: partie.candidats,
    n: partie.n,
    joueurs: Object.fromEntries(Object.entries(partie.joueurs).map(([k, j]) => [k, { prenom: j.prenom, aVote: Boolean(partie.pronostics[k]) }])),
    monProno: partie.pronostics[place] ?? null,
  });
  const surProno = (place, liste) => ((partie.pronostics[place] = liste), { ok: true, liste });
  const orga = liaisonOrga({ rejoindre: client(), partie, sauver() {}, etatPublic, surProno });
  const etats = { lea: [], tom: [] };
  const lea = { jeton: nouveauJeton(), prenom: "Léa" };
  const tom = { jeton: nouveauJeton(), prenom: "Tom" };
  const lL = liaisonJoueur({ rejoindre: client(), profil: lea, sauver() {}, surEtat: (e) => etats.lea.push(e) });
  const lT = liaisonJoueur({ rejoindre: client(), profil: tom, sauver() {}, surEtat: (e) => etats.tom.push(e) });
  await attendre();
  lL.envoyerProno(["c1", "c2"]);
  await attendre();
  const avant = envois.filter((e) => e.action === "etat").length;
  // Léa change son top : Tom n'a rien de nouveau à recevoir, Léa reçoit un état allégé.
  lL.envoyerProno(["c2", "c1"]);
  await attendre();
  const nouveaux = envois.filter((e) => e.action === "etat").slice(avant);
  assert.equal(nouveaux.length, 1);
  assert.equal(nouveaux[0].data.jeu, "idem");
  assert.equal(nouveaux[0].data.candidats, undefined);
  assert.deepEqual(etats.lea.at(-1).monProno, ["c2", "c1"]);
  assert.deepEqual(etats.lea.at(-1).candidats.map((c) => c.nom), ["A", "B", "C"], "candidats repris du dernier état complet");
  assert.ok(etats.tom.at(-1).joueurs[lea.place].aVote);
  // Un nouveau nom de candidat repart en entier.
  partie.candidats = [...partie.candidats, { id: "c4", nom: "D" }];
  orga.diffuser();
  await attendre();
  assert.equal(etats.tom.at(-1).candidats.length, 4);
  // Aucune sauvegarde envoyée à un organisateur qui ne récupère pas la partie.
  assert.equal(envois.filter((e) => e.action === "sauvegarde").length, 0);
  orga.fermer();
  lL.fermer();
  lT.fermer();
});

test("aperçu : le téléphone voit la partie avant de donner son prénom, sans gêner les autres", async () => {
  const reseau = fauxReseau();
  const partie = { nom: "Loto du soir", phase: "vote", mode: "loto", loto: { nombres: 5, max: 49 }, joueurs: {} };
  const apercu = () => ({ phase: partie.phase, mode: "loto", nom: partie.nom, loto: partie.loto, joueurs: Object.keys(partie.joueurs).length });
  liaisonOrga({ rejoindre: reseau(), partie, sauver() {}, etatPublic: () => ({ phase: partie.phase, mode: "loto", loto: partie.loto, nom: partie.nom, joueurs: {} }), apercu });
  const vus = [];
  const curieux = apercuPartie({ rejoindre: reseau(), surApercu: (a) => vus.push(a) });
  await attendre();
  assert.deepEqual(vus.at(-1), { phase: "vote", mode: "loto", nom: "Loto du soir", joueurs: 0, ordre: false, loto: { nombres: 5, max: 49, bonus: 12 } });

  // Un joueur rejoint : il obtient sa place malgré l'aperçu reçu, et le curieux voit le compte à jour.
  const profil = { jeton: nouveauJeton(), prenom: "Léa" };
  const statuts = [];
  liaisonJoueur({ rejoindre: reseau(), profil, sauver() {}, surEtat() {}, surStatut: (s) => statuts.push(s) });
  await attendre();
  await attendre();
  assert.equal(profil.place, 1);
  assert.ok(statuts.includes("relie"));
  assert.equal(vus.at(-1).joueurs, 1);
  curieux.fermer();
});

test("aperçu : un organisateur sans aperçu (ancienne version) n'envoie rien, le joueur rejoint quand même", async () => {
  const reseau = fauxReseau();
  const partie = { nom: "T", phase: "preparation", candidats: [{ id: "c1", nom: "A" }, { id: "c2", nom: "B" }], n: 2, joueurs: {} };
  liaisonOrga({ rejoindre: reseau(), partie, sauver() {}, etatPublic: () => ({ phase: partie.phase, candidats: partie.candidats, n: 2, joueurs: {} }) });
  const vus = [];
  apercuPartie({ rejoindre: reseau(), surApercu: (a) => vus.push(a) });
  await attendre();
  assert.equal(vus.length, 0);
});
