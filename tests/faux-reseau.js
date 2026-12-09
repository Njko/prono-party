// Faux réseau pour les tests : des salles en mémoire, avec la même forme que Trystero 0.27
// (les écouteurs reçoivent un objet { peerId, userId }, l'envoi ciblé prend un identifiant).
export function fauxReseau() {
  const salles = new Map(); // nom → Set de membres
  let compteur = 0;
  return function client() {
    const id = `pair${++compteur}`;
    return (nom) => {
      if (!salles.has(nom)) salles.set(nom, new Set());
      const membres = salles.get(nom);
      const moi = { id, actions: new Map(), arrivees: [], departs: [] };
      const room = {
        makeAction(action) {
          const ecouteurs = [];
          moi.actions.set(action, ecouteurs);
          return {
            send(data, options) {
              for (const autre of membres) {
                if (autre === moi || (options?.target && options.target !== autre.id)) continue;
                const copie = JSON.parse(JSON.stringify(data));
                queueMicrotask(() => autre.actions.get(action)?.forEach((fn) => fn(copie, { peerId: id, userId: id })));
              }
              return Promise.resolve();
            },
            onMessage: (fn) => ecouteurs.push(fn),
          };
        },
        onPeerJoin: (fn) => moi.arrivees.push(fn),
        onPeerLeave: (fn) => moi.departs.push(fn),
        leave() {
          membres.delete(moi);
          for (const autre of membres) autre.departs.forEach((fn) => fn({ peerId: id, userId: id }));
        },
      };
      // Arrivée annoncée après que l'appelant a branché ses écouteurs.
      queueMicrotask(() => {
        const deja = [...membres];
        membres.add(moi);
        for (const autre of deja) {
          autre.arrivees.forEach((fn) => fn({ peerId: id, userId: id }));
          moi.arrivees.forEach((fn) => fn({ peerId: autre.id, userId: autre.id }));
        }
      });
      return room;
    };
  };
}
