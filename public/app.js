/* app.js — NEBULA-KOMMANDO UI-Kern: Sterne, Navigation, Status, Zentrale, Log, Config, Login */
'use strict';

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
/* Aktives Konto (Multi-Account) — wird bei jeder API-Anfrage mitgegeben */
let aktivesKontoId = null;
async function api(pf, opts) {
  let url = pf;
  if (aktivesKontoId) {
    const sep = url.includes('?') ? '&' : '?';
    url += sep + 'konto=' + encodeURIComponent(aktivesKontoId);
  }
  const r = await fetch(url, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok && j.fehler) throw new Error(j.fehler);
  return j;
}
function fmt(n) { return Math.round(n || 0).toLocaleString('de-DE'); }
function fmtZeit(ms) { return new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
let letzteLogId = 0;

/* ---------- Zentrale: Planeten-Auswahl (Startplanet für Schnellaktionen) ---------- */
let zentraleAuswahl = null;   /* Planet-Key oder null — überlebt den 5-s-Re-Render */
let zentraleName = '';
function syncRaidAuswahl() {
  const btn = $('#btn-aktion-npc-raid');
  const hinweis = $('#npc-raid-auswahl');
  if (btn) btn.disabled = !zentraleAuswahl;
  if (hinweis) hinweis.innerHTML = zentraleAuswahl
    ? '🤖 NPC-Raid startet von: <b>' + esc(zentraleName || zentraleAuswahl) + '</b> — 10× Mittlerer Frachter → nächster NPC-Planet (Pos. 4). Klick wieder auf die Karte hebt die Auswahl auf.'
    : 'Erst eine Planeten-Karte oben anklicken — sie ist der Startplanet.';
}
$('#planeten-raster').addEventListener('click', e => {
  const karte = e.target.closest('[data-planet]');
  if (!karte) return;
  const key = karte.dataset.planet;
  zentraleAuswahl = zentraleAuswahl === key ? null : key;
  zentraleName = zentraleAuswahl ? (karte.dataset.name || key) : '';
  $$('#planeten-raster [data-planet]').forEach(c => {
    const an = c.dataset.planet === zentraleAuswahl;
    c.classList.toggle('ausgewaehlt', an);
    const pos = c.querySelector('.planet-pos');
    if (pos && !pos.querySelector('.planetauswahl-badge') && an) pos.insertAdjacentHTML('beforeend', ' <span class="planet-aktiv planetauswahl-badge">★ AUSGEWÄHLT</span>');
    else if (!an) { const b = pos && pos.querySelector('.planetauswahl-badge'); if (b) b.remove(); }
  });
  syncRaidAuswahl();
});
$('#btn-aktion-npc-raid').addEventListener('click', async () => {
  if (!zentraleAuswahl) { melde('⚠️ Erst einen Planeten anklicken (Startplanet für den NPC-Raid).'); return; }
  const box = $('#aktionen-ergebnis');
  box.textContent = '🤖 NPC-Raid wird gesendet…';
  try {
    const r = await api('/api/aktion/npc-raid', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ startPlanet: zentraleAuswahl }) });
    if (r && r.ok === true) {
      box.innerHTML = '✅ <b>NPC-Raid gesendet!</b> 10× Mittlerer Frachter → nächster NPC-Planet (Pos. 4) ist unterwegs.';
      melde('🤖 NPC-Raid: 10× Mittlerer Frachter von ' + (zentraleName || zentraleAuswahl) + ' gesendet');
    } else {
      box.innerHTML = '⚠️ ' + esc((r && (r.grund || r.fehler)) || 'Unbekannter Fehler');
    }
  } catch (e) { box.innerHTML = '⚠️ ' + esc(e.message); }
});

/* ---------- Navigation ---------- */
function oeffneSeite(seite) {
  $$('.nav-knopf').forEach(x => x.classList.remove('aktiv'));
  $$('.seite').forEach(x => x.classList.remove('aktiv'));
  $('#seite-' + seite).classList.add('aktiv');
  if (seite === 'konten') ladeKontenUI();
  if (seite === 'zentrale') ladeZentrale();
  if (seite === 'log') ladeLog(true);
  if (seite === 'berichte') ladeBerichte();
  if (seite === 'raids') ladeRaids();
  if (seite === 'einstellungen') ladeConfig();
  if (seite === 'updates') ladeUpdateStatus();
  if (seite === 'planung') ladePlanung();
  if (seite === 'warteschlange') wsInit();
  if (seite === 'simulator') simInit();
  if (seite === 'scanner') scanInit();
  if (seite === 'zeitplaner') ztpInit();
  if (seite === 'angriffsplan') apInit();
}

/* ---------- Meldungen ---------- */
function melde(text) {
  const box = $('#meldungen');
  const d = document.createElement('div');
  d.className = 'meldung'; d.textContent = text;
  box.appendChild(d);
  while (box.children.length > 3) box.removeChild(box.firstChild);
  setTimeout(() => d.remove(), 14000);
}

/* ---------- Login / Konto anlegen ---------- */
function zeigeLogin(zeig) { $('#login-modal').style.display = zeig ? 'flex' : 'none'; }
$('#btn-anmelden-offen').addEventListener('click', () => { $('#login-fehler').textContent = ''; zeigeLogin(true); });
$('#btn-konto-neu').addEventListener('click', () => { $('#login-fehler').textContent = ''; zeigeLogin(true); });
$('#btn-login-abbrechen').addEventListener('click', () => zeigeLogin(false));
$('#login-heimnetz').addEventListener('click', () => zeigeLogin(false));
$('#btn-login').addEventListener('click', async () => {
  const name = $('#login-name').value.trim(), passwort = $('#login-passwort').value;
  if (!name || !passwort) { $('#login-fehler').textContent = 'Name und Passwort eingeben.'; return; }
  $('#login-fehler').textContent = 'Verbinde…';
  try {
    await api('/api/konten', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, passwort, speichern: $('#login-speichern').checked }) });
    $('#login-passwort').value = '';
    $('#login-speichern').checked = false;
    zeigeLogin(false);
    melde('🔗 Verbunden als ' + name);
    await ladeKontenUI();
    window.kommandoWechsel();
    ladeStatus();
  } catch (e) {
    $('#login-fehler').textContent = e.message;
  }
});

/* ---------- Konten (Multi-Account) ---------- */
async function ladeKontenUI() {
  let j;
  try { j = await api('/api/konten'); } catch (e) { return; }
  const konten = j.konten || [];
  aktivesKontoId = j.aktivesKonto || (konten[0] && konten[0].id) || null;
  /* Kopfzeilen-Wahler */
  const sel = $('#konto-waehler');
  sel.innerHTML = konten.map(k => `<option value="${esc(k.id)}"${k.id === aktivesKontoId ? ' selected' : ''}>${esc(k.name || k.id)}${k.verbunden ? ' 🟢' : ' ⚪'}</option>`).join('') || '<option value="">— kein Konto —</option>';
  /* Zentrale: Konten-Panel */
  $('#konten-anzahl').textContent = konten.length;
  $('#konten-liste').innerHTML = konten.length ? konten.map(k => {
    const b = k.bot || {};
    const botStatus = !k.verbunden ? '<span class="konto-dot aus"></span> getrennt'
      : (b.gestoppt ? '<span class="konto-dot rot"></span> Bot aus' : (b.pausiert ? '<span class="konto-dot warn"></span> pausiert' : '<span class="konto-dot gruen"></span> Bot läuft'));
    const istAktiv = k.id === aktivesKontoId;
    return `<div class="konto-karte${istAktiv ? ' aktiv' : ''}" data-kid="${esc(k.id)}">
      <div class="konto-kopf">
        <span class="konto-name">👤 ${esc(k.name || k.id)}</span>
        ${istAktiv ? '<span class="konto-aktiv-badge">AKTIV</span>' : `<button class="knopf knopf-geistig klein" data-aktion="aktivieren" data-kid="${esc(k.id)}">aktivieren</button>`}
      </div>
      <div class="klein-text">${k.verbunden ? '🟢 verbunden' : '⚪ offline'} · ${botStatus}${k.punkte != null ? ' · ⭐ ' + fmt(k.punkte) + ' P' : ''}${k.hatPasswort ? ' · 🔐 gespeichert' : ''}</div>
      <div class="steuerleiste" style="margin-top:6px">
        ${k.verbunden && b.gestoppt ? `<button class="knopf knopf-gruen klein" data-aktion="bot-start" data-kid="${esc(k.id)}">▶ Bot</button>` : ''}
        ${k.verbunden && !b.gestoppt ? `<button class="knopf knopf-rot klein" data-aktion="bot-stop" data-kid="${esc(k.id)}">■ Bot</button>` : ''}
        ${!k.verbunden && k.hatPasswort ? `<button class="knopf knopf-cyan klein" data-aktion="anmelden" data-kid="${esc(k.id)}">🔐 Anmelden</button>` : ''}
        ${k.verbunden ? `<button class="knopf knopf-geistig klein" data-aktion="trennen" data-kid="${esc(k.id)}">⏻ Trennen</button>` : ''}
        <button class="knopf knopf-geistig klein" data-aktion="loeschen" data-kid="${esc(k.id)}">🗑</button>
      </div>
    </div>`;
  }).join('') : '<div class="klein-text">Keine Konten — bitte oben rechts anmelden.</div>';
  $$('#konten-liste [data-aktion]').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.kid, aktion = btn.dataset.aktion;
    try {
      if (aktion === 'aktivieren') {
        await api('/api/konto/' + id + '/aktiv', { method: 'POST' });
        aktivesKontoId = id;
        katalogCache = null;
        await ladeKontenUI(); window.kommandoWechsel(); ladeStatus();
        melde('👤 Aktives Konto gewechselt');
      } else if (aktion === 'bot-start') {
        await api('/api/bot/starten?konto=' + id, { method: 'POST' });
        melde('▶ Bot gestartet'); ladeKontenUI(); ladeStatus();
      } else if (aktion === 'bot-stop') {
        await api('/api/bot/stoppen?konto=' + id, { method: 'POST' });
        melde('■ Bot gestoppt'); ladeKontenUI(); ladeStatus();
      } else if (aktion === 'trennen') {
        await api('/api/konto/' + id + '/trennen', { method: 'POST' });
        melde('⏻ Konto getrennt'); await ladeKontenUI(); ladeStatus(); ladeZentrale();
      } else if (aktion === 'loeschen') {
        if (!confirm('Konto ' + id + ' wirklich löschen?')) return;
        if (confirm('Auch die gespeicherten Daten (Config, Berichte) löschen?')) {
          await api('/api/konto/' + id + '?datenLoeschen=1', { method: 'DELETE' });
        } else {
          await api('/api/konto/' + id, { method: 'DELETE' });
        }
        if (aktivesKontoId === id) aktivesKontoId = null;
        katalogCache = null;
        await ladeKontenUI(); ladeStatus(); ladeZentrale();
        melde('🗑 Konto gelöscht');
      } else if (aktion === 'anmelden') {
        $('#login-name').value = '';
        $('#login-passwort').value = '';
        $('#login-fehler').textContent = 'Bitte Name + Passwort dieses Kontos eingeben (gespeichertes Passwort wird automatisch benutzt, wenn hier nur der Name stimmt).';
        zeigeLogin(true);
      }
    } catch (e) { melde('⚠️ ' + e.message); }
  }));
  return j;
}
$('#konto-waehler').addEventListener('change', async e => {
  const id = e.target.value;
  if (!id) return;
  try {
    await api('/api/konto/' + id + '/aktiv', { method: 'POST' });
    aktivesKontoId = id;
    katalogCache = null;
    await ladeKontenUI();
    window.kommandoWechsel();
    ladeStatus();
  } catch (err) { melde('⚠️ ' + err.message); }
});

/* ---------- Status-Polling ---------- */
async function ladeStatus() {
  try {
    const konto = aktivesKontoId;
    const s = await api('/api/status');
    if (konto && konto !== aktivesKontoId) return;
    zeigeWarnungen(s);
    $('#led-verbindung').className = 'led ' + (s.verbunden ? 'aktiv' : 'fehler');
    const b = s.bot || {};
    $('#ztp-nachtflug').textContent = b.nachtflug?.bis > Date.now() ? b.nachtflug.text :
      (!s.verbunden || !s.bot || b.gestoppt || b.pausiert ? 'Für den automatischen Start muss der Bot laufen und verbunden sein.' : '');
    $('#led-bot').className = 'led ' + (!b.gestoppt ? (b.pausiert ? 'warn' : 'aktiv') : '');
    $('#spieler-info').textContent = s.spielerName ? s.spielerName + (s.punkte != null ? '\n' + fmt(s.punkte) + ' Punkte' : '') : 'Nicht verbunden';
    $('#bot-status').textContent = b.gestoppt ? 'Bot gestoppt' : (b.pausiert ? 'Bot pausiert' : 'Bot aktiv · letzter Lauf ' + (b.letzterLauf ? new Date(b.letzterLauf).toLocaleTimeString('de-DE') : '—'));
    $('#btn-bot-weiter').style.display = b.pausiert ? '' : 'none';
    const op=$('#ki-bilanz');
    if (op && s.aktivesKonto===aktivesKontoId && s.kiOperation) {
      const {plan,bilanz,abschlag,aktiv}=s.kiOperation;
      op.textContent=[`Laufend: ${aktiv} · Effektiver TF-Abschlag: ${abschlag} %`,...[plan,bilanz].filter(Boolean)
        .map(x=>new Date(x.zeit).toLocaleString('de-DE')+' · '+x.text)].join(' | ');
    }
    $('#btn-bot-pause').style.display = b.pausiert || b.gestoppt ? 'none' : '';
    /* aktives Konto aus der Server-Antwort nachziehen (nur wenn wir keins gesetzt haben) */
    if (!aktivesKontoId && s.aktivesKonto) { aktivesKontoId = s.aktivesKonto; }
    if (s.leer && !window._status?.leer && location.hash!=='#ansicht') zeigeLogin(true);
    window._status = s;
    window.kommandoStatus?.(s);
  } catch (e) { /* Server noch nicht da */ }
}
$('#btn-bot-start').addEventListener('click', async () => { await api('/api/bot/starten', { method: 'POST' }); melde('▶ Bot gestartet'); ladeStatus(); });
$('#btn-bot-pause').addEventListener('click', async () => { await api('/api/bot/pause', { method: 'POST' }); ladeStatus(); });
$('#btn-bot-weiter').addEventListener('click', async () => { await api('/api/bot/weiter', { method: 'POST' }); melde('▶ Bot weiter'); ladeStatus(); });
$('#btn-bot-stop').addEventListener('click', async () => { await api('/api/bot/stoppen', { method: 'POST' }); ladeStatus(); });
$('#btn-einmal').addEventListener('click', async () => {
  const r = await api('/api/bot/lauf', { method: 'POST' });
  (r.zeilen || []).forEach(melde);
  if (r.uebersprungen) melde('⟳ Lauf läuft bereits…');
});

/* ---------- Schnellaktionen ---------- */
function aktionZeige(text, gut) {
  $('#aktionen-ergebnis').innerHTML = `<span style="color:${gut ? 'var(--gruen, #34d399)' : 'var(--rot, #fb7185)'}">${esc(text)}</span>`;
}
$('#btn-aktion-sammel-saveflug').addEventListener('click', async () => {
  const eingabe = prompt('Sammel-Saveflug für alle Planeten: Gesamtdauer bis zur Rückkehr (60–2880 Minuten, 10er-Schritte)', '60');
  if (eingabe === null) return;
  const minuten = Number(eingabe);
  if (!Number.isInteger(minuten) || minuten < 60 || minuten > 2880 || minuten % 10) {
    return aktionZeige('⚠️ Bitte 60–2880 Minuten in 10er-Schritten eingeben.', false);
  }
  if (!confirm(`Alle flugfähigen Schiffe auf Planeten mit genug Tritium für ${minuten} Minuten sichern?`)) return;
  try {
    const r = await api('/api/aktion/sammel-saveflug', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minuten }) });
    const fehlt = r.uebersprungen?.length ? ' · Übersprungen: ' + r.uebersprungen.join(', ') : '';
    aktionZeige(r.ok === true ? '🚨 Sammel-Saveflug gestartet (' + minuten + ' min)' + fehlt : '⚠️ ' + (r.grund || 'abgelehnt'), r.ok === true);
  } catch (e) { aktionZeige('⚠️ ' + e.message, false); }
});
$('#btn-aktion-spionage').addEventListener('click', async () => {
  try {
    const r = await api('/api/aktion/spionage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sonden: 3 })
    });
    aktionZeige(r.ok === true ? '🛰 Sonden gestartet — nächstes NPC-Ziel' : '⚠️ ' + (r.grund || 'abgelehnt'), r.ok === true);
  } catch (e) { aktionZeige('⚠️ ' + e.message, false); }
});
$('#btn-aktion-kolonisation').addEventListener('click', async () => {
  const sys = prompt('Kolonisation: System-Key (z. B. sys_43_12)?', 'sys_43_12');
  if (!sys) return;
  const pos = Number(prompt('Position (1–15)?', '1')) || 0;
  try {
    const r = await api('/api/aktion/kolonisation', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zielSys: sys, zielPos: pos })
    });
    aktionZeige(r.ok === true ? '🛸 Kolonisation gestartet → ' + sys + ':' + pos : '⚠️ ' + (r.grund || 'abgelehnt'), r.ok === true);
  } catch (e) { aktionZeige('⚠️ ' + e.message, false); }
});
$('#btn-aktionen-minen').addEventListener('click', async () => {
  try {
    const r = await api('/api/minenstatus');
    const ps = r.planeten || [];
    aktionZeige(ps.length ? ps.map(p => `${p.name}: ${p.aktiv ? '⚡ Defizit → ' + p.prozent + ' %' : '✓ Energie OK'}`).join(' · ') : 'Keine Minen gefunden.', true);
  } catch (e) { aktionZeige('⚠️ ' + e.message, false); }
});

/* ---------- Spieldaten-Update (Einstellungen) ---------- */
async function ladeUpdateStatus() {
  try {
    const s = await api('/api/update/status');
    const el = document.getElementById('daten-update-status');
    if (el) el.textContent = s.letztesUpdate
      ? 'Zuletzt aktualisiert: ' + new Date(s.letztesUpdate).toLocaleString('de-DE') + ' · ' + s.datenAnzahl + ' Dateien'
      : s.datenAnzahl + ' Dateien (Stand: Prozessstart)';
  } catch (e) { /* ignore */ }
}
const btnDatenUpdate = document.getElementById('btn-daten-update');
if (btnDatenUpdate) {
  btnDatenUpdate.addEventListener('click', async () => {
    btnDatenUpdate.disabled = true;
    document.getElementById('daten-update-status').textContent = '⏳ Lade frische Spieldaten…';
    try {
      const r = await api('/api/update', { method: 'POST' });
      document.getElementById('daten-update-status').textContent =
        '✅ ' + r.geladen + ' Dateien aktualisiert' + (r.fehlgeschlagen.length ? ' · ⚠ ' + r.fehlgeschlagen.length + ' offline' : '');
      melde('🔄 Spieldaten aktualisiert: ' + r.geladen + ' Dateien');
    } catch (e) {
      document.getElementById('daten-update-status').textContent = '⚠️ ' + e.message;
    }
    btnDatenUpdate.disabled = false;
    ladeUpdateStatus();
  });
}

/* ---------- Zentrale ---------- */
const RES_ICON = { metall: '🪨', kristall: '💎', tritium: '☄' };

/* Bedrohungs-Hilfe: Symbole + Banner für Planeten unter Angriff/Spionage */
function warnHtml(s, demo = false) {
  const uhr = ms => new Date(ms).toLocaleTimeString('de-DE', { hour12: false });
  const aus = !s.verbunden || !s.config?.savefluege || !s.bot || s.bot.gestoppt || s.bot.pausiert;
  const zeilen = [];
  for (const [pk, liste] of Object.entries(s.bedrohungen || {})) {
    for (const f of liste) {
      const spionage = f.zweck === 'spionage';
      const sek = Math.max(0, Math.ceil((f.ankunft - s.spielzeit) / 1000));
      const rest = `${Math.floor(sek / 60)}:${String(sek % 60).padStart(2, '0')} min`;
      const schiffe = Object.entries(f.schiffe || {}).filter(([, n]) => n > 0).map(([k, n]) => `${fmt(n)}× ${esc(k)}`).join(', ');
      const flug = s.notfallfluege?.find(x => x.planetKey === pk);
      let save = '';
      if (!spionage) {
        if (aus) save = '⚠ Notfall-Automatik inaktiv';
        else if (flug) save = '🛟 Saveflug unterwegs · Rückruf geplant ' + uhr(flug.rueckAbTs);
        else if (s.saveFehler?.[pk]) save = '⚠ ' + esc(s.saveFehler[pk]);
        else save = '🛟 Start geplant bis ' + uhr(f.ankunft - s.config.saveVorlaufSekunden * 1000);
      }
      zeilen.push(`<div class="warn-zeile"><b>${spionage ? '🕵️ SPIONAGE' : '🚨 ANGRIFF'} → ${esc(f.planet)} (${esc(pk)}) · in ${rest}</b>
        <div class="warn-details">Von ${esc(f.besitzer)} · Ankunft ${uhr(f.ankunft)}${schiffe ? ' · ' + schiffe : ''}${save ? '<br>' + save : ''}</div></div>`);
    }
  }
  for (const flug of s.notfallfluege || []) {
    if (s.bedrohungen?.[flug.planetKey]?.some(f => f.zweck === 'angriff')) continue;
    zeilen.push(`<div class="warn-zeile">🛟 Notfallflug ${esc(flug.planetKey)} · ${aus ? 'Automatik inaktiv' : flug.fehler ? 'Rückruf fehlgeschlagen' : 'Rückruf geplant ' + uhr(flug.rueckAbTs)}</div>`);
  }
  return (demo ? '<b>VORSCHAU · KEIN ECHTER ANGRIFF</b>' : '') + zeilen.join('');
}
function zeigeWarnungen(s) {
  const banner = $('#bedrohung-banner');
  const html = warnHtml(s);
  if (banner.innerHTML !== html) banner.innerHTML = html;
  banner.style.display = html ? '' : 'none';
}

function bedrohungInfo(s) {
  const bd = s.bedrohungen || {};
  const out = { jePlanet: {}, alle: [] };
  for (const pk in bd) {
    const listen = bd[pk] || [];
    out.jePlanet[pk] = listen.map(f => {
      const istSpionage = String(f.zweck || '').startsWith('spionage');
      return {
        symbol: istSpionage ? '🕵️' : '⚔️',
        klass: istSpionage ? 'spionage' : 'angriff',
        text: (istSpionage ? 'Spionage' : 'Angriff') + (f.besitzer ? ' von ' + f.besitzer : '') + (f.ankunft ? ' · Ankunft ' + new Date(f.ankunft).toLocaleTimeString('de-DE') : ''),
        schiffe: f.schiffe || {}
      };
    });
    for (const b of out.jePlanet[pk]) out.alle.push({ planet: pk, ...b });
  }
  return out;
}

async function ladeZentrale() {
  try {
    const konto = aktivesKontoId;
    const s = await api('/api/spielstand');
    if (konto && konto !== aktivesKontoId) return;
    window.kommandoZahlen?.(s);
    if (s.leer) { $('#planeten-raster').innerHTML = '<div class="panel">Noch kein Spielstand — bitte anmelden.</div>'; return; }
    /* Bedrohungs-Banner */
    const bed = bedrohungInfo(s);
    /* Planeten — Karten sind ANKLICKBAR (Auswahl für Schnellaktionen wie NPC-Raid).
       Auswahl liegt in zentraleAuswahl und überlebt den 5-s-Re-Render. */
    $('#planeten-raster').innerHTML = `<table class="daten planetentabelle"><thead><tr><th>Planet</th><th>Metall</th><th>Kristall</th><th>Tritium</th><th>Energie</th><th>Bauauftrag</th><th>Schiffe</th></tr></thead><tbody>` + s.planeten.map(p => {
      const e = p.energie;
      const faktorP = e ? Math.min(100, Math.round(e.faktor * 100)) : 100;
      const bedrohungen = bed.jePlanet[p.key] || [];
      const bedHtml = bedrohungen.map(b => `<span class="bedrohung-badge ${b.klass}" title="${esc(b.text)}">${b.symbol}</span>`).join('');
      const schiffe = Object.entries(p.schiffe || {}).filter(([, n]) => n > 0);
      const bau = p.bauauftrag, ende = bau?.fertigUm || bau?.fertig || bau?.ende;
      return `<tr class="${bedrohungen.length ? 'unter-angriff' : ''}${p.key === zentraleAuswahl ? ' ausgewaehlt' : ''}" data-planet="${esc(p.key)}" data-name="${esc(p.name)}">
        <td><button class="textlink" title="Als Start für Schnellaktionen wählen">${esc(p.name)}</button> ${bedHtml}
          <span class="planet-pos">${esc(p.key)}${p.key === s.aktiverPlanet ? ' ◆' : ''}${p.key === zentraleAuswahl ? ' <span class="planetauswahl-badge">★</span>' : ''}</span></td>
        ${['metall', 'kristall', 'tritium'].map(r => `<td>${fmt(p.resourcen[r])}</td>`).join('')}
        <td title="${e ? fmt(e.erzeugung) + ' / ' + fmt(e.verbrauch) : ''}">${e ? faktorP + ' %' : '–'}</td>
        <td>${bau ? esc(bau.key || bau.typ || bau.gebaeude || 'läuft') + (ende ? ' · ' + fmtZeit(ende) : '') : 'Frei'}</td>
        <td title="${esc(schiffe.map(([k,n]) => fmt(n) + '× ' + k).join(', '))}">${fmt(schiffe.reduce((sum, [,n]) => sum + n, 0))}</td>
      </tr>`;
    }).join('') + '</tbody></table>';
    syncRaidAuswahl();
    /* Labor */
    const fa = s.forschungsauftrag;
    $('#labor-status').innerHTML = fa
      ? `<span>🔬 Labor: <b>${esc(fa.key || JSON.stringify(fa))}</b>${fa.fertigUm ? ' · fertig ' + fmtZeit(fa.fertigUm) : ''}</span>`
      : '<span class="forschung-frei">🔬 Labor frei — Bot-Forschung möglich</span>';
  } catch (e) { /* ignore */ }
}

/* ---------- Log ---------- */
async function ladeLog(klar) {
  try {
    const j = await api('/api/log?seit=' + letzteLogId);
    if (klar && j.eintraege.length) $('#log-ausgabe').innerHTML = '';
    for (const e of j.eintraege) {
      letzteLogId = Math.max(letzteLogId, e.id);
      const d = document.createElement('div');
      d.className = 'e ' + e.level;
      d.innerHTML = '<span class="zeit">' + new Date(e.zeit).toLocaleTimeString('de-DE') + '</span>' + esc(e.msg);
      $('#log-ausgabe').appendChild(d);
      if (e.level === 'aktion' || e.level === 'fehler') melde(e.msg);
    }
    if (!$('#log-ausgabe').children.length) $('#log-ausgabe').innerHTML = '<div class="info">Noch keine Einträge.</div>';
    $('#log-ausgabe').scrollTop = $('#log-ausgabe').scrollHeight;
  } catch (e) { /* ignore */ }
}

/* ---------- Katalog (Auswahllisten für alle Spiel-Inhalte) ---------- */
let katalogCache = null;
async function katalogLade() {
  if (katalogCache) return katalogCache;
  try { katalogCache = await api('/api/katalog'); } catch (e) { return {}; }
  return katalogCache;
}

/* ---------- Config: Sektionen mit eigener Seitenleiste ---------- */
let configAktuell = null;
let configSection = 'system';

const CONFIG_SECTIONS = [
  { id: 'transport', icon: '🚚', titel: '🚚 Rohstofftransport', felder: [
    ['transport.aktiv', 'Automatisch liefern', 'bool'],
    ['strategie.bedarf', 'Liefermodus', 'select:bedarf'],
    ['transport.minuten', 'Abstand je Lieferplanet (Minuten)', 'number'],
    ['transport.minimum', 'Mindestladung gesamt', 'number'],
    ['transport.frachter', 'Max. Frachter je Flug', 'number'],
    ['transport.metall', 'Metall zurücklassen', 'number'],
    ['transport.kristall', 'Kristall zurücklassen', 'number'],
    ['transport.tritium', 'Tritium nach Flugkosten zurücklassen', 'number']
  ] },
  { id: 'angriff', icon: '⚔', titel: '⚔ Auto-Fight & Kampagne', felder: [] },
  { id: 'abfang', icon: '🎯', titel: '🎯 KI-Abfangsystem', felder: [
    ['kiAbfang', 'KI-Angreifer automatisch abfangen', 'bool'],
    ['strategie.synchron', 'Zweiten Angriff von einem anderen freigegebenen Planeten synchronisieren', 'bool'],
    ['kiAbfangSek', 'Ankunft nach KI-Rückkehr (3–120 Sekunden)', 'number']
  ] },
  { id: 'verteidigung', icon: '🛡', titel: '🛡 Verteidigung', felder: [
    ['autoVerteidigung', 'Auto-Verteidigung aktiv', 'bool'],
    ['verteidigungRegel.key', 'Verteidigungs-Typ', 'select:verteidigung'],
    ['verteidigungRegel.minimum', 'Minimum (Bestand)', 'number'],
    ['verteidigungRegel.ladung', 'Ladungsgröße pro Auftrag', 'number']
  ] },
  { id: 'schiffe', icon: '🚀', titel: '🚀 Schiffe & Sonden', felder: [
    ['autoSonden', 'Sonden-Nachschub aktiv (Werft frei)', 'bool'],
    ['sondenZiel', 'Sonden-Zielbestand', 'number'],
    ['sondenJeStartplanet', 'Ziel je freigegebenem Startplaneten statt gesamt', 'bool']
  ] },
  { id: 'minen', icon: '⚡', titel: '⚡ Minen & Energie', felder: [
    ['minenOptimierung', 'Minen-Optimierung (Defizit → Leistung runter)', 'bool'],
    ['autoKraftwerke', 'Kraftwerk vor Minenausbau bei fehlender Energie', 'bool']
  ] },
  { id: 'kolonisation', icon: '🛸', titel: '🛸 Kolonisation', felder: [
    ['kolonisation', 'Auto-Kolonisation (nächste freie Position)', 'bool']
  ] },
  { id: 'recycling', icon: '♻', titel: '♻ Recycling', felder: [
    ['autoRecyceln', 'Trümmerfelder automatisch sammeln', 'bool'],
    ['tf.typ','Schiffstyp','select:recycler'],
    ['tf.prioritaet','Zielauswahl','select:tf'],
    ['tf.minimum','Mindestgröße TF (Metall + Kristall)','number'],
    ['tf.netto','Mindestgewinn nach Tritium','number'],
    ['tf.reserve','Tritium am Start zurückhalten','number'],
    ['tf.radius','Max. Entfernung (0 = unbegrenzt)','number'],
    ['tf.parallel','Max. gleichzeitige Sammelflüge','number'],
    ['tf.pause','Zielpause nach Ankunft (Min.)','number'],
    ['recyclerAnzahl', 'Max. Recycler pro Flug', 'number'],
    ['recyclerMaxMinuten', 'Max. Hinflug (1–360 Min.)', 'number'],
    ['strategie.recycling','Recycler zu bestätigten Bot-Angriffen schicken','bool'],
    ['strategie.nachlauf','Ankunft nach Einschlag (3–600 Sekunden)','number']
  ] },
  { id: 'handel', icon: '💹', titel: '💹 Handelsposten', felder: [
    ['autoVerkauf', 'Auto-Verkauf (Überschuss über Schwelle)', 'bool'],
    ['verkaufSchwelle.metall', 'Verkaufsschwelle Metall', 'number'],
    ['verkaufSchwelle.kristall', 'Verkaufsschwelle Kristall', 'number'],
    ['verkaufSchwelle.tritium', 'Verkaufsschwelle Tritium', 'number'],
    ['autoKauf', 'Auto-Kauf (Bestand unter Schwelle)', 'bool'],
    ['kaufSchwelle.metall', 'Kaufschwelle Metall', 'number'],
    ['kaufSchwelle.kristall', 'Kaufschwelle Kristall', 'number'],
    ['kaufSchwelle.tritium', 'Kaufschwelle Tritium', 'number']
  ] },
  { id: 'savefluege', icon: '🚨', titel: '🚨 Saveflüge', felder: [
    ['savefluege', 'Saveflüge bei Bedrohung und Sammel-Saveflug nach Zeitplan', 'bool'],
    ['strategie.schutz','Notfallstrategie','select:schutz'],
    ['strategie.station','Ausweichplanet für Stationierung','select:station'],
    ['saveVorlaufSekunden', 'Spätestens so viele Sekunden vor dem Einschlag starten (1–3600)', 'number'],
    ['saveRueckrufMinuten', 'Rückruf nach dem Einschlag in Minuten (0–1440)', 'number'],
    ['saveflugStufen', 'Geschwindigkeiten bei Bedrohung in % (kommagetrennt)', 'liste']
  ] },
  { id: 'zugang', icon: '🔐', titel: '🔐 Zugangsdaten', sonder: 'zugang', felder: [] },
  { id: 'system', icon: '⚙', titel: '⚙ System', felder: [
    ['intervallSekunden', 'Laufintervall (Sekunden)', 'number'],
    ['autoStart', 'Bot automatisch starten (nach Login)', 'bool']
  ] }
];

function holePfad(obj, pfad) { return pfad.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
function setzePfad(obj, pfad, wert) {
  const teile = pfad.split('.');
  let ziel = obj;
  for (let i = 0; i < teile.length - 1; i++) {
    if (!ziel[teile[i]] || typeof ziel[teile[i]] !== 'object') ziel[teile[i]] = {};
    ziel = ziel[teile[i]];
  }
  ziel[teile[teile.length - 1]] = wert;
}

async function ladeConfig() {
  const bereich = configSection;
  $('#btn-config-speichern').disabled = true;
  $('#config-formular').replaceChildren();
  $('#config-zusatz').textContent='Lade Einstellungen …';
  $('#spiel-posten').hidden = true;
  $('#zugang-hinweis').hidden = true;
  try {
    if (!aktivesKontoId) await ladeKontenUI();
    const konto = aktivesKontoId;
    const cfg = await api('/api/config');
    await katalogLade();
    if (konto !== aktivesKontoId || bereich !== configSection) return;
    configAktuell = cfg;
    zeigeConfigSection(bereich);
    $('#btn-config-speichern').disabled = false;
  } catch (e) { $('#config-zusatz').textContent=e.message; }
}

function feldHtml(k, label, typ, wert) {
  const wertStr = Array.isArray(wert) ? wert.join(', ') : (wert != null ? String(wert) : '');
  if (typ === 'bool') {
    return `<label>${label}<select data-k="${k}"><option value="true"${wert ? ' selected' : ''}>Ja</option><option value="false"${!wert ? ' selected' : ''}>Nein</option></select></label>`;
  }
  if (['select:bedarf','select:schutz','select:station','select:tf','select:recycler'].includes(typ)) {
    const optionen = typ==='select:tf' ? {stunde:'Netto pro Stunde',netto:'Größter Nettogewinn',zeit:'Kürzester Hinflug'} :
      typ==='select:recycler' ? {auto:'Beste Wahl je Flug',recycler:'Nur Recycler',megarecycler:'Nur Megarecycler'} :
      typ==='select:bedarf' ? {aus:'Überschüsse liefern',auto:'Bau vor Forschung',bau:'Nur Bau',forschung:'Nur Forschung'} :
      typ==='select:schutz' ? {save:'Notfall-Saveflug',simulation:'Verteidigung simulieren, sonst retten',station:'Stationieren, sonst Saveflug'} :
      {'':'Keine Stationierung',...(wert ? {[wert]:wert} : {})};
    return `<label>${label}<select data-k="${k}">${Object.entries(optionen).map(([v,t])=>`<option value="${esc(v)}"${v===wert?' selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  if (typ === 'select:kampf') {
    const modi = { auto: 'Automatisch · NPC / KI', npc: 'Nur NPC · Position 4', ki: 'Nur KI · Spionage + Simulation', spieler: 'Nur ausgewählte Spieler' };
    return `<label>${label}<select data-k="${k}">${Object.entries(modi).map(([v, text]) => `<option value="${v}"${v === wert ? ' selected' : ''}>${text}</option>`).join('')}</select></label>`;
  }
  if (typ === 'select:verteidigung') {
    const opt = Object.entries((katalogCache || {}).verteidigung || {});
    return `<label>${label}<select data-k="${k}">${opt.map(([kk, v]) => `<option value="${kk}"${kk === wert ? ' selected' : ''}>${esc(v.name || kk)}</option>`).join('')}</select></label>`;
  }
  const art = typ === 'liste' || typ === 'keys' ? typ : (typ === 'number' ? 'number' : 'text');
  const extra = art === 'keys' ? ' data-art="keys"' : (art === 'liste' ? ' data-art="liste"' : '');
  return `<label>${label}<input type="${art === 'number' ? 'number' : 'text'}" data-k="${k}"${extra} value="${esc(wertStr)}"></label>`;
}

async function ladeSpielerziele(box,inaktiv=false) {
  const konto = aktivesKontoId;
  box.textContent = 'Lade Spielerplaneten …';
  try {
    const j = await api('/api/spielerziele');
    if (!box.isConnected || konto !== aktivesKontoId || j.konto !== konto) return;
    const bisher = configAktuell[inaktiv?'inaktiveZiele':'spielerZiele'] || [];
    j.ziele=j.ziele.filter(z=>!!z.inaktiv===inaktiv);
    box.innerHTML = `<b>${inaktiv?'Inaktive Spieler (i) · '+j.ziele.length+' Planeten':'Spielerziele'}</b> · <span class="ziel-anzahl"></span>
      <p>Nur angekreuzte Planeten werden gescannt. Ein Besitzerwechsel sperrt das Ziel. Ohne Auswahl startet kein Flug.</p>
      <input type="search" aria-label="Spieler oder Koordinate" placeholder="Spieler, Planet oder Koordinate suchen …">
      <div class="spieler-auswahl"></div>`;
    const liste = box.querySelector('.spieler-auswahl');
    const gewaehlt = z => bisher.some(b => b.key === z.key && b.besitzer === z.besitzer);
    liste.innerHTML = j.ziele.sort((a,b) => Number(gewaehlt(b))-Number(gewaehlt(a))).map(z =>
      `<label><input type="checkbox" data-ziel="${esc(z.key)}" data-besitzer="${esc(z.besitzer)}" ${gewaehlt(z) ? 'checked' : ''}>
        <span>${esc(z.name)} · ${esc(z.key)} ${esc(z.planet)}</span></label>`).join('') || 'Keine Spielerziele verfügbar.';
    const anzahl = () => liste.querySelectorAll('input:checked').length;
    const zaehle = () => { box.querySelector('.ziel-anzahl').textContent = `${anzahl()} ausgewählt`; };
    if (anzahl() < bisher.length) box.insertAdjacentHTML('beforeend', '<p>Veraltete Ziele werden beim Speichern entfernt.</p>');
    liste.onchange = zaehle;
    zaehle();
    box.querySelector('[type=search]').oninput = e => {
      const suche = e.target.value.trim().toLowerCase();
      liste.querySelectorAll('label').forEach(l => { l.hidden = !l.textContent.toLowerCase().includes(suche); });
    };
    box.dataset.konto = konto;
  } catch (e) { box.textContent = e.message; }
}

function zeigeKampfFormular(f) {
  const schema = katalogCache?.kampfFelder;
  if (!schema) {
    f.textContent = 'Kampfeinstellungen nicht geladen. Bitte neu laden.';
    return;
  }
  const feld = (k, label, typ = 'bool') => feldHtml(k, label, typ, holePfad(configAktuell, k));
  const gruppe = (titel, info = '') => `<div class="kampf-gruppe"><b>${titel}</b> ${info}</div>`;
  const zahl = (k, [name, min, max, vorgabe] = schema[k]) => {
    const optional = vorgabe === null;
    return `<label>${esc(name)}<input type="number" min="${min}" max="${max}" step="1" data-k="${k}"
      ${optional ? 'placeholder="Kein Limit" data-optional="1"' : 'required'}
      value="${esc(String(holePfad(configAktuell, k) ?? ''))}"><small>${fmt(min)} – ${fmt(max)}</small></label>`;
  };
  const zahlen = (...keys) => keys.map(k => zahl(k)).join('');
  const typen = Object.entries(katalogCache.schiffe).filter(([, d]) => d.angriffErlaubt);
  f.innerHTML = gruppe('Zielauswahl', 'Startplaneten, Umkreis, Priorität und Abstände unter Angriffsplan festlegen.') +
    feld('angreifen', 'Auto-Fight aktiv') + feld('autoFightModus', 'Modus', 'select:kampf') +
    feld('strategie.farmer','Ziele nach Ertrag und geschätzter Lagerfüllung priorisieren') +
    '<div class="kampf-gruppe" id="spieler-ziele" hidden></div>' +
    zahlen('kiAbPunkte', 'flotteReserve') +
    zahl('maxFlugzeitSekunden', ['Max. Hinflug (Sek., bis 360 Min.)', 1, 21600]) +
    gruppe('Inaktive Spieler (i)','Zusätzlich im KI- und Spielermodus. Nur bei bestätigter Inaktivität und frischem Bericht. Metall + Kristall + Tritium vor Ort; Gewinn- und Simulationsgrenzen gelten zusätzlich.') +
    zahl('inaktivMinimum',['Mindestbestand an Rohstoffen',1,1e12]) +
    '<div class="kampf-gruppe" id="inaktive-ziele"></div>' +
    gruppe('KI & Spieler · Aufklärung', 'Im Testmodus fliegen echte Sonden, aber keine Angriffsflotten.') +
    feld('kiNurTest', 'Nur scannen und simulieren') +
    zahl('sondenProZiel', ['Sonden pro Ziel', 1, 9999]) +
    zahlen('kiBerichtMin', 'kiScanMin', 'kiPuffer') +
    gruppe('KI & Spieler · Kampfentscheidung', 'Alle Grenzen müssen erfüllt sein. RS = Ressourcen. Der Nettogewinn berücksichtigt Verluste und Flugkosten.') +
    zahlen('kiSieg', 'kiLaeufe', 'kiNetto', 'kiVerlust', 'kiTritium', 'kiReserve', 'kiAnzahl', 'kiParallel') +
    gruppe('KI · Frachter & Trümmerfeld-Angriffe','Nur KI-Ziele. Der Testmodus startet nur Aufklärung. Die Flotte wird inklusive Frachtern simuliert. Flugfenster und Reserven bleiben bindend.') +
    feld('kiOperation','Frachter mitführen und Gesamtbilanz prüfen') +
    feld('kiProMinute','Gewinn pro Flugminute bevorzugen') +
    feld('kiNachschub','Fehlende mittlere Frachter anfordern (nur mit freigegebener Verlegung oder Nachbau)') +
    zahlen('kiFrachtMin','kiFrachtMax','kiFrachtReserve','kiDeckung','kiFrachtPuffer','kiWertverlust') +
    feld('kiTf','TF einrechnen · nur mit bestätigtem Recycler-Vorflug') +
    feld('kiTfAndere','Weitere freigegebene Recycler-Startplaneten') +
    feld('kiKontrolle','Kontrollsonde vor Einschlag und Rückruf bei Gefahr') +
    zahlen('kiTfSieg','kiTfNetto','kiTfAbzug','kiTfDeckung','kiTfNachlauf') +
    '<div class="kampf-gruppe" id="ki-bilanz" role="status"></div>' +
    gruppe('KI & Spieler · Schiffslimits pro Angriff', 'Leer = verfügbarer Bestand, 0 = ausgeschlossen. Die Simulation wählt den Mix.') +
    typen.map(([k, d]) => zahl('kiLimits.' + k, [d.name, 0, 100000, null])).join('') +
    gruppe('NPC & Kampagne', 'NPC-Angriffe sind ab 35.000 Punkten gesperrt. Die separate NPC-Spionage ist unabhängig von Auto-Fight.') +
    feld('spionage', 'Separate NPC-Spionage') + zahl('maxPunkte', ['NPC bis einschließlich Punkte', 0, 35000]) +
    feld('raid.kapitulation', 'Kapitulationsangebot vorschlagen') +
    gruppe('Start ohne Angriffsplan', 'Nur wenn kein einziger Planeintrag existiert. Deaktivierte Einträge zählen mit.') +
    feld('angriffsPlanet', 'Startplanet (Name oder Schlüssel)', 'text') +
    zahl('angriffsSchiffe.grosser_frachter', ['NPC: Mittlere Frachter', 1, 100000]) + zahlen('kiRadius', 'kiPause');
  const status = $('#config-status');
  const modus = f.querySelector('[data-k="autoFightModus"]'), box = $('#spieler-ziele');
  modus.onchange = () => {
    box.hidden = modus.value !== 'spieler';
    if (!box.hidden && !box.dataset.konto) ladeSpielerziele(box);
  };
  modus.onchange();
  ladeSpielerziele($('#inaktive-ziele'),true);
  f.oninput = () => { status.textContent = 'Änderungen noch nicht gespeichert'; };
}

function tfAuswahl(box) {
  const alle=box.querySelector('#tf-alle').checked;
  return {alle,starts:alle?[]:[...box.querySelectorAll('[data-start]:checked')].map(el=>el.value)};
}

async function recyclingForm(f) {
  const konto=aktivesKontoId;
  const grenzen={'tf.minimum':[1,1e12],'tf.netto':[1,1e12],'tf.reserve':[0,1e12],
    'tf.radius':[0,1000],'tf.parallel':[1,100],'tf.pause':[1,1440],
    recyclerAnzahl:[1,100000],recyclerMaxMinuten:[1,360],'strategie.nachlauf':[3,600]};
  for (const [k,[min,max]] of Object.entries(grenzen))
    Object.assign(f.querySelector(`[data-k="${k}"]`),{min,max,required:true});
  const gruppe=(key,text)=>f.querySelector(`[data-k="${key}"]`).parentElement
    .insertAdjacentHTML('beforebegin',`<div class="kampf-gruppe">${text}</div>`);
  gruppe('autoRecyceln','<b>Freie Trümmerfelder</b> Die Automatik vergleicht Recycler, Megarecycler und gemischte Flotten. <button type="button" class="textlink" data-zu="bergung">Recycler-Manager</button> · <button type="button" class="textlink" data-zu="tf-discord">Discord · TF Top 20</button>');
  gruppe('recyclerAnzahl','<b>Gemeinsame Grenzen</b> Gelten auch für Kampf-Recycling. Das globale Fluglimit hat Vorrang.');
  gruppe('strategie.recycling','<b>Kampf-Recycling</b> Separater Schalter für geplante Ankünfte nach eigenen Bot-Angriffen. Startorte laut Angriffsplan.');
  $('#config-zusatz').innerHTML='<div id="tf-plan">Lade Trümmerfelder …</div>';
  const box=$('#tf-plan');
  const aktuell=()=>box.isConnected && konto===aktivesKontoId;
  try {
    const j=await api('/api/recycling');
    if (!aktuell() || j.konto!==konto) return;
    box.innerHTML=`<h4>Startplaneten für freie Trümmerfelder</h4>
      <label class="check-zeile"><input type="checkbox" id="tf-alle">Alle eigenen Planeten, auch neue Kolonien</label>
      <div class="spieler-auswahl">${j.starts.map(p=>`<label><input type="checkbox" data-start value="${esc(p.key)}"${configAktuell.tf.starts.includes(p.key)?' checked':''}>
        ${esc(p.name)} · ${fmt(p.recycler)} Recycler · ${fmt(p.megarecycler)} Mega</label>`).join('')}</div>
      <div class="steuerleiste"><button type="button" class="knopf" id="tf-vorschau">Vorschau berechnen</button>
      <span class="klein-text">Prüft die Eingaben ohne Speichern oder Flugauftrag.</span></div>
      <div id="tf-liste" aria-live="polite"></div>
      <p class="hinweis-text">Schätzung: mögliche Ladung minus Tritium für Hin- und Rückflug. Andere Flotten können das Feld vorher leeren. Lieferungen und Schutzflüge haben Vorrang. Die Parallelgrenze zählt auch manuelle Recycler und Rückflüge mit.</p>`;
    box.dataset.konto=konto;
    const alle=$('#tf-alle'), liste=$('#tf-liste');
    alle.checked=configAktuell.tf.alle;
    alle.onchange=()=>box.querySelectorAll('[data-start]').forEach(el=>{el.disabled=alle.checked;});
    alle.onchange();
    const render=p=>{
      liste.innerHTML=`<p><b>${esc(p.text)}</b> · ${p.anzahl} von ${p.felder} Feldern geeignet${p.stand?' · Stand '+fmtZeit(p.stand):''}</p>`+
        (p.ziele.length?`<div class="matrix"><table class="daten"><thead><tr><th>Start</th><th>Ziel</th><th>Metall / Kristall</th><th>Flotte</th><th>Hinflug</th><th>Ladung</th><th>Tritium</th><th>Netto</th><th>Netto/h</th></tr></thead>
        <tbody>${p.ziele.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.key)}</td><td>${fmt(x.metall)} / ${fmt(x.kristall)}</td>
          <td>${Object.entries(x.schiffe).map(([k,n])=>`${n} × ${k==='megarecycler'?'Megarecycler':'Recycler'}`).join(' + ')}</td><td>${Math.ceil(x.sekunden/60)} min</td>
          <td>${fmt(x.ladung)}</td><td>${fmt(x.tritium)}</td><td>${fmt(x.netto)}</td><td>${fmt(x.stunde)}</td></tr>`).join('')}</tbody></table></div>`:'')+
        (Object.keys(p.gruende).length?`<p class="klein-text">Ausgeschlossene Felder oder Flugvarianten: ${Object.entries(p.gruende).map(([k,n])=>`${esc(k)} (${n})`).join(' · ')}</p>`:'')+
        (p.letzter?`<p>Letzter Versuch · ${fmtZeit(p.letzter.zeit)} · ${esc(p.letzter.text)}</p>`:'');
    };
    render(j);
    let version=0;
    f.oninput=box.oninput=()=>{version++;liste.textContent='Eingaben geändert – Vorschau neu berechnen.';};
    $('#tf-vorschau').onclick=async()=>{
      if (!aktuell() || !f.reportValidity()) return;
      const v=++version;
      const entwurf={tf:tfAuswahl(box)};
      for (const el of f.querySelectorAll('[data-k]')) {
        const k=el.dataset.k;
        if (!k.startsWith('strategie.')) setzePfad(entwurf,k,el.type==='number'?el.valueAsNumber:k==='autoRecyceln'?el.value==='true':el.value);
      }
      liste.textContent='Prüfe Routen …';
      try {
        const p=await api('/api/recycling',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(entwurf)});
        if (aktuell() && v===version && p.konto===konto) render(p);
      } catch(e) { if (v===version) liste.textContent=e.message; }
    };
  } catch(e) { box.textContent=e.message; }
}

async function transportForm(box) {
  const konto = aktivesKontoId;
  box.textContent = 'Lade eigene Planeten …';
  try {
    const { planeten, bedarf } = await api('/api/strategie');
    if (!box.isConnected || konto !== aktivesKontoId) return;
    const c = configAktuell.transport;
    const text = p => `${esc(p.name)} · ${esc(p.key)}`;
    box.innerHTML = `<label>Ausbauziel <select id="transport-ziel"><option value="">Zielplanet wählen</option>${planeten.map(p =>
      `<option value="${esc(p.key)}"${p.key === c.ziel ? ' selected' : ''}>${text(p)}</option>`).join('')}</select></label>
      <h4>Lieferplaneten</h4><div class="spieler-auswahl">${planeten.map(p =>
        `<label><input type="checkbox" value="${esc(p.key)}"${c.quellen.includes(p.key) ? ' checked' : ''}> ${text(p)}</label>`).join('')}</div>
      <p class="hinweis-text">Pro Lauf höchstens eine Lieferung. Bei Bedarfssteuerung zählen anfliegende Rohstoffe mit. Die Restlieferung darf kleiner als die Mindestladung sein. Forschung startet am Zielplaneten.</p>
      ${bedarf?.key?`<p>${esc(bedarf.key)} · Fehlmenge nach Anflügen: ${['metall','kristall','tritium'].map(k=>`${fmt(bedarf.fehlt[k])} ${k}`).join(' · ')}</p>`:''}
      <h4>Letzte Transportprüfung</h4><div id="transport-stand"></div>`;
    const ziel = $('#transport-ziel');
    ziel.onchange = () => box.querySelectorAll('input').forEach(el => {
      el.disabled = el.value === ziel.value;
      if (el.disabled) el.checked = false;
    });
    ziel.onchange();
    box.dataset.konto = konto;
    zeigeTransportStand(window._status);
  } catch { box.textContent = 'Keine Planeten verfügbar. Bitte Verbindung prüfen.'; }
}

function zeigeTransportStand(s) {
  const box = $('#transport-stand');
  if (!box || !s || $('#transport-plan')?.dataset.konto !== aktivesKontoId) return;
  if (!s.config?.transport?.aktiv) { box.textContent = 'Transport ausgeschaltet'; return; }
  const zeilen = (s.transportStand || []).map(e => `<tr><td>${esc(e.name)}</td><td>${esc(e.text)}</td></tr>`);
  const pause = !s.verbunden ? 'Keine Verbindung' : !s.bot || s.bot.gestoppt || s.bot.pausiert ? 'Bot inaktiv' : '';
  box.innerHTML = (pause ? `<p>${pause}</p>` : '') + (zeilen.length ?
    `<div class="matrix"><table class="daten"><tbody>${zeilen.join('')}</tbody></table></div>` : 'Warte auf den nächsten Bot-Lauf …') +
    (s.transportStatus ? `<p>Letzter Startversuch: ${esc(s.transportStatus)}</p>` : '');
}

function zeigeConfigSection(id) {
  const s = CONFIG_SECTIONS.find(x => x.id === id) || CONFIG_SECTIONS[0];
  if (!configAktuell) return;
  $('#btn-config-speichern').hidden = id === 'zugang';
  $('#zugang-hinweis').hidden = id !== 'zugang';
  if (id === 'handel') ladeHandelskurse();
  const f = $('#config-formular');
  f.oninput = null;
  f.classList.toggle('kampf-form', s.id === 'angriff');
  $('#config-status').textContent = '';
  $('#config-zusatz').innerHTML = '';
  f.innerHTML = s.felder.map(([k, label, typ]) => feldHtml(k, label, typ, holePfad(configAktuell, k))).join('');
  f.dataset.laden = '1';
  if (s.id==='recycling') recyclingForm(f);
  if (s.id === 'transport') {
    $('#config-zusatz').innerHTML = '<div id="transport-plan"></div>';
    transportForm($('#transport-plan'));
  }
  if (s.id === 'angriff') {
    zeigeKampfFormular(f);
  }
  if (s.id === 'abfang') {
    const abstand = f.querySelector('[data-k="kiAbfangSek"]');
    Object.assign(abstand, { min: 3, max: 120, step: 1, required: true });
    $('#config-zusatz').innerHTML = `<p id="abfang-beispiel"></p>
      <p class="hinweis-text">Nur bei aktivem Auto-Fight im KI-Modus. Der Bot berechnet die Rückkehr aus dem Hinflug und kann bereits vor dem Einschlag starten. Er berücksichtigt die Rückkehrer in der Kampfsimulation. Der Notfall-Saveflug hat Vorrang.</p>
      <p>Gemeinsame Kampfregeln: ${Number(configAktuell.sondenProZiel)} Sonden pro Ziel · mindestens ${Number(configAktuell.kiSieg)} % Siege · Testmodus ${configAktuell.kiNurTest ? 'an' : 'aus'}</p>
      <div class="steuerleiste"><button type="button" class="textlink" data-zu="@angriff">Kampfregeln ändern</button>
      <button type="button" class="textlink" data-zu="schutz">Abfangpläne im Defender</button></div>`;
    abstand.oninput = () => {
      const zeit = new Date(2000, 0, 1, 18, 30, abstand.valueAsNumber);
      $('#abfang-beispiel').textContent = abstand.validity.valid
        ? `Beispiel: Rückkehr der KI um 18:30:00 Uhr → geplante Ankunft um ${zeit.toLocaleTimeString('de-DE')} Uhr.`
        : 'Bitte 3 bis 120 ganze Sekunden eingeben.';
    };
    abstand.oninput();
  }
  if (s.id === 'schiffe') {
    Object.assign(f.querySelector('[data-k="sondenZiel"]'), { min: 1, max: 100000, required: true });
    $('#config-zusatz').innerHTML = '<p class="hinweis-text">Nein: Alle Planeten zählen gemeinsam. Ja: Jede im Farming freigegebene Werft baut für ihren eigenen Startplaneten nach. Ohne Planeinträge zählt der eingestellte Angriffsplanet.</p><p id="sonden-stand"></p>';
    zeigeSondenStand(window._status);
  }
  if (s.sonder === 'zugang') zeigeZugangZusatz();
  if (s.id === 'savefluege') {
    const station = f.querySelector('[data-k="strategie.station"]');
    const konto = aktivesKontoId;
    api('/api/spielstand').then(j=>{
      if (!station.isConnected || konto!==aktivesKontoId || !j.planeten) return;
      const wert = station.value;
      station.replaceChildren(new Option('Keine Stationierung',''),...j.planeten.map(p=>new Option(`${p.name} · ${p.key}`,p.key)));
      station.value=wert;
    }).catch(()=>{});
    const vor = f.querySelector('[data-k="saveVorlaufSekunden"]');
    const nach = f.querySelector('[data-k="saveRueckrufMinuten"]');
    Object.assign(vor, { min: 1, max: 3600, required: true });
    Object.assign(nach, { min: 0, max: 1440, required: true });
    $('#config-zusatz').innerHTML = `<p class="hinweis-text">Bei Stationierung bleiben Schiffe am Ausweichplaneten. Im Simulationsmodus wird nur bei aktuellen Gegnerdaten und 100 verlustfreien Siegen verteidigt.</p>
      <p class="klein-text">Der Bot beginnt den Start 3 Sekunden früher. Der Rückruf leitet die Umkehr ein. Die Rückreise dauert so lange wie der bisherige Hinflug. Bei nahen Angriffswellen verschiebt sich der Rückruf.</p>
      <h3>Warnung auf allen Seiten</h3><div id="warn-demo" class="bedrohung-banner"></div><p id="warn-zeiten" class="klein-text"></p>`;
    const vorschau = () => {
      const ankunft = new Date().setHours(22, 0, 0, 0);
      const start = ankunft - Number(vor.value) * 1000;
      const umkehr = ankunft + Number(nach.value) * 60000;
      const uhr = ms => new Date(ms).toLocaleTimeString('de-DE');
      $('#warn-demo').innerHTML = warnHtml({ spielzeit: ankunft - 102000, verbunden: true, bot: {},
        config: { savefluege: true, saveVorlaufSekunden: Number(vor.value) },
        bedrohungen: { 'sys_3_1:1': [{ planet: 'Gamma', besitzer: 'Beispielgegner', zweck: 'angriff', ankunft, schiffe: { zerstoerer: 12 } }] }
      }, true);
      $('#warn-zeiten').textContent = `Beispiel: Start um ${uhr(start - 3000)} · Rückruf um ${uhr(umkehr)} · zu Hause ca. ${uhr(2 * umkehr - start + 3000)} Uhr.`;
    };
    vor.oninput = nach.oninput = vorschau;
    vorschau();
  }
}

function leseConfigFormular() {
  $$('#config-formular [data-k]').forEach(el => {
    let roh;
    if (el.dataset.optional && el.value === '') {
      if (el.dataset.k.startsWith('kiLimits.')) delete configAktuell.kiLimits[el.dataset.k.split('.')[1]];
      else setzePfad(configAktuell, el.dataset.k, null);
      return;
    }
    if (el.tagName === 'SELECT') roh = el.value === 'true' ? true : (el.value === 'false' ? false : el.value);
    else if (el.type === 'number') roh = Number(el.value);
    else roh = el.value;
    if (el.dataset.art === 'liste' || el.dataset.art === 'keys') {
      roh = String(roh).split(',').map(t => t.trim()).filter(Boolean);
    }
    setzePfad(configAktuell, el.dataset.k, roh);
  });
}

/* --- Sonder: Zugangsdaten --- */
async function zeigeZugangZusatz() {
  const konto=aktivesKontoId;
  let z = {};
  try { z = await api('/api/zugang'); } catch (e) { /* ignore */ }
  if (konto!==aktivesKontoId || configSection!=='zugang') return;
  $('#config-zusatz').innerHTML = `
    <div class="feld" style="margin-top:10px"><label>Rufzeichen (Spielername)<input type="text" id="zugang-name" value="${esc(z.name || '')}" autocomplete="username"></label></div>
    <div class="feld"><label>Passwort <span class="klein-text">(nur zum Login — wird nie angezeigt)</span>
      <input type="password" id="zugang-passwort" autocomplete="current-password" placeholder="${z.hatPasswort ? '•••• (gespeichert — leer lassen behält es)' : 'eingeben…'}"></label></div>
    <label class="check-zeile"><input type="checkbox" id="zugang-speichern"${z.speichern ? ' checked' : ''}> Zugangsdaten lokal speichern (Klartext in config.json auf dieser Maschine — nur wenn du das willst)</label>
    <div id="zugang-status" class="klein-text" style="margin-top:6px">${z.angemeldet ? '✅ Derzeit angemeldet' : '⚪ Derzeit nicht angemeldet'}</div>
    <div class="steuerleiste" style="margin-top:10px">
      <button type="button" id="btn-zugang-speichern" class="knopf knopf-geistig">💾 Zugangsdaten speichern</button>
      <button type="button" id="btn-zugang-login" class="knopf knopf-cyan">🔐 Jetzt anmelden</button>
    </div>`;
  $('#btn-zugang-speichern').addEventListener('click', async () => {
    const body = {
      name: $('#zugang-name').value.trim(),
      speichern: $('#zugang-speichern').checked
    };
    const p = $('#zugang-passwort').value;
    if (p) body.passwort = p;
    try {
      await api('/api/zugang', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      $('#zugang-passwort').value = '';
      $('#zugang-status').textContent = '💾 Gespeichert' + (body.speichern ? ' (inkl. Passwort, Klartext lokal)' : ' (nur Name)');
      melde('🔐 Zugangsdaten gespeichert');
    } catch (e) { $('#zugang-status').textContent = '⚠️ ' + e.message; }
  });
  $('#btn-zugang-login').addEventListener('click', async () => {
    const name = $('#zugang-name').value.trim();
    const passwort = $('#zugang-passwort').value;
    if (!name || (!passwort && !z.hatPasswort)) { $('#zugang-status').textContent = '⚠️ Name + Passwort nötig'; return; }
    $('#zugang-status').textContent = '⏳ Verbinde…';
    try {
      await api('/api/konten', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, passwort, speichern: $('#zugang-speichern').checked }) });
      $('#zugang-passwort').value = '';
      $('#zugang-status').textContent = '✅ Angemeldet als ' + name;
      melde('🔗 Verbunden als ' + name);
      await ladeKontenUI();
      ladeStatus();
    } catch (e) { $('#zugang-status').textContent = '⚠️ ' + e.message; }
  });
}

$('#btn-config-speichern').addEventListener('click', async () => {
  const konto=aktivesKontoId, formular=configAktuell;
  if (!$('#config-formular').reportValidity()) return;
  leseConfigFormular();
  const c = JSON.parse(JSON.stringify(configAktuell));
  if (configSection==='recycling') {
    const box=$('#tf-plan');
    if (box?.dataset.konto!==aktivesKontoId) {
      $('#config-status').textContent='Startplaneten bitte neu laden.';
      return;
    }
    Object.assign(c.tf,tfAuswahl(box));
  }
  delete c.zugang;                      /* Zugangsdaten laufen über /api/zugang */
  delete c.forschungsZiele;             /* nur im Forschungsplan bearbeitbar */
  delete c.spielerZiele;
  delete c.inaktiveZiele;
  {
    const keys = new Set($$('#config-formular [data-k]').map(el => el.dataset.k.split('.')[0]));
    for (const k of Object.keys(c)) if (!keys.has(k)) delete c[k];
    if (keys.has('strategie')) {
      c.modulOptionen = Object.fromEntries($$('#config-formular [data-k^="strategie."]').map(el=>{
        const k=el.dataset.k.split('.')[1];
        return [k,c.strategie[k]];
      }));
      delete c.strategie;
    }
    if (configSection === 'transport') {
      if ($('#transport-plan')?.dataset.konto !== aktivesKontoId) {
        $('#config-status').textContent = 'Planeten bitte neu laden.';
        return;
      }
      c.transport.ziel = $('#transport-ziel').value;
      c.transport.quellen = $$('#transport-plan input:checked').map(el => el.value);
    }
    if (c.autoFightModus === 'spieler') {
      if ($('#spieler-ziele')?.dataset.konto !== aktivesKontoId) {
        $('#config-status').textContent = 'Spielerliste fehlt – bitte neu laden.';
        return;
      }
      c.spielerZiele = $$('#spieler-ziele input[data-ziel]:checked').map(el => ({ key: el.dataset.ziel, besitzer: el.dataset.besitzer }));
    }
    if (configSection==='angriff' && $('#inaktive-ziele')?.dataset.konto===konto) {
      c.inaktiveZiele=$$('#inaktive-ziele input[data-ziel]:checked').map(el=>({key:el.dataset.ziel,besitzer:el.dataset.besitzer}));
    }
  }
  try {
    await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
    if (konto!==aktivesKontoId || formular!==configAktuell) return;
    if (c.spielerZiele) configAktuell.spielerZiele = c.spielerZiele;
    if (c.transport) configAktuell.transport = c.transport;
    if (c.tf && configSection==='recycling' && $('#tf-plan')?.dataset.konto===aktivesKontoId) {
      configAktuell.tf=c.tf;
      $('#tf-vorschau').click();
    }
    $('#config-status').textContent = '✅ Gespeichert ' + new Date().toLocaleTimeString('de-DE');
    melde('💾 Konfiguration gespeichert');
  } catch (e) { $('#config-status').textContent = '⚠️ ' + e.message; }
});

function zeigeSondenStand(s) {
  const el = $('#sonden-stand');
  if (!el) return;
  const info = s?.sondenStatus;
  el.textContent = !s?.config?.autoSonden ? 'Automatischer Nachschub aus.' : info
    ? `${info.bereich || 'Werftcheck'}: ${info.amBoden} vor Ort + ${info.unterwegs} im Flug + ${info.bestellt} bestellt${info.werften.length ? ' (' + info.werften.join(', ') + ')' : ''} · Ziel ${info.ziel} · ${info.text}`
    : 'Noch kein automatischer Werftcheck.';
}

async function ladeHandelskurse() {
  const konto=aktivesKontoId;
  try {
    const [s, kat] = await Promise.all([api('/api/spielstand'), katalogLade()]);
    if (s.leer || konto!==aktivesKontoId || configSection!=='handel') return;
    $('#spiel-posten').hidden=false;
    /* Handelsposten */
    const pk = kat.posten;
    if (pk && pk.kurse) {
      $('#spiel-posten').innerHTML = '<table class="daten"><tr><th>Ressource</th><th>Posten kauft (du bekommst)</th><th>Posten verkauft (du zahlst)</th><th>Bestand gesamt</th></tr>' +
        ['metall', 'kristall', 'tritium'].map(r => {
          const k = pk.kurse[r] || {};
          let bestand = 0;
          for (const p of s.planeten || []) bestand += (p.resourcen || {})[r] || 0;
          return `<tr><td>${r}</td><td>${fmt(k.kauf)} Cr / 1000</td><td>${fmt(k.verkauf)} Cr / 1000</td><td>${fmt(bestand)}</td></tr>`;
        }).join('') + '</table><div class="klein-text" style="margin-top:6px">Mindestmenge pro Transaktion: ' + fmt(pk.minimum || 1000) + ' · Credits: ' + fmt(s.credits) + '</div>';
    } else {
      $('#spiel-posten').innerHTML = '<div class="klein-text">Handelsposten-Daten nicht geladen.</div>';
    }
  } catch (e) { /* ignore */ }
}
$('#btn-spiel-oeffnen').addEventListener('click', () => window.open('https://spacepioneers.net', '_blank', 'noopener'));

/* ---------- Bau & Forschung (Reiter: Gebäude / Forschung / Werft) ---------- */
let planungDaten = null;
let planungPlanet = '';
let planungWerftPlanet = '';
let bauplanCache = {};   /* planetKey → [{ key, bis }] */
let forschplanCache = [];   /* Array von Technologie-Keys, die der Bot automatisch forschen soll */

function fmtDauer(s) {
  s = Math.round(s || 0);
  if (s < 60) return s + ' s';
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  if (h < 1) return m + ' min';
  if (h < 48) return h + ' h' + (m ? ' ' + m : '');
  return Math.floor(h / 24) + ' T ' + (h % 24) + ' h';
}
function fmtFehlen(f) {
  const teile = Object.entries(f || {}).map(([r, n]) => (RES_ICON[r] || '') + ' ' + fmt(n));
  return teile.length ? teile.join(' · ') : '✔ komplett';
}
function normalizeBauPlan(bp) {
  const out = {};
  for (const pk in bp || {}) {
    const v = bp[pk];
    if (Array.isArray(v)) out[pk] = v.filter(x => x && x.key).map(x => ({ key: x.key, bis: Number(x.bis) || 1 }));
    else if (v && v.key) out[pk] = [{ key: v.key, bis: Number(v.bis) || 1 }];
  }
  return out;
}

async function ladePlanung() {
  if (!aktivesKontoId) await ladeKontenUI();
  const konto = aktivesKontoId;
  $('#btn-bauplan-speichern').disabled = true;
  $('#btn-forschplan-speichern').disabled = true;
  try {
    const [p, c] = await Promise.all([api('/api/planung'), api('/api/config')]);
    if (konto !== aktivesKontoId) return;
    if (p.leer) {
      $('#planung-gebaeude-liste').innerHTML = '<div class="panel">Noch kein Spielstand — bitte zuerst anmelden.</div>';
      return;
    }
    planungDaten = p;
    $('#plan-bauen').checked = c.bauen;
    $('#plan-forschen').checked = c.forschung;
    $('#plan-werft').value = c.alphaZiel?.raumschiffswerft ?? 6;
    $('#plan-anlage').value = c.alphaZiel?.produktionsanlage ?? 6;
    $('#btn-bauplan-speichern').dataset.konto = konto;
    $('#btn-bauplan-speichern').disabled = false;
    bauplanCache = normalizeBauPlan(c.bauPlan);
    forschplanCache = Array.isArray(c.forschungsReihenfolge) ? c.forschungsReihenfolge.slice() : [];
    /* Planeten-Auswahllisten befüllen */
    const sel = $('#planung-planet');
    const vorher = planungPlanet;
    sel.innerHTML = p.planeten.map(pl => `<option value="${esc(pl.key)}">${esc(pl.name)}</option>`).join('');
    planungPlanet = vorher && p.planeten.some(x => x.key === vorher) ? vorher : (p.planeten[0] || {}).key || '';
    sel.value = planungPlanet;
    const wsel = $('#planung-werft-planet');
    const werftStufeVon = pl => ((pl.gebaeude.find(g => g.key === 'raumschiffswerft') || {}).stufe || 0);
    const werftPlanetKeys = p.planeten.filter(pl => werftStufeVon(pl) > 0).map(pl => pl.key);
    const werftListe = werftPlanetKeys.length ? werftPlanetKeys : p.planeten.map(pl => pl.key);
    wsel.innerHTML = werftListe.map(kk => { const pl = p.planeten.find(x => x.key === kk); return `<option value="${kk}">${esc(pl.name)}${werftPlanetKeys.includes(kk) ? '' : ' (ohne Werft!)'}</option>`; }).join('');
    planungWerftPlanet = planungWerftPlanet && werftListe.includes(planungWerftPlanet) ? planungWerftPlanet : werftListe[0] || '';
    wsel.value = planungWerftPlanet;
    zeigePlanungGebaeude();
    zeigePlanungForschung(c.forschungsZiele || {});
    $('#btn-forschplan-speichern').dataset.konto = konto;
    $('#btn-forschplan-speichern').disabled = false;
    $('#forschplan-status').textContent = '';
    zeigePlanungWerft();
    $('#planung-info').textContent = 'Stand ' + new Date().toLocaleTimeString('de-DE');
  } catch (e) { /* ignore */ }
}
$('#planung-planet').addEventListener('change', e => { planungPlanet = e.target.value; zeigePlanungGebaeude(); });
$('#planung-werft-planet').addEventListener('change', e => { planungWerftPlanet = e.target.value; zeigePlanungWerft(); });
$('#btn-planung-aktualisieren').addEventListener('click', ladePlanung);

function zeigePlanungGebaeude() {
  const p = planungDaten;
  const pl = p.planeten.find(x => x.key === planungPlanet);
  if (!pl) return;
  /* Zusammenfassung: aktueller Auftrag + Auto-Bau-Ketten */
  const ba = pl.bauauftrag;
  let zeitInfo = '';
  if (ba) {
    const rest = (ba.fertigUm || ba.fertig || ba.ende) ? Math.max(0, Math.round(((ba.fertigUm || ba.fertig || ba.ende) - Date.now()) / 1000)) : null;
    zeitInfo = `🏗️ Aktuell im Bau: <b>${esc(ba.key || ba.gebaeude || ba.typ || '?')}</b>${rest != null ? ' · fertig in ' + fmtDauer(rest) : ''}`;
  } else zeitInfo = '🏗️ Bauplatz frei';
  let autoHtml = '';
  if ((pl.autoBau || []).length) {
    let gesKosten = { metall: 0, kristall: 0, tritium: 0 }, gesZeit = 0;
    const zeilen = pl.autoBau.map(a => {
      const gbName = (a.key || '');
      if (a.kostenGesamt) { gesKosten.metall += a.kostenGesamt.metall; gesKosten.kristall += a.kostenGesamt.kristall; gesKosten.tritium += a.kostenGesamt.tritium; gesZeit += a.zeitGesamt || 0; }
      return `<div class="bauplan-zeile"><span>📋 ${esc(gbName)} → Stufe ${a.bis} · noch ${a.stufenOffen} Stufen</span><span class="klein-text">${a.kostenGesamt ? fmt(a.kostenGesamt.metall) + ' M · ' + fmt(a.kostenGesamt.kristall) + ' K · ' + fmt(a.kostenGesamt.tritium) + ' T · ' + fmtDauer(a.zeitGesamt) : '—'}</span></div>`;
    }).join('');
    autoHtml = `<div class="klein-text" style="margin:8px 0 4px">Auto-Bau-Plan (Bot baut der Reihe nach, max. 1 Bau/Lauf, nie in laufende Aufträge):</div>${zeilen}
      <div class="bauplan-zeile" style="border-color:var(--rand-hell)"><span><b>Gesamt</b></span><span class="klein-text"><b>${fmt(gesKosten.metall)} M · ${fmt(gesKosten.kristall)} K · ${fmt(gesKosten.tritium)} T · ${fmtDauer(gesZeit)}</b></span></div>`;
  } else {
    autoHtml = '<div class="klein-text" style="margin:8px 0 4px;color:var(--amber)">⚠️ Kein Auto-Bau-Plan für ' + esc(pl.name) + ' — der Bot baut auf diesem Planeten <b>nichts</b>. Unten bei gewünschten Gebäuden das Häkchen + Zielstufe setzen und dann „💾 Auto-Bau-Plan speichern“.</div>';
  }
  $('#planung-zusammenfassung').innerHTML =
    `<div class="klein-text" style="margin-bottom:6px">${zeitInfo} · 💳 ${fmt(p.credits)} Credits</div>${autoHtml}`;
  $('#planung-planet-info').textContent = pl.sysId + ':' + pl.position;

  /* Gebäudeliste */
  const res = pl.resourcen;
  const resStr = r => fmt(res[r] || 0);
  $('#planung-gebaeude-liste').innerHTML = `<div class="panel">
    <h3>🏗 Gebäude auf ${esc(pl.name)}</h3>
    <table class="daten">
      <tr><th>Gebäude</th><th>Stufe</th><th>Kosten (nächste Stufe)</th><th>Fehlen</th><th>Bauzeit</th><th>Auto-Bau bis</th></tr>
      ${pl.gebaeude.map(g => {
        const geplant = (bauplanCache[pl.key] || []).find(x => x.key === g.key);
        const gesperrt = g.gesperrt ? `<span class="klein-text" style="color:var(--rot)">🔒 ${esc(g.gesperrt)}</span>` : '';
        const maxOk = g.max && g.stufe >= g.max;
        const kostenStr = g.kosten ? `${fmt(g.kosten.metall)} M · ${fmt(g.kosten.kristall)} K · ${fmt(g.kosten.tritium)} T` : '—';
        const fehlenStr = g.fehlen ? `<span style="color:var(--rot)">${fmtFehlen(g.fehlen)}</span>` : '<span style="color:var(--gruen)">✔</span>';
        const zeitStr = g.zeit ? fmtDauer(g.zeit) : '—';
        const auto = maxOk || g.gesperrt
          ? '<span class="klein-text">—</span>'
          : `<span style="display:inline-flex;gap:4px;align-items:center">
               <input type="checkbox" data-bp="${esc(g.key)}" ${geplant ? 'checked' : ''} style="width:auto;accent-color:var(--cyan)">
               <input type="number" data-bp-bis="${esc(g.key)}" value="${geplant ? geplant.bis : Math.max(1, g.stufe + 5)}" min="${g.stufe + 1}" max="${g.max || 30}" style="width:58px">
             </span>`;
        return `<tr>
          <td>${g.icon} ${esc(g.name)} ${gesperrt}${g.energieDanach&&!maxOk?`<div class="klein-text" style="color:var(--${g.energieDanach.faktor<1?'rot':'gruen'})">⚡ Nach Ausbau bei 100 %: ${fmt(g.energieDanach.erzeugung-g.energieDanach.verbrauch)} frei</div>`:''}</td>
          <td>${g.stufe}${g.max ? ' / ' + g.max : ''}</td>
          <td class="klein-text">${kostenStr}</td>
          <td class="klein-text">${fehlenStr}</td>
          <td class="klein-text">${zeitStr}</td>
          <td>${auto}</td>
        </tr>`;
      }).join('')}
    </table>
    <div class="klein-text" style="margin-top:6px">Bestand: 🪨 ${resStr('metall')} · 💎 ${resStr('kristall')} · ☄ ${resStr('tritium')} — „Fehlen“ bezieht sich auf den Bestand DIESES Planeten.</div>
  </div>`;

  /* Checkboxen verdrahten */
  $('#planung-gebaeude-liste').querySelectorAll('[data-bp]').forEach(chk => {
    chk.addEventListener('change', () => {
      const key = chk.dataset.bp;
      const list = bauplanCache[pl.key] = bauplanCache[pl.key] || [];
      if (chk.checked) {
        if (!list.find(x => x.key === key)) list.push({ key, bis: Number($(`[data-bp-bis="${key}"]`).value) || 1 });
      } else {
        bauplanCache[pl.key] = list.filter(x => x.key !== key);
      }
      if (!bauplanCache[pl.key].length) delete bauplanCache[pl.key];
    });
    const bisInput = $(`[data-bp-bis="${chk.dataset.bp}"]`);
    if (bisInput) bisInput.addEventListener('change', () => {
      const e = (bauplanCache[pl.key] || []).find(x => x.key === chk.dataset.bp);
      if (e) e.bis = Number(bisInput.value) || 1;
    });
  });
}

$('#btn-bauplan-speichern').addEventListener('click', async e => {
  if (e.currentTarget.dataset.konto !== aktivesKontoId) return ladePlanung();
  if (!$('#plan-werft').reportValidity() || !$('#plan-anlage').reportValidity()) return;
  try {
    const alphaZiel = { raumschiffswerft: $('#plan-werft').valueAsNumber, produktionsanlage: $('#plan-anlage').valueAsNumber };
    await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bauPlan: bauplanCache, bauen:$('#plan-bauen').checked, alphaZiel }) });
    $('#bauplan-status').textContent = '✅ Auto-Bau-Plan gespeichert ' + new Date().toLocaleTimeString('de-DE');
    melde('🏗 Auto-Bau-Plan gespeichert');
    setTimeout(ladePlanung, 400);
  } catch (e) { $('#bauplan-status').textContent = '⚠️ ' + e.message; }
});

function zeigePlanungForschung(ziele) {
  const p = planungDaten;
  const fa = p.forschungsauftrag;
  $('#planung-forschung-kopf').innerHTML = fa
    ? `<div class="klein-text">🔬 Labor: <b>${esc(fa.key || '?')}</b>${fa.fertigUm ? ' · fertig ' + fmtZeit(fa.fertigUm) : ''} — Bot forscht erst, wenn das Labor wieder frei ist (wird nie abgebrochen).</div>`
    : '<div class="klein-text" style="color:var(--gruen)">🔬 Labor frei — der Bot kann sofort forschen.</div>';
  $('#planung-forschung-liste').innerHTML = `<table class="daten">
    <tr><th>🤖 Auto</th><th>Technologie</th><th>Stufe</th><th>Bis Stufe</th><th>Kosten (nächste Stufe)</th><th>Fehlen</th><th>Dauer</th></tr>
    ${p.forschung.map(f => {
      const maxOk = f.max && f.stufe >= f.max;
      const imPlan = forschplanCache.includes(f.key);
      const kostenStr = f.kosten ? `${fmt(f.kosten.metall)} M · ${fmt(f.kosten.kristall)} K · ${fmt(f.kosten.tritium)} T` : '—';
      const fehlenStr = f.fehlen ? `<span style="color:var(--rot)">${fmtFehlen(f.fehlen)}</span>` : '<span style="color:var(--gruen)">✔</span>';
      const autoZelle = maxOk
        ? '<span class="klein-text">—</span>'
        : `<input type="checkbox" data-af="${esc(f.key)}" ${imPlan ? 'checked' : ''} title="Diese Technologie automatisch erforschen" style="width:auto;accent-color:var(--cyan)">`;
      return `<tr>
        <td>${autoZelle}</td>
        <td>${f.icon || '🔬'} ${esc(f.name)}</td>
        <td>${f.stufe}${f.max ? ' / ' + f.max : ''}</td>
        <td>${maxOk ? '✔' : `<input type="number" min="1" ${f.max ? `max="${f.max}"` : ''} step="1"
          data-af-bis="${esc(f.key)}" aria-label="${esc(f.name)} bis Stufe" style="width:72px"
          value="${esc(ziele[f.key] ?? '')}" placeholder="Max" ${imPlan ? '' : 'disabled'}>
          <span class="klein-text" style="color:var(--gruen)"></span>`}</td>
        <td class="klein-text">${maxOk ? '<span style="color:var(--gruen)">maximal</span>' : kostenStr}</td>
        <td class="klein-text">${maxOk ? '—' : fehlenStr}</td>
        <td class="klein-text">${f.zeit ? fmtDauer(f.zeit) : '—'}</td>
      </tr>`;
    }).join('')}
  </table>
  <div class="klein-text" style="margin-top:6px">Haken setzen und <b>Bis Stufe</b> eintragen (leer = Spielmaximum). Die Auto-Forschung beginnt mit der niedrigsten offenen Stufe und wartet bei fehlenden Ressourcen auf dem aktiven Planeten (${esc((p.planeten.find(x => x.key === p.aktiverPlanet) || {}).name || '?')}). Einzelaufträge in der Warteschlange haben Vorrang und sind unabhängig vom Ziel.</div>`;
  $('#planung-forschung-liste').querySelectorAll('[data-af]').forEach(chk => {
    const feld = chk.closest('tr').querySelector('[data-af-bis]');
    const stufe = p.forschung.find(f => f.key === chk.dataset.af).stufe;
    function aktualisiere() {
      feld.disabled = !chk.checked;
      feld.nextElementSibling.textContent = chk.checked && feld.valueAsNumber <= stufe ? '✔ erreicht' : '';
    }
    aktualisiere();
    feld.addEventListener('input', () => {
      aktualisiere();
      $('#forschplan-status').textContent = 'Änderung noch nicht gespeichert';
    });
    chk.addEventListener('change', () => {
      aktualisiere();
      const k = chk.dataset.af;
      const i = forschplanCache.indexOf(k);
      if (chk.checked && i === -1) forschplanCache.push(k);
      if (!chk.checked && i !== -1) forschplanCache.splice(i, 1);
      $('#forschplan-status').textContent = '⚠️ Änderung noch nicht gespeichert — 💾 klicken';
    });
  });
}

$('#btn-forschplan-speichern').addEventListener('click', async e => {
  if (e.currentTarget.dataset.konto !== aktivesKontoId) return ladePlanung();
  const forschungsZiele = {};
  for (const feld of $$('#planung-forschung-liste [data-af-bis]')) {
    if (!feld.disabled && !feld.reportValidity()) return;
    if (feld.value && feld.validity.valid) forschungsZiele[feld.dataset.afBis] = feld.valueAsNumber;
  }
  try {
    await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ forschung:$('#plan-forschen').checked, forschungsReihenfolge: forschplanCache, forschungsZiele }) });
    $('#forschplan-status').textContent = '✅ Auto-Forschungs-Plan gespeichert ' + new Date().toLocaleTimeString('de-DE');
    melde('🔬 Auto-Forschungs-Plan gespeichert (' + forschplanCache.length + ' Technologien)');
  } catch (e) { $('#forschplan-status').textContent = '⚠️ ' + e.message; }
});

function zeigePlanungWerft() {
  const p = planungDaten;
  const pl = p.planeten.find(x => x.key === planungWerftPlanet);
  if (!pl) return;
  const wStufe = (pl.gebaeude.find(g => g.key === 'raumschiffswerft') || {}).stufe || 0;
  $('#planung-werft-info').innerHTML = wStufe
    ? `Werft-Stufe ${wStufe} · Bestand: ${Object.entries(pl.schiffe || {}).filter(([, n]) => n > 0).map(([k, n]) => fmt(n) + '× ' + k).join(', ') || 'keine Schiffe'}`
    : '<span style="color:var(--amber)">⚠️ Dieser Planet hat keine Raumschiffswerft — Schiffsbau nicht möglich.</span>';
  const res = pl.resourcen || {};
  const maxMap = (p.werftMax || {})[pl.key] || {};
  $('#planung-werft-liste').innerHTML = `<table class="daten">
    <tr><th>Schiff</th><th>Kosten / Einheit</th><th>Fehlen</th><th>Bauzeit / Einheit</th><th>Max baubar</th><th>Bestand</th><th>Menge bauen</th></tr>
    ${p.werft.map(s => {
      const kostenStr = s.kosten ? `${fmt(s.kosten.metall)} M · ${fmt(s.kosten.kristall)} K · ${fmt(s.kosten.tritium)} T` : '—';
      const fehlen = s.kosten ? {
        metall: Math.max(0, (s.kosten.metall || 0) - (res.metall || 0)),
        kristall: Math.max(0, (s.kosten.kristall || 0) - (res.kristall || 0)),
        tritium: Math.max(0, (s.kosten.tritium || 0) - (res.tritium || 0))
      } : {};
      const fehltKeys = Object.keys(fehlen).filter(k => fehlen[k] > 0);
      const fehlenStr = fehltKeys.length ? `<span style="color:var(--rot)">${fmtFehlen(fehlen)}</span>` : '<span style="color:var(--gruen)">✔</span>';
      const maxN = maxMap[s.key];
      const maxStr = maxN == null ? '—' : `<b>${fmt(maxN)}</b>`;
      return `<tr>
        <td>${s.icon || '🚀'} ${esc(s.name)}</td>
        <td class="klein-text">${kostenStr}</td>
        <td class="klein-text">${fehlenStr}</td>
        <td class="klein-text">${s.zeit ? fmtDauer(s.zeit) : '—'}</td>
        <td>${maxStr}</td>
        <td>${fmt((pl.schiffe || {})[s.key] || 0)}</td>
        <td><span style="display:inline-flex;gap:4px;align-items:center">
          <input type="number" data-wm="${esc(s.key)}" value="1" min="1" max="9999" style="width:64px">
          ${maxN ? `<button class="knopf knopf-geistig klein" data-wmax="${esc(s.key)}" title="Maximal baubar mit aktuellem Bestand">Max</button>` : ''}
          <button class="knopf knopf-cyan klein" data-wb="${esc(s.key)}">⟶ Warteschlange</button>
        </span></td>
      </tr>`;
    }).join('')}
  </table>
  <div class="klein-text" style="margin-top:6px">„Max baubar“ = Anzahl, die der Bot <b>mit dem aktuellen Bestand dieses Planeten</b> bauen könnte (Kosten skalieren nur über Robotik-Forschung). Bauzeit hängt an Werft-Stufe + Produktionsanlage/Androidenfabrik. Die Warteschlange startet jeden Auftrag erst, wenn ein Slot frei ist — laufende Aufträge werden nie abgebrochen.</div>`;
  $('#planung-werft-liste').querySelectorAll('[data-wmax]').forEach(btn => {
    btn.addEventListener('click', () => {
      const feld = $(`[data-wm="${btn.dataset.wmax}"]`);
      if (feld) feld.value = maxMap[btn.dataset.wmax] || 1;
    });
  });
  $('#planung-werft-liste').querySelectorAll('[data-wb]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.wb;
      const menge = Math.max(1, Number($(`[data-wm="${key}"]`).value) || 1);
      try {
        await api('/api/warteschlange', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ schiffe: { [pl.key]: [{ key, menge }] } }) });
        melde('🚀 ' + menge + '× ' + key + ' in die Warteschlange (' + pl.name + ')');
        btn.textContent = '✔ drin';
        setTimeout(() => { btn.textContent = '⟶ Warteschlange'; }, 2500);
      } catch (e) { melde('⚠️ ' + e.message); }
    });
  });
}

/* Die Konten- und Statusanzeigen werden beim Aufbau der Seitenleiste erzeugt. */
document.addEventListener('DOMContentLoaded', () => {
  ladeKontenUI().then(()=>{
    if ($('#seite-scanner.aktiv') && scanKonto!==aktivesKontoId) scanInit();
  });
  ladeStatus();
});
setInterval(ladeStatus, 2000);
setInterval(() => { if ($('#seite-zentrale').classList.contains('aktiv')) ladeZentrale(); }, 5000);
setInterval(() => { if ($('#seite-log').classList.contains('aktiv')) ladeLog(false); }, 2500);
