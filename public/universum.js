/* universum.js — Universum-Scanner: alle Spieler, Planeten mit Koordinaten, Trümmerfelder */
'use strict';
/* Hinweis: $, $$, api, fmt, fmtZeit, esc, melde kommen aus app.js (global). */

let scanDaten = null;

async function scanInit() {
  /* Gespeicherten Scan zeigen, falls vorhanden */
  if (!scanDaten) {
    try {
      const j = await api('/api/universum/scan');
      if (j && j.ok && j.spieler) {
        scanDaten = j;
        scanZeige(j);
        $('#scan-info').textContent = (j.gespeichert ? 'Gespeicherter Scan' : 'Scan') + ' · ' + new Date(j.zeit).toLocaleString('de-DE');
      } else {
        $('#scan-info').textContent = 'Noch kein Scan — jetzt starten.';
      }
    } catch (e) { /* ignore */ }
  }
}

$('#btn-scan-start').addEventListener('click', async () => {
  const btn = $('#btn-scan-start');
  btn.disabled = true;
  $('#scan-info').textContent = '⏳ Scanne das gesamte Universum…';
  try {
    const j = await api('/api/universum/scan', { method: 'POST' });
    if (!j.ok) throw new Error(j.fehler || 'Scan fehlgeschlagen');
    scanDaten = j;
    scanZeige(j);
    $('#scan-info').textContent = 'Scan · ' + new Date(j.zeit).toLocaleString('de-DE') + ' · gespeichert ✔';
    melde('🔭 Universum gescannt: ' + j.spieler.length + ' Spieler, ' + j.planetenGesamt + ' Planeten');
  } catch (e) {
    $('#scan-info').textContent = '⚠️ ' + e.message;
    melde('⚠️ Scan fehlgeschlagen: ' + e.message);
  }
  btn.disabled = false;
});

/* ---------- Spielerliste + Suche ---------- */
function scanSpielerKarte(sp, i) {
  const badge = sp.ki ? '<span class="scan-badge ki">🤖 KI</span>' : '<span class="scan-badge Echt">🧑 Echtspieler</span>';
  const istIch = scanDaten && scanDaten.eigeneId && sp.besitzer === scanDaten.eigeneId;
  return `<details class="scan-spieler ${sp.ki ? 'ist-ki' : 'ist-echt'}" data-si="${i}" data-name="${esc((sp.name || '').toLowerCase())}" data-id="${esc(String(sp.besitzer).toLowerCase())}">
    <summary>
      <span class="scan-name">${esc(sp.name)}${istIch ? ' <span class="scan-badge Echt">DU</span>' : ''}</span> ${badge}
      <span class="klein-text">· ${sp.planeten.length} Planeten${sp.name === sp.besitzer ? ' · <code>' + esc(sp.besitzer) + '</code>' : ''}</span>
    </summary>
    <div class="scan-planeten">
      ${sp.planeten.map(p => `<div class="scan-planet-zeile" data-koor="${esc((p.sysKey + ':' + p.pos).toLowerCase())}">
        <span>🪐 ${esc(p.name || 'Planet ' + p.pos)} <span class="klein-text">(${esc(p.sysKey)}:${p.pos})</span></span>
        ${p.truemmerfeld ? `<span class="klein-text">♻ ${fmt(p.truemmerfeld.metall)} 🪨 ${fmt(p.truemmerfeld.kristall)} 💎</span>` : ''}
        <button class="scan-zu-ap" data-ap-sys="${esc(p.sysKey)}" data-ap-pos="${p.pos}" data-ap-typ="${sp.ki ? 'ki' : 'spieler'}" title="Zum Angriffsplan hinzufügen">🎯</button>
      </div>`).join('')}
    </div>
  </details>`;
}

let scanFilter = 'alle';   /* alle | echt | ki */

function scanZeigeSpieler() {
  if (!scanDaten) return;
  const q = ($('#scan-suche').value || '').trim().toLowerCase();
  const alle = scanDaten.spieler || [];
  let list = alle;
  if (scanFilter === 'echt') list = alle.filter(s => !s.ki);
  else if (scanFilter === 'ki') list = alle.filter(s => s.ki);
  if (q) list = list.filter(sp => {
    if ((sp.name || '').toLowerCase().includes(q)) return true;
    if (String(sp.besitzer).toLowerCase().includes(q)) return true;
    /* Koordinaten-Suche: sys:pos in den Planeten */
    if (sp.planeten.some(p => (p.sysKey + ':' + p.pos).toLowerCase().includes(q))) return true;
    return false;
  });
  /* Echtspieler zuerst, dann KI — jeweils nach Planetenzahl (sortiert vom Server) */
  list = [...list].sort((a, b) => (a.ki ? 1 : 0) - (b.ki ? 1 : 0));
  $('#scan-spieler-liste').innerHTML = list.length
    ? list.map((sp) => scanSpielerKarte(sp, alle.indexOf(sp))).join('')
    : '<div class="klein-text">Keine Treffer für „' + esc(q) + '“' + (scanFilter !== 'alle' ? ' in dieser Kategorie' : '') + '.</div>';
  $('#scan-spieler-anzahl').textContent = (q || scanFilter !== 'alle') ? list.length + ' / ' + alle.length : alle.length;
  /* Bei eindeutigem Treffer automatisch aufklappen */
  if ((q || scanFilter !== 'alle') && list.length === 1) {
    const d = $('#scan-spieler-liste .scan-spieler');
    if (d) d.open = true;
  }
}

$('#scan-suche').addEventListener('input', scanZeigeSpieler);
/* 🎯-Button: Planet direkt in den Angriffsplan legen */
$('#scan-spieler-liste').addEventListener('click', e => {
  const b = e.target.closest('.scan-zu-ap');
  if (!b) return;
  e.preventDefault();
  if (window.zuAngriffsplan) window.zuAngriffsplan(b.dataset.apSys, Number(b.dataset.apPos), b.dataset.apTyp);
});
$$('#scan-filter .scan-chip').forEach(chip => chip.addEventListener('click', () => {
  scanFilter = chip.dataset.filter;
  $$('#scan-filter .scan-chip').forEach(c => c.classList.toggle('aktiv', c === chip));
  scanZeigeSpieler();
}));

function scanZeige(j) {
  /* Statistik-Zeilen — mit Unterscheidung KI vs. echte Spieler */
  const alle = j.spieler || [];
  const kiAnzahl = alle.filter(s => s.ki).length;
  const echtAnzahl = alle.length - kiAnzahl;
  $('#scan-stats').innerHTML =
    `<span class="kennzeichen">🌌 ${fmt(j.systeme)} Systeme</span>` +
    `<span class="kennzeichen">🪐 ${fmt(j.planetenGesamt)} Planeten</span>` +
    `<span class="kennzeichen echt">🧑 ${fmt(echtAnzahl)} echte Spieler</span>` +
    `<span class="kennzeichen ki">🤖 ${fmt(kiAnzahl)} KI</span>` +
    `<span class="kennzeichen">🤖 ${fmt(j.npcPlaneten)} NPC-Planeten</span>` +
    `<span class="kennzeichen">⚪ ${fmt(j.unbewohntePlaneten)} unbewohnt</span>` +
    `<span class="kennzeichen">♻ ${Object.keys(j.truemmerfelder || {}).length} Trümmerfelder</span>`;
  $('#scan-tf-anzahl').textContent = Object.keys(j.truemmerfelder || {}).length;
  scanZeigeSpieler();

  /* Trümmerfelder */
  const tfs = j.truemmerfelder || {};
  const keys = Object.keys(tfs);
  $('#scan-tf-liste').innerHTML = keys.length ? '<table class="daten"><tr><th>Koordinate</th><th>🪨 Metall</th><th>💎 Kristall</th><th>Gesamt</th></tr>' +
    keys.sort((a, b) => (tfs[b].metall + tfs[b].kristall) - (tfs[a].metall + tfs[a].kristall)).map(k => {
      const t = tfs[k];
      return `<tr><td>${esc(k)}</td><td>${fmt(t.metall)}</td><td>${fmt(t.kristall)}</td><td>${fmt(t.metall + t.kristall)}</td></tr>`;
    }).join('') + '</table>'
    : '<div class="klein-text">Keine Trümmerfelder im Scan.</div>';
}

window.scanInit = scanInit;