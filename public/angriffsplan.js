/* angriffsplan.js — Angriffsplaner-UI: EIGENE Planeten ankreuzen, die angreifen dürfen.
   Jeder markierte Planet fliegt automatisch den nächsten NPC-Ziel-Planeten (Pos. 4)
   innerhalb seines Umkreises — nur im Angriffsfenster, mit Saveflug-Reserve.
   (Alte Ziel-Koordinaten-Einträge werden serverseitig automatisch migriert.) */
let apDaten = [];      /* Planeten-Einträge aus /api/angriffsplan */
let apPlaneten = [];   /* eigene Planeten aus /api/spielstand */
let apKatalog = null;
let apKI = false;

/* Live-Status mit Kopplung zum Zeitplaner (nutzt ztpInFenster aus zeitplaner.js) */
function apStatusZeige(cfg) {
  $('#ap-modus').textContent = apKI
    ? `${cfg.autoFightModus === 'spieler' ? 'Spieler' : 'KI'}-Auto-Fight ${!cfg.angreifen ? 'aus' : cfg.kiNurTest ? '· nur Sonden und Simulation' : 'aktiv'} · ${cfg.sondenProZiel} Sonden · Bericht max. ${cfg.kiBerichtMin} Min. · mindestens ${cfg.kiSieg} % Siege in ${cfg.kiLaeufe} Läufen · Netto ab ${fmt(cfg.kiNetto)} RS. ` +
      (apDaten.length ? 'Nur markierte Startplaneten sind freigegeben.' : `Ohne Planeinträge: ${cfg.angriffsPlanet}, Radius ${cfg.kiRadius}, ${cfg.kiPause} Minuten Pause.`)
    : `NPC-Modus ${cfg.angreifen ? 'aktiv' : 'aus'} · Position 4 · bis ${fmt(cfg.maxPunkte)} Punkte, ab 35.000 gesperrt.`;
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
    el.innerHTML = `<span class="ztp-phase angriff">⚔️ ANGRIFFSFENSTER</span> bis ${esc(ang.ende || '?')} Uhr`;
  } else if (imSf) {
    el.innerHTML = `<span class="ztp-phase saveflug">🛟 SAVEFLUG-FENSTER</span> bis ${esc(sf.ende || '?')} Uhr — keine Angriffe (Planung läuft weiter).`;
  } else {
    el.innerHTML = '<span class="ztp-phase nachtpause">🌙 NACHTPAUSE</span> — Angriffe ruhen bis zum nächsten Angriffsfenster.';
  }
}

function apSchiffText(schiffe) {
  return Object.entries(schiffe || {}).map(([k, n]) => {
    const name = apKatalog && apKatalog.schiffe && apKatalog.schiffe[k] ? (apKatalog.schiffe[k].name || k) : k;
    return n + '× ' + name;
  }).join(', ');
}

function apCooldownText(e) {
  if (!e.letzterAngriff) return '<span class="ap-ready">✅ bereit</span>';
  const ende = e.letzterAngriff + e.abstandMinuten * 60000;
  if (Date.now() >= ende) return '<span class="ap-ready">✅ bereit</span>';
  const min = Math.ceil((ende - Date.now()) / 60000);
  const h = Math.floor(min / 60);
  return `<span class="ap-cd">⏳ Cooldown: noch ${h > 0 ? h + ' h ' : ''}${min % 60} min</span>`;
}

function apZeige() {
  const box = $('#ap-planeten');
  if (!box) return;
  const entryByPlanet = {};
  for (const e of apDaten) entryByPlanet[e.planetKey] = e;
  const aktiv = apDaten.filter(e => e.aktiv).length;
  $('#ap-anzahl').textContent = apPlaneten.length ? aktiv + ' / ' + apPlaneten.length + ' dürfen angreifen' : '';
  box.innerHTML = apPlaneten.length ? apPlaneten.map(p => {
    const e = entryByPlanet[p.key] || null;
    const an = !!(e && e.aktiv);
    const benoetigt = (e && e.schiffe && e.schiffe.grosser_frachter) || 10;
    const mfs = ((p.schiffe || {}).grosser_frachter) || 0;
    const umkreis = e ? e.umkreis : 15;
    const abstand = e ? e.abstandMinuten : 360;
    return `<div class="ap-planet-zeile" data-ap-planet="${esc(p.key)}">
      <label class="check-zeile" style="margin:0" title="${an ? 'Darf angreifen — Klick hebt die Erlaubnis auf' : 'Automatische Angriffe erlauben'}">
        <input type="checkbox" data-ap-check ${an ? 'checked' : ''}>
      </label>
      <span class="planet-name">🪐 ${esc(p.name)} <span class="klein-text">(${esc(p.sysId)}:${p.position})</span></span>
      <span class="klein-text">${apKI ? `🛰 ${p.schiffe?.spionagesonde || 0} Sonden · Flotte nach Simulation` :
        (e ? '⚔ ' + esc(apSchiffText(e.schiffe)) : '⚔ 10× Mittlerer Frachter (Standard)') + (e && mfs < benoetigt ? ' · <span class="ap-cd">nur ' + mfs + '/' + benoetigt + ' am Planeten</span>' : '')}</span>
      <span class="klein-text ap-fein">Umkreis <input type="number" required data-ap-umkreis value="${umkreis}" min="1" max="100"> Sys · Cooldown <input type="number" required data-ap-abstand value="${abstand}" min="5" max="43200"> min</span>
      <span class="klein-text ap-fein">Priorität <input type="number" required data-ap-prio value="${e?.prioritaet || 2}" min="1" max="3" title="1 = zuerst, 3 = zuletzt">
      ${!e || Object.keys(e.schiffe).every(k => k === 'grosser_frachter') ? `NPC-MFS <input type="number" required data-ap-mfs value="${benoetigt}" min="1" max="100000">` : ''}</span>
      <span class="ap-status-zeile">${e ? apCooldownText(e) + ' · geflogen: ' + (e.angriffe || 0) + '×' : ''}</span>
      ${e ? `<button class="knopf knopf-rot" data-ap-loesche="${esc(e.id)}" title="Ganz aus der Planung entfernen">🗑</button>` : ''}
    </div>`;
  }).join('') : '<div class="klein-text">Keine Planeten — bitte erst verbinden.</div>';

  /* Checkbox an = darf angreifen (Eintrag mit Standard + gewählten Werten anlegen)
     Checkbox aus = Ruhen (Eintrag bleibt mit Statistik erhalten) */
  box.querySelectorAll('[data-ap-check]').forEach(c => c.addEventListener('change', async () => {
    const zeile = c.closest('[data-ap-planet]');
    const key = zeile.dataset.apPlanet;
    try {
      if (c.checked) {
        if ([...zeile.querySelectorAll('input[type=number]')].some(i => !i.reportValidity())) { c.checked = false; return; }
        await api('/api/angriffsplan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          planetKey: key,
          prioritaet: Number(zeile.querySelector('[data-ap-prio]').value),
          schiffe: { grosser_frachter: Number(zeile.querySelector('[data-ap-mfs]')?.value || 10) },
          umkreis: Number(zeile.querySelector('[data-ap-umkreis]').value) || 15,
          abstandMinuten: Number(zeile.querySelector('[data-ap-abstand]').value) || 360
        }) });
        melde('🎯 ' + key + ' als Startplanet im eingestellten Umkreis freigegeben');
      } else {
        const e = apDaten.find(x => x.planetKey === key);
        if (e) await api('/api/angriffsplan/' + e.id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aktiv: false }) });
      }
      await ladeAngriffsplan();
    } catch (err) { melde('⚠️ ' + err.message); c.checked = !c.checked; }
  }));
  /* Umkreis / Cooldown: Änderung sofort speichern (nur für vorhandene Einträge) */
  const keys = { 'ap-umkreis': 'umkreis', 'ap-abstand': 'abstandMinuten', 'ap-prio': 'prioritaet', 'ap-mfs': 'schiffe' };
  Object.keys(keys).forEach(feld => box.querySelectorAll('[data-' + feld + ']').forEach(inp => {
    inp.addEventListener('change', async () => {
      if (!inp.reportValidity()) return;
      const id = (apDaten.find(x => x.planetKey === inp.closest('[data-ap-planet]').dataset.apPlanet) || {}).id;
      if (!id) return;
      try {
        await api('/api/angriffsplan/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [keys[feld]]: feld === 'ap-mfs' ? { grosser_frachter: Number(inp.value) } : Number(inp.value) }) });
        await ladeAngriffsplan();
      } catch (err) { melde('⚠️ ' + err.message); }
    });
  }));
  /* 🗑 = Eintrag komplett entfernen */
  box.querySelectorAll('[data-ap-loesche]').forEach(b => b.addEventListener('click', async () => {
    try { await api('/api/angriffsplan/' + b.dataset.apLoesche, { method: 'DELETE' }); await ladeAngriffsplan(); }
    catch (e) { melde('⚠️ ' + e.message); }
  }));
}

async function ladeAngriffsplan() {
  try {
    const [j, cfg, sp] = await Promise.all([api('/api/angriffsplan'), api('/api/config'), api('/api/spielstand')]);
    apDaten = j.eintraege || [];
    apKI = ['ki','spieler'].includes(cfg.autoFightModus) || (cfg.autoFightModus === 'auto' && (sp.punkte?.gesamt ?? sp.punkte) >= cfg.kiAbPunkte);
    apPlaneten = sp.leer ? [] : (sp.planeten || []);
    apZeige();
    apStatusZeige(cfg && (cfg.config || cfg));
  } catch (e) { /* ignore */ }
}

async function apInit() {
  try { if (!apKatalog) { try { apKatalog = await api('/api/katalog'); } catch (e) { /* ignore */ } } } catch (e) { /* ignore */ }
  await ladeAngriffsplan();
}
window.ladeAngriffsplan = ladeAngriffsplan;
window.apInit = apInit;
