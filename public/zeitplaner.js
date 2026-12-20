/* zeitplaner.js — Zeitplaner-UI: Angriffsfenster pro Wochentag, Nachtpause, geplanter Saveflug */
'use strict';
/* Hinweis: $, $$, api, esc, melde kommen aus app.js (global). */

const ZTP_TAGE = [['mo', 'Montag'], ['di', 'Dienstag'], ['mi', 'Mittwoch'], ['do', 'Donnerstag'], ['fr', 'Freitag'], ['sa', 'Samstag'], ['so', 'Sonntag']];
const ZTP_STANDARD = {
  aktiv: false,
  angriff: {
    mo: { start: '17:00', ende: '20:00' }, di: { start: '17:00', ende: '20:00' },
    mi: { start: '17:00', ende: '20:00' }, do: { start: '17:00', ende: '20:00' },
    fr: { start: '17:00', ende: '20:00' }, sa: { start: '17:00', ende: '20:00' },
    so: { start: '17:00', ende: '20:00' }
  },
  saveflug: { start: '22:00', ende: '08:00' }
};

let ztpDaten = JSON.parse(JSON.stringify(ZTP_STANDARD));
let ztpTimer = null;

function ztpKopie(o) { return JSON.parse(JSON.stringify(o)); }

async function ztpInit() {
  try {
    const j = await api('/api/config');
    const cfg = j.config || j || {};
    if (cfg.zeitplaner) ztpDaten = Object.assign(ztpKopie(ZTP_STANDARD), cfg.zeitplaner);
  } catch (e) { /* Defaults behalten */ }
  ztpZeige();
  ztpStatusZeige();
  if (ztpTimer) clearInterval(ztpTimer);
  ztpTimer = setInterval(ztpStatusZeige, 15000);
}

function ztpZeige() {
  $('#ztp-aktiv').checked = !!ztpDaten.aktiv;
  const tbl = $('#ztp-tabelle');
  /* Zeilen neu bauen (Header bleibt) */
  tbl.querySelectorAll('tr:not(:first-child)').forEach(tr => tr.remove());
  for (const [k, name] of ZTP_TAGE) {
    const a = (ztpDaten.angriff && ztpDaten.angriff[k]) || { start: '17:00', ende: '20:00' };
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${name}</td>
      <td><input type="time" data-ztp-tag="${k}" data-ztp-feld="start" value="${esc(a.start)}"></td>
      <td><input type="time" data-ztp-tag="${k}" data-ztp-feld="ende" value="${esc(a.ende)}"></td>`;
    tbl.appendChild(tr);
  }
  $('#ztp-sf-start').value = (ztpDaten.saveflug || {}).start || '22:00';
  $('#ztp-sf-ende').value = (ztpDaten.saveflug || {}).ende || '08:00';
}

$('#ztp-speichern').addEventListener('click', async () => {
  ztpDaten.aktiv = $('#ztp-aktiv').checked;
  $$('#ztp-tabelle [data-ztp-tag]').forEach(inp => {
    const tag = inp.dataset.ztpTag, feld = inp.dataset.ztpFeld;
    if (!ztpDaten.angriff[tag]) ztpDaten.angriff[tag] = {};
    ztpDaten.angriff[tag][feld] = inp.value || '17:00';
  });
  ztpDaten.saveflug = { start: $('#ztp-sf-start').value || '22:00', ende: $('#ztp-sf-ende').value || '08:00' };
  $('#ztp-meldung').textContent = 'Speichere…';
  try {
    await api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ zeitplaner: ztpDaten }) });
    $('#ztp-meldung').textContent = '✅ Gespeichert — Bot übernimmt den neuen Zeitplan sofort.';
    melde('⏰ Zeitplaner gespeichert' + (ztpDaten.aktiv ? ' (aktiv)' : ' (inaktiv)'));
    ztpStatusZeige();
  } catch (e) {
    $('#ztp-meldung').textContent = '⚠️ ' + e.message;
  }
});

/* ---------- Status-Anzeige (Phase + nächste Umschaltung) ---------- */
function ztpMin(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; }
function ztpInFenster(min, start, ende) {
  if (start == null || ende == null || start === ende) return false;
  return start < ende ? (min >= start && min < ende) : (min >= start || min < ende);
}
function ztpStatusZeige() {
  const el = $('#ztp-status');
  if (!el) return;
  const zt = ztpDaten;
  const jetzt = new Date();
  const tag = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'][jetzt.getDay()];
  const min = jetzt.getHours() * 60 + jetzt.getMinutes();
  if (!zt.aktiv) {
    el.innerHTML = '<span class="ztp-phase aus">⏸ Zeitplaner INAKTIV</span> — der Bot greift nach den normalen Regeln rund um die Uhr an.';
    return;
  }
  const ang = (zt.angriff || {})[tag] || {};
  const aS = ztpMin(ang.start), aE = ztpMin(ang.ende);
  const sf = zt.saveflug || {};
  const sS = ztpMin(sf.start), sE = ztpMin(sf.ende);
  const imAngriff = ztpInFenster(min, aS, aE);
  const imSave = ztpInFenster(min, sS, sE);
  const phase = imAngriff
    ? `<span class="ztp-phase angriff">⚔️ ANGRIFFSFENSTER</span> bis ${esc(ang.ende)} Uhr — Angriffe nur noch mit garantierten Rückflug davor.`
    : (imSave
      ? `<span class="ztp-phase saveflug">🛟 SAVEFLUG-FENSTER</span> bis ${esc(sf.ende)} Uhr — jeder Planet wird evakuiert, danach (+15 min) Rückflug.`
      : '<span class="ztp-phase nachtpause">🌙 NACHTPAUSE</span> — keine Angriffe, keine Kolonisationen.');
  /* nächste Umschaltung berechnen */
  const kandi = [];
  const tsHeute = (h, m) => {
    const d = new Date(jetzt);
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= jetzt.getTime()) d.setDate(d.getDate() + 1);
    return d;
  };
  if (aS != null) kandi.push({ d: tsHeute(Math.floor(aS / 60), aS % 60), t: '⚔️ Angriffsfenster startet' });
  if (aE != null) kandi.push({ d: tsHeute(Math.floor(aE / 60), aE % 60), t: '🏠 Angriffs-Ende (alle zurück)' });
  if (sS != null) kandi.push({ d: tsHeute(Math.floor(sS / 60), sS % 60), t: '🛟 Saveflug startet' });
  if (sE != null) kandi.push({ d: tsHeute(Math.floor(sE / 60), sE % 60), t: '🛟 Saveflug-Ende → Rückflug' });
  kandi.sort((a, b) => a.d - b.d);
  const naechste = kandi[0];
  el.innerHTML = phase + (naechste ? `<div class="klein-text" style="margin-top:4px">Nächste Umschaltung: ${naechste.t} — ${naechste.d.toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} Uhr</div>` : '');
}

window.ztpInit = ztpInit;