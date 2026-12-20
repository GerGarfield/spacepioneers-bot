/* warteschlange.js — Warteschlangen-UI: Forschung, Gebäude, Schiffe.
   Server-seitig wird die Queue persistent gespeichert; der Bot arbeitet sie ab,
   sobald ein Platz frei ist und die Ressourcen reichen (sonst WARTEN). */
'use strict';
/* Hinweis: $, $$, api, esc, melde kommen aus app.js (global). katalog aus simulieren.js,
   fallback: eigener Abruf. */

let wsKatalog = null;   // { schiffe, gebaeude, forschung }
let wsPlaneten = [];    // [{ key, name }]
let wsZustand = null;   // { forschung: [], gebaeude: {}, schiffe: {} }

async function wsInit() {
  try {
    if (!wsKatalog) wsKatalog = await api('/api/katalog');
    const s = await api('/api/spielstand');
    wsPlaneten = (s.planeten || []).map(p => ({ key: p.key, name: p.name }));
    wsZustand = await api('/api/warteschlange');
    wsZeichne();
  } catch (e) { /* ignore */ }
}
window.wsInit = wsInit;

function wsPlanetName(key) {
  const p = wsPlaneten.find(x => x.key === key);
  return p ? p.name : key;
}

async function wsSpeichern(teilZustand) {
  Object.assign(wsZustand, teilZustand);
  try {
    const r = await api('/api/warteschlange', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(wsZustand)
    });
    if (r.warteschlange) wsZustand = r.warteschlange;
    wsZeichne();
  } catch (e) { melde('⚠️ ' + e.message); }
}

function wsZeichne() {
  /* --- Forschung --- */
  const fListe = wsZustand.forschung || [];
  $('#ws-forschung-liste').innerHTML = fListe.length ? fListe.map((k, i) => `
    <div class="ws-eintrag">
      <span class="ws-pos">${i + 1}.</span>
      <span class="ws-text">🔬 ${esc((wsKatalog.forschung[k] && wsKatalog.forschung[k].name) || k)}</span>
      <span class="ws-aktionen">
        ${i > 0 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="hoch" data-i="${i}" title="nach oben">▲</button>` : ''}
        ${i < fListe.length - 1 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="runter" data-i="${i}" title="nach unten">▼</button>` : ''}
        <button class="knopf knopf-rot ws-for-loesch" data-i="${i}" title="entfernen">✕</button>
      </span>
    </div>`).join('') : '<div class="klein-text">Keine Forschung eingereiht.</div>';

  const foSel = $('#ws-forschung-neu');
  const vorhanden = new Set(fListe);
  foSel.innerHTML = (wsKatalog.forschung ? Object.keys(wsKatalog.forschung) : [])
    .filter(k => !vorhanden.has(k))
    .map(k => `<option value="${esc(k)}">${esc(wsKatalog.forschung[k].name || k)}</option>`).join('');

  /* --- Gebäude --- */
  const gListe = wsZustand.gebaeude || {};
  let gHtml = '';
  for (const pk in gListe) {
    if (!gListe[pk].length) continue;
    gHtml += `<div class="ws-planet-gruppe"><div class="ws-planet-titel">🪐 ${esc(wsPlanetName(pk))}</div>` +
      gListe[pk].map((k, i) => `
        <div class="ws-eintrag">
          <span class="ws-pos">${i + 1}.</span>
          <span class="ws-text">🏗️ ${esc((wsKatalog.gebaeude[k] && wsKatalog.gebaeude[k].name) || k)}</span>
          <span class="ws-aktionen">
            ${i > 0 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="hoch" data-plan="${esc(pk)}" data-i="${i}" title="nach oben">▲</button>` : ''}
            ${i < gListe[pk].length - 1 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="runter" data-plan="${esc(pk)}" data-i="${i}" title="nach unten">▼</button>` : ''}
            <button class="knopf knopf-rot ws-geb-loesch" data-plan="${esc(pk)}" data-i="${i}" title="entfernen">✕</button>
          </span>
        </div>`).join('') + '</div>';
  }
  $('#ws-gebaeude-liste').innerHTML = gHtml || '<div class="klein-text">Keine Gebäude eingereiht.</div>';

  const gbSel = $('#ws-gebaeude-neu');
  gbSel.innerHTML = wsKatalog.gebaeude ? Object.keys(wsKatalog.gebaeude)
    .map(k => `<option value="${esc(k)}">${esc(wsKatalog.gebaeude[k].name || k)}</option>`).join('') : '';
  $('#ws-planet-waehler').innerHTML = wsPlaneten
    .map(p => `<option value="${esc(p.key)}">🪐 ${esc(p.name)} (${esc(p.key)})</option>`).join('');

  /* --- Schiffe --- */
  const sListe = wsZustand.schiffe || {};
  let sHtml = '';
  for (const pk in sListe) {
    if (!sListe[pk].length) continue;
    sHtml += `<div class="ws-planet-gruppe"><div class="ws-planet-titel">🪐 ${esc(wsPlanetName(pk))}</div>` +
      sListe[pk].map((a, i) => `
        <div class="ws-eintrag">
          <span class="ws-pos">${i + 1}.</span>
          <span class="ws-text">🚀 ${a.menge}× ${esc((wsKatalog.schiffe[a.key] && wsKatalog.schiffe[a.key].name) || a.key)}</span>
          <span class="ws-aktionen">
            ${i > 0 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="hoch" data-schiff-plan="${esc(pk)}" data-i="${i}" title="nach oben">▲</button>` : ''}
            ${i < sListe[pk].length - 1 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="runter" data-schiff-plan="${esc(pk)}" data-i="${i}" title="nach unten">▼</button>` : ''}
            <button class="knopf knopf-rot ws-schiff-loesch" data-plan="${esc(pk)}" data-i="${i}" title="entfernen">✕</button>
          </span>
        </div>`).join('') + '</div>';
  }
  $('#ws-schiff-liste').innerHTML = sHtml || '<div class="klein-text">Keine Schiffsaufträge eingereiht.</div>';

  const shSel = $('#ws-schiff-neu');
  shSel.innerHTML = wsKatalog.schiffe ? Object.keys(wsKatalog.schiffe)
    .filter(k => wsKatalog.schiffe[k].kosten)
    .map(k => `<option value="${esc(k)}">${esc(wsKatalog.schiffe[k].name || k)}</option>`).join('') : '';
  $('#ws-planet-waehler-schiffe').innerHTML = wsPlaneten
    .map(p => `<option value="${esc(p.key)}">🪐 ${esc(p.name)} (${esc(p.key)})</option>`).join('');

  /* --- Verteidigung --- */
  const vListe = wsZustand.verteidigung || {};
  let vHtml = '';
  for (const pk in vListe) {
    if (!vListe[pk].length) continue;
    vHtml += `<div class="ws-planet-gruppe"><div class="ws-planet-titel">🪐 ${esc(wsPlanetName(pk))}</div>` +
      vListe[pk].map((a, i) => `
        <div class="ws-eintrag">
          <span class="ws-pos">${i + 1}.</span>
          <span class="ws-text">🛡 ${a.menge}× ${esc((wsKatalog.verteidigung && wsKatalog.verteidigung[a.key] && wsKatalog.verteidigung[a.key].name) || a.key)}</span>
          <span class="ws-aktionen">
            ${i > 0 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="hoch" data-vert-plan="${esc(pk)}" data-i="${i}" title="nach oben">▲</button>` : ''}
            ${i < vListe[pk].length - 1 ? `<button class="knopf knopf-geistig ws-pfeil" data-for="runter" data-vert-plan="${esc(pk)}" data-i="${i}" title="nach unten">▼</button>` : ''}
            <button class="knopf knopf-rot ws-vert-loesch" data-plan="${esc(pk)}" data-i="${i}" title="entfernen">✕</button>
          </span>
        </div>`).join('') + '</div>';
  }
  $('#ws-verteidigung-liste').innerHTML = vHtml || '<div class="klein-text">Keine Verteidigung eingereiht.</div>';

  const vtSel = $('#ws-verteidigung-neu');
  vtSel.innerHTML = wsKatalog.verteidigung ? Object.keys(wsKatalog.verteidigung)
    .map(k => `<option value="${esc(k)}">${esc(wsKatalog.verteidigung[k].name || k)}</option>`).join('') : '';
  $('#ws-planet-waehler-verteidigung').innerHTML = wsPlaneten
    .map(p => `<option value="${esc(p.key)}">🪐 ${esc(p.name)} (${esc(p.key)})</option>`).join('');

  wsVerdrahte();
}

function wsVerdrahte() {
  /* Forschung */
  $('#btn-ws-forschung-add').onclick = () => {
    const k = $('#ws-forschung-neu').value;
    if (!k) return;
    wsSpeichern({ forschung: (wsZustand.forschung || []).concat([k]) });
  };
  $$('.ws-for-loesch').forEach(b => b.onclick = () => {
    const f = wsZustand.forschung.slice(); f.splice(Number(b.dataset.i), 1);
    wsSpeichern({ forschung: f });
  });
  $$('.ws-forschung-liste .ws-pfeil').forEach(b => b.onclick = () => {
    const f = wsZustand.forschung.slice();
    const i = Number(b.dataset.i), j = b.dataset.for === 'hoch' ? i - 1 : i + 1;
    [f[i], f[j]] = [f[j], f[i]];
    wsSpeichern({ forschung: f });
  });
  /* Gebäude */
  $('#btn-ws-gebaeude-add').onclick = () => {
    const pk = $('#ws-planet-waehler').value, k = $('#ws-gebaeude-neu').value;
    if (!pk || !k) return;
    const g = Object.assign({}, wsZustand.gebaeude);
    g[pk] = (g[pk] || []).concat([k]);
    wsSpeichern({ gebaeude: g });
  };
  $$('.ws-geb-loesch').forEach(b => b.onclick = () => {
    const pk = b.dataset.plan, g = Object.assign({}, wsZustand.gebaeude);
    g[pk] = g[pk].slice(); g[pk].splice(Number(b.dataset.i), 1);
    if (!g[pk].length) delete g[pk];
    wsSpeichern({ gebaeude: g });
  });
  $$('#ws-gebaeude-liste .ws-pfeil').forEach(b => b.onclick = () => {
    const pk = b.dataset.plan, g = Object.assign({}, wsZustand.gebaeude);
    const l = g[pk].slice();
    const i = Number(b.dataset.i), j = b.dataset.for === 'hoch' ? i - 1 : i + 1;
    [l[i], l[j]] = [l[j], l[i]];
    g[pk] = l;
    wsSpeichern({ gebaeude: g });
  });
  /* Schiffe */
  $('#btn-ws-schiff-add').onclick = () => {
    const pk = $('#ws-planet-waehler-schiffe').value, key = $('#ws-schiff-neu').value;
    const menge = Math.max(1, Number($('#ws-schiff-menge').value) || 1);
    if (!pk || !key) return;
    const s = Object.assign({}, wsZustand.schiffe);
    s[pk] = (s[pk] || []).concat([{ key, menge }]);
    wsSpeichern({ schiffe: s });
  };
  $$('.ws-schiff-loesch').forEach(b => b.onclick = () => {
    const pk = b.dataset.plan, s = Object.assign({}, wsZustand.schiffe);
    s[pk] = s[pk].slice(); s[pk].splice(Number(b.dataset.i), 1);
    if (!s[pk].length) delete s[pk];
    wsSpeichern({ schiffe: s });
  });
  $$('#ws-schiff-liste .ws-pfeil').forEach(b => b.onclick = () => {
    const pk = b.dataset.schiffPlan, s = Object.assign({}, wsZustand.schiffe);
    const l = s[pk].slice();
    const i = Number(b.dataset.i), j = b.dataset.for === 'hoch' ? i - 1 : i + 1;
    [l[i], l[j]] = [l[j], l[i]];
    s[pk] = l;
    wsSpeichern({ schiffe: s });
  });
  /* Verteidigung */
  $('#btn-ws-verteidigung-add').onclick = () => {
    const pk = $('#ws-planet-waehler-verteidigung').value, key = $('#ws-verteidigung-neu').value;
    const menge = Math.max(1, Number($('#ws-verteidigung-menge').value) || 1);
    if (!pk || !key) return;
    const v = Object.assign({}, wsZustand.verteidigung);
    v[pk] = (v[pk] || []).concat([{ key, menge }]);
    wsSpeichern({ verteidigung: v });
  };
  $$('.ws-vert-loesch').forEach(b => b.onclick = () => {
    const pk = b.dataset.plan, v = Object.assign({}, wsZustand.verteidigung);
    v[pk] = v[pk].slice(); v[pk].splice(Number(b.dataset.i), 1);
    if (!v[pk].length) delete v[pk];
    wsSpeichern({ verteidigung: v });
  });
  $$('#ws-verteidigung-liste .ws-pfeil').forEach(b => b.onclick = () => {
    const pk = b.dataset.vertPlan, v = Object.assign({}, wsZustand.verteidigung);
    const l = v[pk].slice();
    const i = Number(b.dataset.i), j = b.dataset.for === 'hoch' ? i - 1 : i + 1;
    [l[i], l[j]] = [l[j], l[i]];
    v[pk] = l;
    wsSpeichern({ verteidigung: v });
  });
}