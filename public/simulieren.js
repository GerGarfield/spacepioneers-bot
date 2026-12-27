/* simulieren.js — Berichte, Kampfsimulator (echte Spiel-Formel), Raid-Automationen */
'use strict';
/* Hinweis: $, $$, api, fmt, fmtZeit, esc, melde kommen aus app.js (global). */

let katalog = null;          // { schiffe: {key: {name,...}} }
let letzteSim = null;        // letztes Sim-Ergebnis (für Raid-Dialog)
let letzterBerichtId = null; // Spionagebericht-Sim-Kontext
let bernichtTyp = 'kampf';

async function simInit() {
  simZuruecksetzen();
  if (!katalog) {
    try { katalog = await api('/api/katalog'); } catch (e) { return; }
    baueAngreiferFelder();
  }
  if ($('#sim-verteidiger-quelle').value === 'manuell' && !$('#v-metall')) manuelleVerteidigung();
  ladeAngreiferPlaneten();
  ladeBerichtWaehler();
}

/* ---------- Eigene Flotte vom Planeten übernehmen ---------- */
async function ladeAngreiferPlaneten() {
  const sel = $('#sim-angreifer-planet');
  if (!sel) return;
  try {
    const konto = aktivesKontoId;
    const s = await api('/api/spielstand');
    if (konto !== aktivesKontoId) return;
    const ps = s.planeten || [];
    const vorher = sel.value;
    const anzahl = p => Object.entries(p.schiffe || {}).reduce((n, [k, m]) => n + (katalog.schiffe[k]?.angriffErlaubt ? m : 0), 0);
    /* Planeten + deren Schiffbestand merken */
    sel.innerHTML = '<option value="">— Planet wählen —</option>' + ps.map(p =>
      `<option value="${esc(p.key)}">🪐 ${esc(p.name)} · ${fmt(anzahl(p))} Schiffe (${esc(p.key)})</option>`).join('');
    sel._planeten = ps;
    sel.value = ps.some(p => p.key === vorher) ? vorher : (s.aktiverPlanet || ps[0]?.key || '');
    const f = s.forschung || {};
    $('#sim-eigene-tech').textContent = `Waffen ${f.waffensystem || 0} · Schilde ${f.schildsysteme || 0} · Panzerung ${f.materialforschung || 0} · ${s.klasse || ''}`;
    bestandAnzeigen();
  } catch (e) { /* ignore */ }
}
function simZuruecksetzen() {
  letzteSim = null;
  $('#sim-ergebnis-panel').style.display = 'none';
  $('#sim-optimierung').textContent = '';
}
function bestandAnzeigen() {
  const sel = $('#sim-angreifer-planet');
  const planet = sel._planeten?.find(p => p.key === sel.value);
  $$('input[data-schiff]').forEach(i => {
    i.previousElementSibling.querySelector('.klein-text').textContent = `(${fmt(planet?.schiffe?.[i.dataset.schiff] || 0)} verfügbar)`;
  });
}
$('#sim-angreifer-planet').addEventListener('change', () => {
  simZuruecksetzen();
  bestandAnzeigen();
  $('#sim-flotte-hinweis').textContent = '';
  $$('input[data-schiff]').forEach(i => { i.value = 0; });
});
$('#seite-simulator').addEventListener('input', simZuruecksetzen);
const btnFlotteUebernehmen = document.getElementById('btn-sim-flotte-uebernehmen');
if (btnFlotteUebernehmen) {
  btnFlotteUebernehmen.addEventListener('click', () => {
    const sel = $('#sim-angreifer-planet');
    const pk = sel.value;
    const hinweis = $('#sim-flotte-hinweis');
    if (!pk) { melde('⚠️ Bitte Planet wählen'); return; }
    const planet = (sel._planeten || []).find(p => p.key === pk);
    if (!planet) return;
    simZuruecksetzen();
    /* alle Schiffsfelder auf 0, dann Bestand des Planeten eintragen */
    $$('input[data-schiff]').forEach(i => { i.value = 0; });
    let eingetragen = 0;
    for (const [k, n] of Object.entries(planet.schiffe || {})) {
      if (!n || n <= 0) continue;
      const feld = document.querySelector('input[data-schiff="' + k + '"]');
      if (feld) { feld.value = n; eingetragen++; }
    }
    hinweis.textContent = planet.name + ': ' + eingetragen + ' Schiffstypen übernommen' +
      (planet.key === (window._status && window._status.aktiverPlanet) ? ' (aktiver Planet)' : '');
    melde('⚔ Flotte von ' + planet.name + ' übernommen');
  });
}

/* ---------- Angreifer-Formular ---------- */
function baueAngreiferFelder() {
  const keys = Object.keys(katalog.schiffe).filter(k => katalog.schiffe[k].angriffErlaubt);
  $('#sim-angreifer-felder').innerHTML = keys.map(k =>
    `<div class="schiff-zeile"><span class="schiff-name">${esc(katalog.schiffe[k].name || k)} <span class="klein-text"></span></span><input type="number" min="0" data-schiff="${esc(k)}" value="0"></div>`
  ).join('');
}

/* ---------- Berichte ---------- */
$$('.bernicht-filter').forEach(b => b.addEventListener('click', () => {
  $$('.bernicht-filter').forEach(x => x.classList.remove('aktiv'));
  b.classList.add('aktiv');
  bernichtTyp = b.dataset.typ;
  ladeBerichte();
}));
$('#btn-berichte-aktualisieren').addEventListener('click', ladeBerichte);

let berichtAbruf = 0;
async function ladeBerichte() {
  const abruf = ++berichtAbruf;
  const typ = bernichtTyp;
  const name = typ === 'kampf' ? 'Kampfberichte' : 'Spionageberichte';
  const alle = $('#btn-berichte-leeren');
  const status = $('#berichte-status');
  alle.disabled = true;
  alle.textContent = `Alle ${name} löschen`;
  status.textContent = '';
  $('#berichte-liste').textContent = 'Berichte werden geladen…';
  try {
    const j = await api('/api/berichte?typ=' + typ + '&limit=80');
    if (abruf !== berichtAbruf) return;
    const liste = j.berichte || [];
    async function loeschen(ids) {
      if (abruf !== berichtAbruf || j.konto !== aktivesKontoId) return ladeBerichte();
      const frage = ids.length === 1 ? 'Diesen Bericht' : `Alle ${ids.length} ${name} (auch ältere)`;
      if (!confirm(`${frage} aus dem Bot löschen? Im Hauptspiel bleiben die Nachrichten erhalten.`)) return;
      try {
        const r = await api('/api/berichte/loeschen', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ konto: j.konto, typ, ids })
        });
        if (abruf !== berichtAbruf) return;
        melde(`${r.geloescht} gelöscht` + (r.belegt ? ` · ${r.belegt} für laufende Raids behalten` : ''));
        await ladeBerichte();
      } catch (e) { status.textContent = '⚠️ ' + e.message; }
    }
    alle.disabled = !j.ids?.length;
    alle.onclick = () => loeschen(j.ids);
    if (j.ids?.length) status.textContent = `${liste.length} von ${j.ids.length} angezeigt`;
    const resStr = o => o ? `${fmt(o.metall || 0)} 🪨 · ${fmt(o.kristall || 0)} 💎 · ${fmt(o.tritium || 0)} ☄` : null;
    const schiffStr = o => o && Object.keys(o).length ? Object.entries(o).map(([k, n]) => fmt(n) + '× ' + k).join(', ') : null;
    $('#berichte-liste').innerHTML = liste.length ? liste.map(b => {
      const t = new Date(b.zeit).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const ziel = b.zielSys ? `${esc(b.zielSys)}:${b.zielPos}` : '—';
      const icon = b.typ === 'kampf' ? '⚔' : '🕵️';
      const badges = [];
      if (b.typ === 'kampf') {
        badges.push(b.eigenerAngriff ? '<span class="bericht-badge eigen">Eigener Angriff</span>' :
          '<span class="bericht-badge fremd">Gegnerischer Angriff</span>');
        if (b.sieger != null) {
          const sieg = b.sieger === true || b.sieger === (b.eigenerAngriff ? 'angreifer' : 'verteidiger');
          badges.push(`<span class="bericht-badge sieger">${b.sieger === 'unentschieden' ? 'Unentschieden' : sieg ? '✅ Sieg' : '💀 Niederlage'}</span>`);
        }
      }
      /* Kurz-Info-Zeilen mit echten Details */
      const details = [];
      if (resStr(b.beute)) details.push(`<div class="bericht-detail-zeile"><span>💰 Beute</span><b>${resStr(b.beute)}</b></div>`);
      if (resStr(b.kriegerBonus)) details.push(`<div class="bericht-detail-zeile"><span>🎖 Krieger-Bonus</span><b>${resStr(b.kriegerBonus)}</b></div>`);
      if (resStr(b.verluste)) details.push(`<div class="bericht-detail-zeile"><span>💀 Verluste</span><b>${resStr(b.verluste)}</b></div>`);
      if (resStr(b.truemmerfeld)) details.push(`<div class="bericht-detail-zeile"><span>♻ Trümmerfeld</span><b>${resStr(b.truemmerfeld)}</b></div>`);
      if (schiffStr(b.teilnehmer || b.verloreneSchiffe)) details.push(`<div class="bericht-detail-zeile"><span>🚀 Teilnehmer</span><b>${esc(schiffStr(b.teilnehmer || b.verloreneSchiffe))}</b></div>`);
      return `<details class="bericht-karte ${b.typ}" data-id="${esc(b.id)}">
        <summary class="bericht-summary">
          <span class="bericht-icon">${icon}</span>
          <span class="bericht-titel">${esc(b.titel || b.typ)}</span>
          <span class="bericht-meta">🎯 ${ziel}${b.zielBesitzer ? ' · 👤 ' + esc(String(b.zielBesitzer)) : ''} · 🕒 ${t}</span>
          <span class="bericht-badges">${badges.join('')}</span>
        </summary>
        <div class="bericht-aufklapp">
          ${details.join('') || '<div class="klein-text">Keine Detaildaten in diesem Bericht.</div>'}
          <div class="steuerleiste" style="margin-top:8px">
            <button class="knopf knopf-geistig klein" data-detail="${esc(b.id)}">📋 Vollständiger Bericht</button>
            <button class="knopf knopf-rot klein" data-bericht-loeschen>🗑 Löschen</button>
            ${b.typ === 'spionage' ? `<button class="knopf knopf-cyan klein" data-sim="${esc(b.id)}">⚔ Direkt simulieren</button>` : ''}
          </div>
        </div>
      </details>`;
    }).join('') : `<div class="panel">Keine ${name} vorhanden.</div>`;
    $$('#berichte-liste [data-bericht-loeschen]').forEach((btn, i) => {
      btn.onclick = () => loeschen([liste[i].id]);
    });
    $$('#berichte-liste [data-detail]').forEach(btn => btn.addEventListener('click', e => { e.preventDefault(); zeigeBerichtDetail(btn.dataset.detail); }));
    $$('#berichte-liste [data-sim]').forEach(btn => btn.addEventListener('click', e => { e.preventDefault(); zurSimMitBericht(_berichtCache[btn.dataset.sim]); }));
    window._berichtCache = Object.fromEntries(liste.map(b => [b.id, b]));
  } catch (e) {
    if (abruf === berichtAbruf) $('#berichte-liste').textContent = '⚠️ ' + e.message;
  }
}

function zeigeBerichtDetail(id) {
  const alle = (window._berichtCache && window._berichtCache[id]) || null;
  const lade = alle ? Promise.resolve(alle) : api('/api/berichte?typ=' + bernichtTyp + '&limit=200').then(j => (j.berichte || []).find(x => x.id === id));
  lade.then(b => {
    if (!b) return;
    const r = b.bericht || {};
    const resStr = o => o ? `${fmt(o.metall || 0)} 🪨 · ${fmt(o.kristall || 0)} 💎 · ${fmt(o.tritium || 0)} ☄` : null;
    const schiffStr = o => o && Object.keys(o).length ? Object.entries(o).map(([k, n]) => fmt(n) + '× ' + esc(k)).join(', ') : null;
    const abschnitt = (titel, wert) => wert ? `<div class="bericht-detail-zeile"><span>${titel}</span><b>${wert}</b></div>` : '';
    let html = `<div class="bericht-detail-head">${b.typ === 'kampf' ? '⚔' : '🕵️'} <b>${esc(b.titel || b.typ)}</b><div class="klein-text">🎯 ${esc(b.zielSys || '?')}:${b.zielPos}${b.zielBesitzer ? ' · 👤 ' + esc(String(b.zielBesitzer)) : ''} · 🕒 ${fmtZeit(b.zeit)}</div></div>`;
    html += abschnitt('💰 Beute', resStr(b.beute));
    html += abschnitt('🎖 Krieger-Bonus', resStr(b.kriegerBonus));
    html += abschnitt('💀 Verluste', resStr(b.verluste));
    html += abschnitt('♻ Trümmerfeld', resStr(b.truemmerfeld));
    if (r.flotte) html += abschnitt('🚀 Flotte', schiffStr(r.flotte));
    if (r.verteidigung) html += abschnitt('🛡 Verteidigung', schiffStr(r.verteidigung));
    if (r.gebaeude) html += abschnitt('🏗 Gebäude', Object.entries(r.gebaeude).filter(([, n]) => n > 0).map(([k, n]) => esc(k) + ' Lv.' + n).join(', '));
    if (r.ressourcen) html += abschnitt('📦 Ressourcen', resStr(r.ressourcen));
    if (r.forschung) html += abschnitt('🔬 Tech', Object.entries(r.forschung).map(([k, n]) => esc(k) + ' ' + n).join(', '));
    modal('Bericht ' + (b.zielSys ? b.zielSys + ':' + b.zielPos : ''), '<div class="bericht-detail">' + html + '</div>' +
      (b.typ === 'spionage' ? `<div class="steuerleiste" style="margin-top:12px"><button class="knopf knopf-cyan" id="btn-zur-sim">⚔ Direkt simulieren & Raid planen</button></div>` : ''));
    const z = $('#btn-zur-sim');
    if (z) z.addEventListener('click', () => { schliesseModal(); zurSimMitBericht(b); });
  });
}

/* Von einem (Spionage-)Bericht direkt in den Simulator wechseln + Verteidiger füllen */
async function zurSimMitBericht(b) {
  if (!b) return;
  /* Zur Simulator-Seite navigieren */
  window.kommandoSeite('simulator');
  if (!katalog) { try { katalog = await api('/api/katalog'); baueAngreiferFelder(); } catch (e) { /* ignore */ } }
  $('#sim-verteidiger-quelle').value = 'bericht';
  $('#sim-verteidiger-quelle').dispatchEvent(new Event('change'));
  await ladeBerichtWaehler();
  const sel = $('#sim-bericht-waehler');
  sel.value = b.id;
  sel.dispatchEvent(new Event('change'));
  letzterBerichtId = b.id;
  melde('⚔ Spionagebericht übernommen — jetzt simulieren');
}

async function ladeBerichtWaehler() {
  const sel = $('#sim-bericht-waehler');
  try {
    const j = await api('/api/berichte?typ=spionage&limit=200');
    const vorher = sel.value;
    sel.innerHTML = '<option value="">— Bericht wählen —</option>' + (j.berichte || []).map(b =>
      `<option value="${esc(b.id)}">${esc(b.titel || 'Spionage')} ${b.zielSys ? b.zielSys + ':' + b.zielPos : ''} ${new Date(b.zeit).toLocaleDateString('de-DE')}</option>`).join('');
    sel.value = vorher;
    if (!sel.value) letzterBerichtId = null;
  } catch (e) { /* ignore */ }
}

$('#sim-verteidiger-quelle').addEventListener('change', e => {
  letzterBerichtId = null;
  $('#sim-bericht-waehler').value = '';
  $('#sim-verteidiger-felder').innerHTML = '';
  $('#sim-bericht-waehler').style.display = e.target.value === 'bericht' ? '' : 'none';
  if (e.target.value === 'bericht') ladeBerichtWaehler();
  else manuelleVerteidigung();
});
function manuelleVerteidigung() {
  const leer = daten => Object.fromEntries(Object.keys(daten).map(k => [k, 0]));
  $('#sim-verteidiger-felder').innerHTML = `<div class="tech-zeile">${['metall', 'kristall', 'tritium'].map(k =>
    `<label>${k}<input type="number" min="0" value="0" id="v-${k}"></label>`).join('')}</div>
    <details><summary>Schiffe</summary>${schiffZeilen('v-schiff', leer(katalog.schiffe), katalog)}</details>
    <details><summary>Verteidigung</summary>${schiffZeilen('v-def', leer(katalog.verteidigung), katalog)}</details>`;
}
$('#sim-bericht-waehler').addEventListener('change', async e => {
  const id = e.target.value;
  letzterBerichtId = null;
  $('#sim-verteidiger-felder').innerHTML = '';
  if (!id) return;
  try {
    const j = await api('/api/berichte?typ=spionage&limit=200');
    const b = (j.berichte || []).find(x => x.id === id);
    if (!b || !b.bericht || e.target.value !== id) return;
    letzterBerichtId = id;
    const r = b.bericht;
    const fl = r.flotte || {}, vd = r.verteidigung || {}, rs = r.ressourcen || {};
    $('#sim-verteidiger-felder').innerHTML =
      `<div class="klein-text" style="margin-bottom:8px">Übernommen aus Spionagebericht${b.zielSys ? ' · ' + esc(b.zielSys + ':' + b.zielPos) : ''} (NPC: ${r.istNpc ? 'ja' : 'nein'})</div>` +
      schiffZeilen('v-schiff', fl, katalog) +
      '<div class="klein-text" style="margin:8px 0 4px">Verteidigung</div>' + schiffZeilen('v-def', vd, katalog) +
      `<div class="tech-zeile"><label>RS Metall<input type="number" id="v-metall" value="${rs.metall || 0}"></label><label>Kristall<input type="number" id="v-kristall" value="${rs.kristall || 0}"></label><label>Tritium<input type="number" id="v-tritium" value="${rs.tritium || 0}"></label></div>`;
  } catch (err) { /* ignore */ }
});

function schiffZeilen(prefix, daten, kat) {
  const keys = prefix === 'v-def' ? kat.verteidigung : kat.schiffe;
  const eintraege = Object.keys(daten || {});
  if (!eintraege.length) return '<div class="klein-text">keine Daten</div>';
  return eintraege.map(k => `<div class="schiff-zeile"><span class="schiff-name">${esc(keys[k]?.name || k)}</span><input type="number" min="0" data-${prefix}="${esc(k)}" value="${Number(daten[k]) || 0}"></div>`).join('');
}

function sammlle(prefix) {
  const out = {};
  $$('input[data-' + prefix + ']').forEach(i => { const n = Number(i.value); if (n > 0) out[i.getAttribute('data-' + prefix)] = n; });
  return out;
}

/* ---------- Simulation ---------- */
$('#btn-simulieren').addEventListener('click', async () => {
  simZuruecksetzen();
  const angreifer = { schiffe: {} };
  $$('input[data-schiff]').forEach(i => { const n = Number(i.value); if (n > 0) angreifer.schiffe[i.getAttribute('data-schiff')] = n; });
  if (!Object.keys(angreifer.schiffe).length) { melde('⚠️ Mindestens ein Angreifer-Schiff wählen'); return; }
  let eingabe;
  const quelle = $('#sim-verteidiger-quelle').value;
  if (quelle === 'bericht' && !letzterBerichtId) return melde('⚠️ Erst Spionagebericht wählen');
  if (quelle === 'bericht' && letzterBerichtId) {
    eingabe = { ausBerichtId: letzterBerichtId, angreifer };
  } else {
    eingabe = {
      angreifer,
      verteidiger: {
        schiffe: sammlle('v-schiff'), verteidigung: sammlle('v-def'),
        tech: { waffen: 0, schild: 0, panzerung: 0 },
        ressourcen: { metall: Number(($('#v-metall') || {}).value || 0), kristall: Number(($('#v-kristall') || {}).value || 0), tritium: Number(($('#v-tritium') || {}).value || 0) }
      }
    };
  }
  try {
    const r = await api('/api/simulieren', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eingabe, durchlaeufe: Number($('#sim-durchlaeufe').value) || 50 }) });
    if (!r.ok) { melde('⚠️ ' + (r.grund || 'Simulation fehlgeschlagen')); return; }
    letzteSim = r;
    zeigeSimErgebnis(r);
  } catch (e) { melde('⚠️ ' + e.message); }
});

function zeigeSimErgebnis(r) {
  $('#sim-ergebnis-panel').style.display = '';
  const q = r.quoten || {};
  const summe = o => (o.metall || 0) + (o.kristall || 0) + (o.tritium || 0);
  const b = r.bilanz || 0;
  $('#sim-ergebnis').innerHTML = `
    <div class="quoten">
      <span>🏆 Sieg Angreifer: <b>${Math.round((q.angreifer || 0) * 100)}%</b></span>
      <span>🛡 Sieg Verteidiger: <b>${Math.round((q.verteidiger || 0) * 100)}%</b></span>
      <span>⚖ Unentschieden: <b>${Math.round((q.unentschieden || 0) * 100)}%</b></span>
      <span>Runden Ø: ${r.rundenSchnitt}</span>
    </div>
    <table class="daten sim-ergebnis-tabelle">
      <tr><th></th><th>Metall</th><th>Kristall</th><th>Tritium</th></tr>
      <tr><td>💰 Beute Ø</td><td>${fmt((r.beute || {}).metall)}</td><td>${fmt((r.beute || {}).kristall)}</td><td>${fmt((r.beute || {}).tritium)}</td></tr>
      <tr><td>🎖 Krieger-Bonus Ø</td><td>${fmt((r.kriegerBonus || {}).metall)}</td><td>${fmt((r.kriegerBonus || {}).kristall)}</td><td>${fmt((r.kriegerBonus || {}).tritium)}</td></tr>
      <tr><td>💀 Verluste Angreifer Ø</td><td>${fmt(r.wertVerlustAngreifer?.metall)}</td><td>${fmt(r.wertVerlustAngreifer?.kristall)}</td><td>${fmt(r.wertVerlustAngreifer?.tritium)}</td></tr>
      <tr><td>♻ Trümmerfeld Ø</td><td>${fmt((r.truemmerfeld || {}).metall)}</td><td>${fmt((r.truemmerfeld || {}).kristall)}</td><td>—</td></tr>
    </table>
    <p>Bilanz (Beute+Bonus − Verluste): <span class="${b >= 0 ? 'bilanz-pos' : 'bilanz-neg'}">${fmt(b)} RS</span> · mit Trümmern: <span class="${(r.bilanzMitTruemmern || 0) >= 0 ? 'bilanz-pos' : 'bilanz-neg'}">${fmt(r.bilanzMitTruemmern)} RS</span></p>
    <div class="klein-text">Überlebende Angreifer: ${Object.entries(r.angreiferUeberlebt || {}).map(([k, n]) => fmt(n) + '× ' + k).join(', ') || 'keine'}</div>`;
}

/* ---------- Flottenmix aus dem aktuellen Bestand ---------- */
$('#btn-sim-auto').addEventListener('click', async () => {
  simZuruecksetzen();
  const planetKey = $('#sim-angreifer-planet').value;
  const konto = aktivesKontoId;
  const status = $('#sim-optimierung');
  if (!planetKey) { status.textContent = 'Bitte einen Startplaneten wählen.'; return; }
  const quelle = $('#sim-verteidiger-quelle').value;
  if (quelle === 'bericht' && !letzterBerichtId) { status.textContent = 'Bitte einen Spionagebericht wählen.'; return; }
  let body;
  if (quelle === 'bericht' && letzterBerichtId) {
    body = { ausBerichtId: letzterBerichtId };
  } else {
    body = {
      verteidiger: {
        schiffe: sammlle('v-schiff'), verteidigung: sammlle('v-def'),
        tech: { waffen: 0, schild: 0, panzerung: 0 },
        ressourcen: { metall: Number(($('#v-metall') || {}).value || 0), kristall: Number(($('#v-kristall') || {}).value || 0), tritium: Number(($('#v-tritium') || {}).value || 0) }
      }
    };
    if (!Object.keys(body.verteidiger.schiffe).length && !Object.keys(body.verteidiger.verteidigung).length && !Object.values(body.verteidiger.ressourcen).some(n => n > 0)) {
      melde('⚠️ Erst Verteidiger wählen oder Spionagebericht laden'); return;
    }
  }
  try {
    body.planetKey = planetKey;
    body.durchlaeufe = Number($('#sim-durchlaeufe').value) || 50;
    $('#btn-sim-auto').disabled = true;
    status.textContent = 'Vergleiche Flotten aus deinem Bestand…';
    const r = await api('/api/simulieren/empfehlung', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (konto !== aktivesKontoId || !status.textContent) return;
    if (!r.ok) {
      status.textContent = '⚠️ ' + r.grund;
      ladeAngreiferPlaneten();
      return;
    }
    $$('input[data-schiff]').forEach(i => { i.value = r.schiffe[i.dataset.schiff] || 0; });
    const mix = Object.entries(r.schiffe).map(([k, n]) => `${fmt(n)}× ${katalog.schiffe[k].name}`).join(', ');
    $('#sim-flotte-hinweis').textContent = 'Empfehlung aus dem aktuellen Bestand: ' + mix;
    const flug = r.flug ? `Flug: ${fmtDauer(r.flug.flugzeit)} je Strecke · ${fmt(r.flug.tritium)} Tritium gesamt` : 'Ohne Strecke: Flugkosten nicht berücksichtigt';
    status.innerHTML = `<b>${esc(r.planetName)} · ${esc(mix)}</b><br>${r.varianten} Varianten aus ${r.typen} Typen · ${r.ergebnis.durchlaeufe} Durchläufe im Finale<br>${flug} · Netto: <b>${fmt(r.netto)} RS</b><br>${r.sicher ? '✅' : '⚠️'} ${esc(r.hinweis)}`;
    letzteSim = r.ergebnis;
    zeigeSimErgebnis(letzteSim);
    ladeAngreiferPlaneten();
  } catch (e) { status.textContent = '⚠️ ' + e.message; }
  finally { $('#btn-sim-auto').disabled = false; }
});

/* ---------- Raid aus Simulation ---------- */
const RAID_TAGE = [['mo', 'Montag'], ['di', 'Dienstag'], ['mi', 'Mittwoch'], ['do', 'Donnerstag'], ['fr', 'Freitag'], ['sa', 'Samstag'], ['so', 'Sonntag']];
function raidHeuteTag() { return ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'][new Date().getDay()]; }

$('#btn-raid-aus-sim').addEventListener('click', () => {
  if (!letzteSim) { melde('⚠️ Erst simulieren'); return; }
  const heute = raidHeuteTag();
  modal('💾 Raid-Automation speichern', `
    <label>Angriffsflotte (aus Simulation)<div class="klein-text">${Object.entries(letzteSim.start.angreifer).map(([k, n]) => n + '× ' + k).join(', ')}</div></label>
    <label>Recycler-Flotte</label>
    <div id="raid-recycler-felder">${katalog ? Object.keys(katalog.schiffe).filter(k => /recycler/.test(k)).map(k => `<div class="schiff-zeile"><span class="schiff-name">${esc(katalog.schiffe[k].name || k)}</span><input type="number" min="0" data-recycler="${esc(k)}" value="${k === 'recycler' ? 10 : 0}"></div>`).join('') : ''}</div>
    <div class="tech-zeile">
      <label>Lead (s vor Recyclern)<input type="number" id="raid-lead" value="60" min="5" max="3600"></label>
      <label>Recycler-Geschw. %<input type="number" id="raid-recycler-prozent" value="100" min="10" max="100"></label>
      <label>Angriffs-Geschw. %<input type="number" id="raid-angriff-prozent" value="100" min="10" max="100"></label>
    </div>
    <label>Startplanet<input type="text" id="raid-startplanet" placeholder="sys_X_Y:Position" value="${esc($('#sim-angreifer-planet').value)}"></label>
    <label>Name<input type="text" id="raid-name" placeholder="optional"></label>
    <fieldset class="raid-zp-feld">
      <legend>🕵 Ablauf</legend>
      <label>Ablauf<select id="raid-ablauf">
        <option value="spionage" selected>🕵 Spionage → Sieg-Check → Angriff (empfohlen)</option>
        <option value="direkt">⚡ Direkt nach Zeitplan (klassisch: Recycler + Angriff)</option>
      </select></label>
      <div id="raid-spionage-felder" class="tech-zeile">
        <label>Sonden<input type="number" id="raid-sonden" value="10" min="1" max="100"></label>
        <label>Sieg-Schwelle %<input type="number" id="raid-schwelle" value="50" min="1" max="100"></label>
      </div>
      <div class="klein-text">Der Bot fliegt erst Spionage, prüft dann mit der echten Kampf-Simulation die Sieg-Chance — und greift erst an, wenn sie ≥ Schwelle ist (nur mit den vorhandenen Schiffen).</div>
    </fieldset>
    <fieldset class="raid-zp-feld">
      <legend>⏰ Zeitplaner</legend>
      <label class="check-zeile"><input type="checkbox" id="raid-zp-aktiv" checked> Automatisch zum Zeitpunkt starten (nur im Angriffsfenster, Rückflug vor Fenster-Ende)</label>
      <div class="tech-zeile">
        <label>Wochentag<select id="raid-zp-tag">${RAID_TAGE.map(([k, n]) => `<option value="${k}"${k === heute ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Uhrzeit<input type="time" id="raid-zp-uhr" value="18:00"></label>
      </div>
      <label class="check-zeile"><input type="checkbox" id="raid-zp-wieder"> Wöchentlich wiederholen</label>
    </fieldset>
    <div class="steuerleiste" style="margin-top:12px">
      <button class="knopf knopf-violett" id="btn-raid-speichern">💾 Speichern</button>
    </div>
    <div class="hinweis" style="margin-top:8px">Ziel wird aus dem letzten Spionagebericht übernommen. Nur NPC-Ziele sind für Auto-Raids gedacht — Spielerziele nur nach eigener Prüfung!</div>`);
  /* Ablauf-Felder ein-/ausblenden */
  const ablaufSel = $('#raid-ablauf');
  const zeigeAblaufFelder = () => { $('#raid-spionage-felder').style.display = ablaufSel.value === 'spionage' ? '' : 'none'; };
  ablaufSel.addEventListener('change', zeigeAblaufFelder);
  zeigeAblaufFelder();
  $('#btn-raid-speichern').addEventListener('click', async () => {
    if (!letzteSim) return;
    const ablauf = $('#raid-ablauf').value;
    const recycler = {};
    $$('input[data-recycler]').forEach(i => { const n = Number(i.value); if (n > 0) recycler[i.getAttribute('data-recycler')] = n; });
    if (!Object.keys(recycler).length && ablauf === 'direkt') { melde('⚠️ Recycler auswählen'); return; }
    /* Ziel aus letztem Bericht */
    let ziel = null;
    if (letzterBerichtId) {
      try {
        const j = await api('/api/berichte?typ=spionage&limit=200');
        const b = (j.berichte || []).find(x => x.id === letzterBerichtId);
        if (b) ziel = { zielSys: b.zielSys, zielPos: b.zielPos, beschreibung: b.titel };
      } catch (e) { /* ignore */ }
    }
    if (!ziel || !ziel.zielSys) { melde('⚠️ Kein Ziel — zuerst Spionagebericht wählen'); return; }
    try {
      await api('/api/raid', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name: $('#raid-name').value || undefined,
        zielSys: ziel.zielSys, zielPos: ziel.zielPos, zielBeschreibung: ziel.beschreibung,
        startPlanetKey: $('#raid-startplanet').value.trim(),
        angriffSchiffe: letzteSim.start.angreifer, recyclerSchiffe: recycler,
        leadSekunden: Number($('#raid-lead').value), recyclerProzent: Number($('#raid-recycler-prozent').value), angriffProzent: Number($('#raid-angriff-prozent').value),
        ablauf,
        sonden: Number($('#raid-sonden').value) || 10,
        siegSchwelle: Number($('#raid-schwelle').value) || 50,
        zeitplan: {
          aktiv: $('#raid-zp-aktiv').checked,
          wochentag: $('#raid-zp-tag').value,
          uhrzeit: $('#raid-zp-uhr').value || '18:00',
          wiederholen: $('#raid-zp-wieder').checked ? 'woechentlich' : 'einmal'
        }
      }) });
      melde('💾 Raid gespeichert — auf ☄ Raids zum Planen/Starten');
      schliesseModal();
      document.querySelector('.nav-knopf[data-seite="raids"]').click();
    } catch (e) { melde('⚠️ ' + e.message); }
  });
});

/* ---------- Raids-Liste (mit Zeitplaner-Integration) ---------- */
const RAID_TAG_UI = [['mo', 'Mo'], ['di', 'Di'], ['mi', 'Mi'], ['do', 'Do'], ['fr', 'Fr'], ['sa', 'Sa'], ['so', 'So']];
const RAID_STATUS_LABEL = { gespeichert: 'Gespeichert', aktiv: 'Aktiv', fertig: 'Fertig', fehlgeschlagen: 'Fehler' };
function raidZeitFmt(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'][d.getDay()] + ' ' +
    String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
$('#btn-raids-aktualisieren').addEventListener('click', ladeRaids);
/* Spionage-First: Phase des laufenden Raids als Statuszeile */
function raidPhaseZeile(r) {
  if (r.ablauf === 'direkt') return '';
  if (r.status !== 'aktiv') {
    return r.siegCheck && !r.siegCheck.ok
      ? `<div class="raid-ztp-status rot">❌ Sieg-Check: nur ${r.siegCheck.chance} % Sieg-Chance (Schwelle ${r.siegCheck.schwelle} %) — kein Angriff</div>` : '';
  }
  const sc = r.siegCheck;
  if (r.phase === 'sonden') return `<div class="raid-ztp-status amber">🕵 Spionage: ${esc(r.hinweis || 'Sonden werden vorbereitet…')}</div>`;
  if (r.phase === 'bericht') return `<div class="raid-ztp-status amber">📨 ${esc(r.hinweis || 'Warte auf Spionagebericht…')}</div>`;
  if (r.phase === 'siegcheck') return '<div class="raid-ztp-status amber">🔍 Sieg-Check wird simuliert…</div>';
  if (r.phase === 'angriff') return `<div class="raid-ztp-status gruen">✅ Sieg-Chance ${sc ? sc.chance : '?'} % ≥ ${sc ? sc.schwelle : '?'} % — ⚔ Angriff fliegt</div>`;
  return '';
}
async function ladeRaids() {
  try {
    const j = await api('/api/raid');
    const raids = (j.raids || []).slice().reverse();
    $('#raid-liste').innerHTML = raids.length ? raids.map(r => {
      const p = r.planUebersicht || {};
      const z = r.zeitplan || {};
      const info = r.zeitplanInfo || {};
      const ztpZeile = z.aktiv
        ? (info.passt === false
            ? `<div class="raid-ztp-status rot">⚠️ Startblockiert: ${esc(info.grund || info.label || '?')}</div>`
            : info.warten
              ? `<div class="raid-ztp-status amber">⏳ Wartet bis ${raidZeitFmt(info.wartenBis)} (Angriffsfenster starts)</div>`
              : `<div class="raid-ztp-status gruen">✅ Nächster Start: ${raidZeitFmt(z.faelligUm)} — passt ins aktuelle Angriffsfenster</div>`)
        : '<div class="raid-ztp-status">⏸ Zeitplaner aus — nur manuell startbar</div>';
      const phZeile = raidPhaseZeile(r);
      const ablaufChip = r.ablauf === 'direkt'
        ? '<span class="raid-ablauf direkt">⚡ Direkt</span>'
        : '<span class="raid-ablauf spionage">🕵 Spionage-First</span>';
      return `<div class="panel raid-karte ${esc(r.status)}" data-raid="${esc(r.id)}">
        <div class="planet-kopf">
          <span class="planet-name">☄ ${esc(r.name)}</span>
          ${ablaufChip}
          <span class="raid-badge ${esc(r.status)}">${esc(RAID_STATUS_LABEL[r.status] || r.status)}${z.aktiv && r.status === 'gespeichert' ? ' · ⏰ geplant' : ''}</span>
        </div>
        <div class="klein-text">🎯 ${esc(r.zielSys)}:${r.zielPos} ${esc(r.zielBeschreibung || '')} · Start: ${esc(r.startPlanetKey)}${r.ablauf !== 'direkt' ? ` · 🕵 ${r.sonden || 10} Sonden · Schwelle ${r.siegSchwelle || 50} %` : ''}</div>
        <div class="klein-text">⚔ ${Object.entries(r.angriffSchiffe).map(([k, n]) => n + '× ' + k).join(', ')} · 🚛 ${Object.entries(r.recyclerSchiffe).map(([k, n]) => n + '× ' + k).join(', ')}</div>
        ${r.status === 'aktiv' && p.recyclerAnkunft ? `<div class="raid-zeit">Recycler-Ankunft ${fmtZeit(p.recyclerAnkunft)} · Angriff ${fmtZeit(p.angriffAnkunft)}</div>` : ''}
        ${phZeile}
        ${r.hinweis && !phZeile ? `<div class="bau-info">⚠ ${esc(r.hinweis)}</div>` : ''}
        <fieldset class="raid-zp-feld">
          <legend>⏰ Zeitplan</legend>
          <div class="raid-zp-zeilen">
            <label class="check-zeile"><input type="checkbox" data-zp="aktiv" ${z.aktiv ? 'checked' : ''}> Auto-Start</label>
            <label>Tag<select data-zp="wochentag">${RAID_TAG_UI.map(([k, n]) => `<option value="${k}"${k === z.wochentag ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
            <label>Uhrzeit<input type="time" data-zp="uhrzeit" value="${esc(z.uhrzeit || '18:00')}"></label>
            <label class="check-zeile"><input type="checkbox" data-zp="wieder" ${z.wiederholen === 'woechentlich' ? 'checked' : ''}> Wöchentlich</label>
          </div>
          ${ztpZeile}
        </fieldset>
        <div class="steuerleiste" style="margin:8px 0 0">
          <button class="knopf knopf-gruen" data-zp-speichern="${esc(r.id)}">💾 Zeitplan übernehmen</button>
          ${r.status === 'aktiv' ? `<button class="knopf" data-stopp="${esc(r.id)}" title="Weitere Phasen abbrechen; gesendete Schiffe fliegen weiter">⏹ Stoppen</button>` : ''}
          ${r.status !== 'aktiv' ? `<button class="knopf" data-start="${esc(r.id)}">▶ Sofort starten</button>` : ''}
          ${r.status !== 'aktiv' ? `<button class="knopf knopf-rot" data-loesche="${esc(r.id)}">🗑</button>` : ''}
        </div>
      </div>`;
    }).join('') : '<div class="panel">Keine Raids gespeichert. Im ⚔ Simulator einen Spionagebericht simulieren und als Raid speichern.</div>';

    /* Zeitplan speichern (inline pro Karte) */
    $$('[data-zp-speichern]').forEach(b => b.addEventListener('click', async () => {
      const karte = b.closest('[data-raid]');
      const id = b.dataset.zpSpeichern;
      const wert = sel => { const el = karte.querySelector(`[data-zp="${sel}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined; };
      try {
        await api('/api/raid/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          zeitplan: {
            aktiv: !!wert('aktiv'),
            wochentag: wert('wochentag') || 'mo',
            uhrzeit: wert('uhrzeit') || '18:00',
            wiederholen: wert('wieder') ? 'woechentlich' : 'einmal'
          }
        }) });
        melde('⏰ Zeitplan übernommen');
        ladeRaids();
      } catch (e) { melde('⚠️ ' + e.message); }
    }));
    $$('[data-start]').forEach(b => b.addEventListener('click', async () => {
      try { await api('/api/raid/' + b.dataset.start + '/starten', { method: 'POST' }); melde('▶ Raid gestartet'); ladeRaids(); }
      catch (e) { melde('⚠️ ' + e.message); }
    }));
    $$('[data-stopp]').forEach(b => b.addEventListener('click', async () => {
      try { await api('/api/raid/' + b.dataset.stopp + '/stopp', { method: 'POST' }); melde('⏹ Raid gestoppt'); ladeRaids(); }
      catch (e) { melde('⚠️ ' + e.message); }
    }));
    $$('[data-loesche]').forEach(b => b.addEventListener('click', async () => {
      try { await api('/api/raid/' + b.dataset.loesche, { method: 'DELETE' }); ladeRaids(); }
      catch (e) { melde('⚠️ ' + e.message); }
    }));
  } catch (e) { /* ignore */ }
}

/* ---------- Modal ---------- */
function modal(titel, inhalt) {
  schliesseModal();
  const ov = document.createElement('div');
  ov.className = 'modal-overlay'; ov.id = 'dyn-modal';
  ov.innerHTML = `<div class="modal" style="width:460px;max-height:80vh;overflow-y:auto"><div class="modal-titel">${esc(titel)}</div>${inhalt}</div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) schliesseModal(); });
}
function schliesseModal() { const m = $('#dyn-modal'); if (m) m.remove(); }
window.modal = modal; window.schliesseModal = schliesseModal;
