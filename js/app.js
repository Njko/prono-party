// Écrans et routeur (fragment d'URL « #/… »). Socle de la version 1 : les écrans de l'organisateur et du
// joueur seront complétés aux étapes 3 et 4 (voir docs/specification.md).

import { nouveauCode, lireCode } from "./partie.js";

const app = document.getElementById("app");

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const lienPartie = (code) => `${location.origin}${location.pathname}#/rejoindre/${code}`;

// --- Écrans ------------------------------------------------------------------------------------

function vueAccueil() {
  return `
    <h1>Prono Party</h1>
    <p>Pronostics entre amis pendant l'Eurovision ou Miss France. Chacun classe son top, l'appli désigne le pronostic le plus proche du résultat.</p>
    <div class="actions">
      <a class="btn btn-principal" href="#/orga">Organiser une partie</a>
      <a class="btn" href="#/rejoindre">Rejoindre une partie</a>
    </div>`;
}

function vueOrga(code) {
  if (!code) {
    // Nouvelle partie : un code, puis le tableau de bord.
    location.replace(`#/orga/${nouveauCode()}`);
    return "";
  }
  return `
    <h1>Votre partie</h1>
    <div class="carte">
      <p class="doux">Code de la partie</p>
      <p class="code-partie">${esc(code)}</p>
      <div class="qr" data-qr="${esc(lienPartie(code))}" role="img" aria-label="QR code pour rejoindre la partie"></div>
      <p class="doux">Les joueurs scannent ce QR code ou tapent le code dans « Rejoindre une partie ».</p>
    </div>
    <p class="doux">Liste des candidats, ouverture du vote et résultats : bientôt.</p>`;
}

function vueRejoindre(code) {
  if (code) {
    return `
      <h1>Partie ${esc(code)}</h1>
      <p class="doux">Liaison avec l'organisateur et pronostic : bientôt.</p>`;
  }
  return `
    <h1>Rejoindre une partie</h1>
    <form id="form-code" novalidate>
      <label for="code">Code de la partie</label>
      <input type="text" id="code" class="code-saisie" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" required>
      <p class="erreur" id="erreur-code" hidden>Ce code n'est pas valide : il fait 6 caractères.</p>
      <div class="actions"><button class="btn btn-principal" type="submit">Rejoindre</button></div>
    </form>`;
}

function vueRegles() {
  return `
    <h1>Règles</h1>
    <ol>
      <li>L'organisateur crée la partie et prépare la liste des candidats.</li>
      <li>Les joueurs rejoignent avec le code ou le QR code.</li>
      <li>Quand l'organisateur ouvre le vote, chacun classe son top N (par exemple le top 5 de Miss France).</li>
      <li>L'organisateur ferme le vote au début de l'annonce des résultats, puis saisit le classement réel.</li>
    </ol>
    <h2>Qui gagne ?</h2>
    <p>Pour chaque candidat de votre top, on compte l'écart entre la place que vous aviez prévue et sa vraie place. Un candidat absent du vrai top compte comme s'il était juste après le dernier. <strong>Le plus petit écart total gagne.</strong> À égalité, passe devant celui qui a trouvé le vainqueur.</p>
    <div class="carte">
      <p>Exemple, top 3, résultat réel : A, B, C.</p>
      <table>
        <thead><tr><th>Pronostic</th><th>Écarts</th><th>Total</th></tr></thead>
        <tbody>
          <tr><td>A, C, B</td><td>0 + 1 + 1</td><td><strong>2</strong></td></tr>
          <tr><td>B, A, D</td><td>1 + 1 + 1</td><td><strong>3</strong></td></tr>
          <tr><td>D, A, B</td><td>3 + 1 + 1</td><td><strong>5</strong></td></tr>
        </tbody>
      </table>
    </div>
    <p><a class="btn" href="#/">Retour</a></p>`;
}

// --- QR codes (bibliothèque chargée à la demande) ----------------------------------------------

let qrLib = null;
function chargerQr() {
  return (qrLib ??= new Promise((ok, ko) => {
    const script = document.createElement("script");
    script.src = "vendor/qrcode.min.js";
    script.onload = ok;
    script.onerror = ko;
    document.head.append(script);
  }));
}

function dessinerQr() {
  const zones = [...app.querySelectorAll("[data-qr]")];
  if (!zones.length) return;
  chargerQr()
    .then(() => {
      for (const zone of zones) {
        const qr = window.qrcode(0, "M");
        qr.addData(zone.dataset.qr);
        qr.make();
        zone.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
      }
    })
    .catch(() => zones.forEach((zone) => (zone.textContent = "QR code indisponible.")));
}

// --- Routeur -----------------------------------------------------------------------------------

function rendre() {
  const [, route = "", param = ""] = location.hash.split("/");
  const code = lireCode(param);
  const vues = { "": vueAccueil, orga: () => vueOrga(code), rejoindre: () => vueRejoindre(code), regles: vueRegles };
  const html = (vues[route] ?? vueAccueil)();
  if (!html) return;
  app.innerHTML = html;
  dessinerQr();
  brancher();
  app.focus({ preventScroll: true });
}

function brancher() {
  const form = document.getElementById("form-code");
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = lireCode(document.getElementById("code").value);
    document.getElementById("erreur-code").hidden = Boolean(code);
    if (code) location.hash = `#/rejoindre/${code}`;
  });
}

window.addEventListener("hashchange", rendre);
rendre();
