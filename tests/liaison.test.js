import test from "node:test";
import assert from "node:assert/strict";
import { liaisonOrga, liaisonJoueur } from "../js/liaison.js";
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
