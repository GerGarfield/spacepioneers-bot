/* angriffsplan.js — Angriffsplaner-UI: explizite Ziele, gekoppelt an den Zeitplaner.
   Der Bot fliegt sie nur im Angriffsfenster (Roundtrip vor Fenster-Ende). */
let apDaten = [];
let apKatalog = null;

/* Schiff-Felder im "Ziel hinzufügen"-Formular (einmalig aus dem Katalog) */
function apSchiffFelder() {
  const box = $('#ap-schiffe');
  if (!box || box.dataset.gebaut) return;
  if (!apKatalog) { box.innerHTML = '<div class="klein-text">Katalog nicht geladen.</div>'; return; }
  const keys = Object.keys(apKatalog.schiffe || {});
  box.innerHTML = keys.map(k => {
    const name = apKatalog.schiffe[k].name || k;
    const val = k === 'grosser_frachter' ? 10 : 0;
    return `<div class="schiff-zeile"><span class="schiff-name">${esc(name)}</span><input type="number" min="0" data-ap-schiff="${esc(k)}" value="${val}"></div>`;
  }).join('');
  box.dataset.gebaut = '1';
}

/* Live-Status mit Kopplung zum Zeitplaner (nutzt ztpInFenster aus zeitplaner.js) */
function apStatusZeige(cfg) {
  const el = $('#ap-status');
  if (!el) return;
  const zt = cfg && cfg.zeitplaner;
  if (!zt || !zt.aktiv) {
    el.innerHTML = '<span class="ztp-phase aus">⏸ Zeitplaner AUS</span> — der Angriffsplan läuft <b>rund um die Uhr</b> (normale Regeln, max. Flugzeit wie eingestellt).';
    return;
  }
  const jetzt = new Date();
  const tag = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'][jetzt.getDay()];
  const min = jetzt.getHours() * 60 + jetzt.getMinutes();
  const ang = (zt.angriff || {})[tag] || {};
  const sf = zt.saveflug || {};
  const imAng = typeof ztpInFenster === 'function' ? ztpInFenster(min, ztpMin(ang.start), ztpMin(ang.ende)) : true;
  const imSf = typeof ztpInFenster === 'function' ? ztpInFenster(min, ztpMin(sf.start), ztpMin(sf.ende)) : false;
  if (imAng) {
    el.innerHTML = `<span class="ztp-phase angriff">⚔️ ANGRIFFSFENSTER</span> bis ${esc(ang.ende || '?')} Uhr — der Bot fliegt <b>jetzt</b> Angriffsplan-Ziele (nur mit garantierten Rückflug davor).`;
  } else if (imSf) {
    el.innerHTML = `<span class="ztp-phase saveflug">🛟 SAVEFLUG-FENSTER</span> bis ${esc(sf.ende || '?')} Uhr — keine Angriffsplan-Angriffe (Planung läuft weiter).`;
  } else {
    el.innerHTML = '<span class="ztp-phase nachtpause">🌙 NACHTPAUSE</span> — Angriffsplan-Angriffe ruhen bis zum nächsten Angriffsfenster.';
  }
}

const AP_TYP = {
  npc: '<span class="scan-badge">🤖 NPC</span>',
  ki: '<span class="scan-badge ki">👾 KI</span>',
  spieler: '<span class="scan-badge Echt">🧑 Echtspieler</span>'
};
const AP_PRIO = { 1: 'Hoch', 2: 'Normal', 3: 'Niedrig' };

function apCooldownText(e) {
  if (!e.letzterAngriff) return '<span class="ap-ready">✅ bereit</span>';
  const ende = e.letzterAngriff + e.abstandMinuten * 60000;
  if (Date.now() >= ende) return '<span class="ap-ready">✅ bereit</span>';
  const min = Math.ceil((ende - Date.now()) / 60000);
  const h = Math.floor(min / 60);
  return `<span class="ap-cd">⏳ Cooldown: noch ${h > 0 ? h + ' h ' : ''}${min % 60} min</span>`;
}

function apZeige() {
  const list = apDaten;
  $('#ap-anzahl').textContent = list.length ? list.filter(e => e.aktiv).length + ' aktiv / ' + list.length : '';
  $('#ap-liste').innerHTML = list.length ? list.map(e => {
    const schiffe = Object.entries(e.schiffe || {}).map(([k, n]) => {
      const name = apKatalog && apKatalog.schiffe && apKatalog.schiffe[k] ? (apKatalog.schiffe[k].name || k) : k;
      return n + '× ' + name;
    }).join(', ');
    return `<div class="panel ap-karte ${e.aktiv ? '' : 'inaktiv'}" data-ap="${esc(e.id)}">
      <div class="planet-kopf">
        <span class="planet-name">🎯 ${esc(e.zielSys)}:${e.zielPos}</span>
        ${AP_TYP[e.typ] || AP_TYP.npc}
        <span class="ap-prio prio-${e.prioritaet}">Prio ${e.prioritaet} · ${AP_PRIO[e.prioritaet]}</span>
      </div>
      <div class="klein-text">⚔ ${esc(schiffe)} · Cooldown ${e.abstandMinuten} min · bisher geflogen: ${e.angriffe || 0}×${e.letzterAngriff ? ' · zuletzt ' + fmtZeit(e.letzterAngriff) : ''}</div>
      <div class="ap-status-zeile">${apCooldownText(e)}</div>
      ${e.typ === 'spieler' ? '<div class="bau-info">⚠️ Echtspieler-Ziel — Vergeltungsschläge möglich! Eigene Saveflüge beachten.</div>' : ''}
      <div class="steuerleiste" style="margin:8px 0 0">
        <label class="check-zeile" style="margin:0"><input type="checkbox" data-ap-aktiv ${e.aktiv ? 'checked' : ''}> Aktiv</label>
        <button class="knopf" data-ap-zurueck="${esc(e.id)}" title="Cooldown aufheben">🔄 Zurücksetzen</button>
        <button class="knopf knopf-rot" data-ap-loesche="${esc(e.id)}">🗑</button>
      </div>
    </div>`;
  }).join('') : '<div class="panel">Keine Ziele im Angriffsplan. Koordinate eintragen oder im 🔭 Scanner einen Planeten mit 🎯 hinzufügen.</div>';

  $$('[data-ap-aktiv]').forEach(c => c.addEventListener('change', async () => {
    const id = c.closest('[data-ap]').dataset.ap;
    try { await api('/api/angriffsplan/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aktiv: c.checked }) }); ladeAngriffsplan(); }
    catch (e) { melde('⚠️ ' + e.message); }
  }));
  $$('[data-ap-zurueck]').forEach(b => b.addEventListener('click', async () => {
    try { await api('/api/angriffsplan/' + b.dataset.apZurueck, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ zuruecksetzen: true }) }); ladeAngriffsplan(); }
    catch (e) { melde('⚠️ ' + e.message); }
  }));
  $$('[data-ap-loesche]').forEach(b => b.addEventListener('click', async () => {
    try { await api('/api/angriffsplan/' + b.dataset.apLoesche, { method: 'DELETE' }); ladeAngriffsplan(); }
    catch (e) { melde('⚠️ ' + e.message); }
  }));
}

async function ladeAngriffsplan() {
  try {
    const [j, cfg] = await Promise.all([api('/api/angriffsplan'), api('/api/config')]);
    apDaten = j.eintraege || [];
    apSchiffFelder();
    apZeige();
    apStatusZeige(cfg && (cfg.config || cfg));
  } catch (e) { /* ignore */ }
}

/* Ziel hinzufügen (Formular) */
$('#ap-hinzufuegen').addEventListener('click', async () => {
  const koord = ($('#ap-koord').value || '').trim();
  if (!koord) { melde('⚠️ Koordinate eingeben (z. B. sys_42_11:4)'); return; }
  const schiffe = {};
  $$('#ap-schiffe input[data-ap-schiff]').forEach(i => { const n = Number(i.value); if (n > 0) schiffe[i.getAttribute('data-ap-schiff')] = n; });
  if (!Object.keys(schiffe).length) { melde('⚠️ Mindestens ein Schiff auswählen'); return; }
  try {
    await api('/api/angriffsplan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      koordinate: koord,
      typ: $('#ap-typ').value,
      prioritaet: Number($('#ap-prio').value),
      abstandMinuten: Number($('#ap-abstand').value),
      schiffe
    }) });
    melde('🎯 Ziel ' + koord + ' im Angriffsplan');
    $('#ap-koord').value = '';
    ladeAngriffsplan();
  } catch (e) { melde('⚠️ ' + e.message); }
});

/* Vom Scanner aus aufrufbar (universum.js) */
window.zuAngriffsplan = async function (sysKey, pos, typ) {
  try {
    const schiffe = {};
    $$('#ap-schiffe input[data-ap-schiff]').forEach(i => { const n = Number(i.value); if (n > 0) schiffe[i.getAttribute('data-ap-schiff')] = n; });
    if (!Object.keys(schiffe).length) schiffe.grosser_frachter = 10;
    const r = await api('/api/angriffsplan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ koordinate: sysKey + ':' + pos, typ, schiffe }) });
    melde('🎯 ' + sysKey + ':' + pos + (r.eintrag && r.eintrag.id ? ' im Angriffsplan' : ' war schon drin'));
    if ($('#seite-angriffsplan').classList.contains('aktiv')) ladeAngriffsplan();
  } catch (e) { melde('⚠️ ' + e.message); }
};

async function apInit() {
  try {
    if (!apKatalog) { try { apKatalog = await api('/api/katalog'); } catch (e) { /* ignore */ } }
  } catch (e) { /* ignore */ }
  await ladeAngriffsplan();
}
window.ladeAngriffsplan = ladeAngriffsplan;
window.apInit = apInit;