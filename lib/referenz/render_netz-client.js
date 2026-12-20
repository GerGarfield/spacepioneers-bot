/* =========================================================
   render/netz-client.js — Spielen über den Server (Browser-Seite)
   

   Wird das Spiel vom SpacePioneers-Server geladen, spielt der Browser
   nicht mehr selbst, sondern verbindet sich per WebSocket mit dem Server:
   - Befehle gehen über BEFEHL_TRANSPORT an den Server
   - der Server schickt den Zustand ('voll' / 'takt') und neue Chat-Nachrichten
   - lokal wird weder gerechnet noch in localStorage gespeichert
   Wird index.html direkt geöffnet (ohne Server), bleibt alles wie bisher.

   netzModusErmitteln()  → null (lokal) oder { angemeldet, name, spielerId }
   netzStarten(ich)      → Promise, erfüllt nach dem ersten vollen Zustand
   - Spielversion: verbindet mit /spiel?client=2; meldet der Server nach dem
     Neuverbinden eine andere Version (Update), lädt die Seite neu
   ========================================================= */

const NETZ = {
  aktiv: false,
  ws: null,
  ich: null,
  offen: new Map(),       // Befehls-ID → Erfüllung
  naechsteId: 1,
  wiederversuch: 0,
  ersterZustand: null,     // Erfüllung von netzStarten
  zeitversatz: 0,          // Server-Uhr minus Browser-Uhr (ms)
  version: null            // Spielversion beim Laden der Seite
};

/* Lokal gespielt wird nur ohne Server: Datei direkt geöffnet oder /api/ich gibt es
   nicht (404, z. B. einfacher Dateiserver). Antwortet der Server gerade nicht
   (Neustart nach Update, Netz weg, 502), wird erneut gefragt, statt das lokale
   Spiel mit dem Standard-Spielstand zu starten. */
async function netzModusErmitteln() {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return null;
  for (let versuch = 0; ; versuch++) {
    try {
      const r = await fetch('/api/ich', { cache: 'no-store', credentials: 'same-origin' });
      if (r.status === 404) return null; // kein SpacePioneers-Server → lokal spielen
      if (r.ok) {
        const j = await r.json();
        if (j && typeof j.angemeldet === 'boolean') { _netzHinweis(null); return j; }
      }
    } catch (e) { /* Server gerade nicht erreichbar */ }
    const warte = Math.min(10000, 1000 * (versuch + 1));
    _netzHinweis(`⚠️ Server nicht erreichbar – neuer Versuch in ${Math.round(warte / 1000)} s …`);
    await new Promise(weiter => setTimeout(weiter, warte));
  }
}

function netzStarten(ich) {
  NETZ.aktiv = true;
  NETZ.ich = ich.spielerId;
  window.SPIEL_NETZMODUS = true;
  /* Admins (vom Server über /api/ich) sehen den Menüpunkt Administration;
     die Rechte prüft trotzdem immer der Server (admin.js, istAdmin) */
  window.SPIEL_ADMIN = !!ich.admin;
  { const nav = document.getElementById('nav-administration'); if (nav) nav.style.display = window.SPIEL_ADMIN ? '' : 'none'; }
  /* Dev-Werkzeuge würden nur die lokale Kopie verändern → im Netzbetrieb entfernen */
  for (const id of ['cheat-10h', 'dev-tools-box']) { const el = document.getElementById(id); if (el) el.remove(); }
  /* Befehle gehen ab jetzt an den Server */
  BEFEHL_TRANSPORT.name = 'server';
  BEFEHL_TRANSPORT.senden = _netzBefehlSenden;
  return new Promise(erfuellen => { NETZ.ersterZustand = erfuellen; _netzVerbinden(); });
}

function _netzVerbinden() {
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/spiel?client=2'; /* neuer Spielcode */
  const ws = new WebSocket(url);
  NETZ.ws = ws;
  ws.onopen = () => { NETZ.wiederversuch = 0; _netzHinweis(null); };
  ws.onmessage = e => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.typ === 'voll' || m.typ === 'takt') _netzZustandUebernehmen(m);
    else if (m.typ === 'antwort') {
      const erfuellen = NETZ.offen.get(m.id);
      if (erfuellen) { NETZ.offen.delete(m.id); erfuellen(m.ergebnis || { ok: false }); }
    } else if (m.typ === 'chat' && m.nachricht) {
      _globalChatEmpfangen(m.nachricht);
    }
  };
  ws.onclose = e => {
    for (const [, erfuellen] of NETZ.offen) erfuellen({ ok: false, grund: 'Keine Verbindung zum Server.' });
    NETZ.offen.clear();
    if (e.code === 4001) { location.href = '/anmelden'; return; }
    /* Anmeldung abgelaufen oder ungültig? Dann zur Anmeldeseite, sonst neu verbinden */
    fetch('/api/ich', { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (j && j.angemeldet === false) location.href = '/anmelden';
    }).catch(() => {});
    const warte = Math.min(30000, 1000 * Math.pow(2, NETZ.wiederversuch++));
    _netzHinweis(`⚠️ Verbindung zum Server getrennt – neuer Versuch in ${Math.round(warte / 1000)} s …`);
    setTimeout(_netzVerbinden, warte);
  };
}

function _netzBefehlSenden(befehl) {
  return new Promise(erfuellen => {
    if (!NETZ.ws || NETZ.ws.readyState !== WebSocket.OPEN) return erfuellen({ ok: false, grund: 'Keine Verbindung zum Server.' });
    const id = NETZ.naechsteId++;
    NETZ.offen.set(id, erfuellen);
    NETZ.ws.send(JSON.stringify({ typ: 'befehl', id, befehl }));
    setTimeout(() => {
      if (NETZ.offen.has(id)) { NETZ.offen.delete(id); erfuellen({ ok: false, grund: 'Der Server antwortet nicht.' }); }
    }, 15000);
  });
}

/* Zustand vom Server übernehmen */
function _netzZustandUebernehmen(m) {
  const ich = m.ich || NETZ.ich;
  NETZ.ich = ich;
  if (typeof m.zeit === 'number') NETZ.zeitversatz = m.zeit - Date.now();
  /* Server wurde mit neuen Spieldateien gestartet → Seite neu laden */
  if (m.typ === 'voll' && m.version) {
    if (NETZ.version && NETZ.version !== m.version) {
      _netzHinweis('🔄 Neue Spielversion – die Seite wird neu geladen …');
      setTimeout(() => location.reload(), 1500);
      return;
    }
    NETZ.version = m.version;
  }
  const klasseVorher = state.spieler[ich] ? state.spieler[ich].klasse : undefined;

  if (m.typ === 'voll') {
    const spieler = {};
    for (const id in m.spieler) {
      spieler[id] = id === ich ? m.spieler[id] : Object.assign(erstelleSpielerDaten(m.spieler[id].spielerName), m.spieler[id], { planeten: {} });
    }
    /* eigener Gelesen-Stand im Chat bleibt erhalten (wird nur im Browser geführt) */
    const gelesenVorher = state.globalChat && state.globalChat.gelesen && state.globalChat.gelesen[ich];
    state.spieler = spieler;
    state.aktuellerSpieler = ich;
    state.ki = m.ki || {};
    state.kiLogs = m.kiLogs || {};
    state.universum = m.universum;
    state.pvpAngriffeAuf = m.pvpAngriffeAuf || {};
    state.globalChat = m.globalChat || {};
    if (typeof gelesenVorher === 'number') {
      const d = _globalChatDaten();
      d.gelesen[ich] = Math.max(d.gelesen[ich] || 0, gelesenVorher);
    }
    if (typeof planetenBesitzGeaendert === 'function') planetenBesitzGeaendert();
  } else {
    state.spieler[ich] = m.spieler;
  }
  state.flotten = m.flotten || [];
  state.handelsposten = m.handelsposten || { angebote: [], kaufgesuche: [], historie: [], terraformer: [] };
  state.allianzen = m.allianzen || [];
  state.spielerAllianz = m.spielerAllianz || {};
  state.allianzNachrichten = m.allianzNachrichten || {};
  state.allianzAuszahlungLog = m.allianzAuszahlungLog || {};
  state.kiRaidpauseBis = m.kiRaidpauseBis || 0; /* KI-Raidpause */

  if (NETZ.ersterZustand) {
    const erfuellen = NETZ.ersterZustand;
    NETZ.ersterZustand = null;
    erfuellen();
    return;
  }
  /* Klasse gerade gewählt oder von der Administration gewechselt → Auswahl schließen, Karten neu bauen */
  if (klasseVorher !== undefined && klasseVorher !== state.klasse && state.klasse) {
    const modal = document.getElementById('klassen-modal');
    if (modal) modal.style.display = 'none';
    baueKarten();
  }
  const markierung = (typeof window.getSelection === 'function') ? window.getSelection().toString() : '';
  if (markierung.length === 0) render();
  renderLog();
}

/* Hinweisleiste oben (Verbindung getrennt) */
function _netzHinweis(text) {
  let el = document.getElementById('netz-hinweis');
  if (!text) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'netz-hinweis';
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:1000;background:#4a1414;border-bottom:1px solid #8b2e2e;color:#f0c8c8;padding:6px 16px;font:12px Verdana,sans-serif;text-align:center;';
    document.body.appendChild(el);
  }
  el.textContent = text;
}

/* Abmelden (ersetzt im Netzbetrieb den Knopf „Spielstand zurücksetzen“) */
async function netzAbmelden() {
  try { await fetch('/api/abmelden', { method: 'POST' }); } catch (e) { /* trotzdem zur Anmeldeseite */ }
  location.href = '/anmelden';
}
