/* universum.js — Universum-Scanner: alle Spieler, Planeten mit Koordinaten, Trümmerfelder */
'use strict';
/* Hinweis: $, $$, api, fmt, fmtZeit, esc, melde kommen aus app.js (global). */

let scanDaten = null;
let scanKonto = null;
let inaktivAbruf=0, inaktivListe=[], inaktivStand='';
function farmProfil(p) {
  const b=p.bericht;
  const werte=x=>x?Object.entries(x).filter(([,n])=>n>0).map(([k,n])=>`${esc(k)}: ${fmt(n)}`).join(' · ') || 'Keine':'Unbekannt';
  return `<details class="farm-profil"><summary>Spionage & Kämpfe (${p.historie.length})</summary>
    ${b?`<p>Bericht ${fmtZeit(b.zeit)} · ${werte(b.lager)}</p>Flotte: ${werte(b.flotte)}<br>Abwehr: ${werte(b.abwehr)}`:'Kein gespeicherter Spionagebericht.'}
    ${p.historie.map(e=>`<p>${fmtZeit(e.zeit)} · ${e.sieg?'Sieg':'Kein Sieg'} · Beute ${fmt(e.beute)} · Verlust ${fmt(e.verlust)} · Netto ${fmt(e.netto)}${e.kosten==null?' (ohne Flugkosten)':''}</p>`).join('')}</details>`;
}
function farmAktion(p) {
  const knopf=(art,text)=>`<button class="knopf" data-farm="${art}" data-ort-key="${esc(p.key)}" data-eigner="${esc(p.besitzer)}">${text}</button>`;
  return (p.freigabe?knopf('entfernen','Freigabe entziehen'):p.inaktiv?knopf('freigeben','Zur Farmliste'):'')+
    (p.inaktiv?knopf('sonde','Einmal spionieren'):'');
}
async function farmKlick(e,konto,neu) {
  const b=e.target.closest('[data-farm]');
  if (!b || konto!==aktivesKontoId) return;
  const {farm:aktion,ortKey:key,eigner:besitzer}=b.dataset;
  const start=aktion==='sonde' && b.closest('#gal-inaktiv')?$('#farm-start').value:undefined;
  if (aktion==='freigeben' && !confirm(`${key} für automatische Angriffe bei bestätigter Inaktivität freigeben?`)) return;
  if (aktion==='sonde' && !confirm(`Einzelspionage ${start?'ab '+start:'ab freigegebenem Startplanet'} auf ${key} für den nächsten zulässigen Bot-Lauf vormerken? Gültig für 15 Minuten. Der Auftrag selbst löst keinen Angriff aus.`)) return;
  b.disabled=true;
  try {
    const r=await api('/api/plus/farmziel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({aktion,key,besitzer,start})});
    if (konto!==aktivesKontoId || !b.isConnected) return;
    if (!r.ok) throw new Error('Auftrag nicht übernommen.');
    melde(aktion==='sonde'?'Sonde vorgemerkt.':'Farmliste aktualisiert.');
    neu();
  } catch(err) {melde(err.message);}
  finally {b.disabled=false;}
}

function zeigeInaktiveSpieler() {
  if (!inaktivStand || scanKonto!==aktivesKontoId) return;
  const q=$('#inaktiv-suche').value.trim().toLowerCase();
  const treffer=inaktivListe.filter(s=>!q || [s.name,s.id,...s.planeten.flatMap(p=>[p.key,p.planet])]
    .some(w=>w?.toLowerCase().includes(q)));
  const sort=$('#farm-sort').value;
  const wert=p=>sort==='proStunde'?-(p.proStunde??-Infinity):p[sort]??Infinity;
  if (sort!=='name') treffer.sort((a,b)=>Math.min(...a.planeten.map(wert))-Math.min(...b.planeten.map(wert)));
  const n=treffer.reduce((sum,s)=>sum+s.planeten.length,0);
  $('#inaktiv-anzahl').textContent=`${treffer.length} Spieler · ${n} ${n===1?'Planet':'Planeten'}`;
  $('#inaktiv-stand').textContent='Spielstand abgerufen um '+inaktivStand+' · Nur bestätigte Inaktivität, ohne Urlaubsmodus.';
  $('#inaktiv-liste').innerHTML=treffer.map(s=>`<details class="scan-spieler ist-echt" open>
    <summary><span class="scan-name">${esc(s.name)}</span> <span class="klein-text">${esc(s.id)} ${s.planeten[0].seit?'· beobachtet seit '+fmtZeit(s.planeten[0].seit):''}</span></summary>
    <div class="scan-planeten">${[...s.planeten].sort((a,b)=>sort==='name'?0:wert(a)-wert(b)).map(p=>`<div class="farm-zeile"><b>${esc(p.planet || 'Planet')}</b> <code>${esc(p.key)}</code>
      <p>Distanz ${fmt(p.dist)} · Sonde ${fmt(p.sek)} s · Netto/h ${p.proStunde==null?'–':fmt(p.proStunde)}</p>
      <div class="steuerleiste">${farmAktion(p)}</div>${farmProfil(p)}</div>`).join('')}</div>
    </details>`).join('') || (q?'Keine passenden Spieler.':'Aktuell keine bestätigten inaktiven Spieler.');
}

function inaktivWebhook(konto) {
  const box=$('#inaktiv-discord'), feld=$('#inaktiv-url'), info=$('#inaktiv-hook-info');
  const speichern=$('#inaktiv-speichern'), senden=$('#inaktiv-senden'), entfernen=$('#inaktiv-loeschen');
  const text=$('#inaktiv-ergebnis');
  if (box.dataset.konto===konto) return;
  box.dataset.konto=konto || '';
  feld.value=text.textContent=info.textContent='';
  entfernen.hidden=true;
  let bereit=false, aktiv=false, beschaeftigt=false;
  function anzeigen() {
    feld.disabled=!bereit || beschaeftigt;
    speichern.disabled=feld.disabled || !feld.value.trim();
    entfernen.hidden=!aktiv;
    entfernen.disabled=beschaeftigt;
    senden.disabled=feld.disabled || !aktiv || !!feld.value.trim();
    feld.placeholder=aktiv?'Gespeichert · neuer Link zum Ersetzen':'Discord-Webhook-URL';
    info.textContent=aktiv?'· Link gespeichert':'· Kein Link gespeichert';
  }
  async function aktion(art) {
    if (!konto || konto!==aktivesKontoId || beschaeftigt) return;
    if (art==='loeschen' && !confirm('Gespeicherten Webhook für Inaktive löschen?')) return;
    beschaeftigt=true;
    anzeigen();
    text.textContent=art==='senden'?'Sende an Discord …':'';
    const aktuell=()=>konto===aktivesKontoId && box.dataset.konto===konto;
    try {
      const j=await api('/api/plus/inaktiv-discord',art?{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({aktion:art,url:art==='speichern'?feld.value.trim():undefined})}:undefined);
      if (!aktuell()) return;
      if (j.konto!==konto) throw Error('Konto nicht verfügbar.');
      bereit=!j.demo;
      aktiv=j.eingerichtet;
      feld.value='';
      text.textContent=j.demo?'Vorschau · Versand deaktiviert.':art==='senden'?`${j.anzahl} inaktive Spieler an Discord gesendet.`:
        art==='speichern'?'Link gespeichert. Noch nichts gesendet.':art==='loeschen'?'Link gelöscht.':'';
    } catch(e) {
      if (aktuell()) {
        text.textContent=e.message;
        if (!art) delete box.dataset.konto;
      }
    } finally {beschaeftigt=false;if (aktuell()) anzeigen();}
  }
  feld.oninput=anzeigen;
  speichern.onclick=()=>aktion('speichern');
  entfernen.onclick=()=>aktion('loeschen');
  senden.onclick=()=>aktion('senden');
  anzeigen();
  aktion();
}

async function ladeInaktiveSpieler() {
  const konto=aktivesKontoId, nr=++inaktivAbruf;
  inaktivWebhook(konto);
  const aktuell=()=>nr===inaktivAbruf && konto===aktivesKontoId;
  inaktivListe=[];
  inaktivStand='';
  $('#inaktiv-liste').replaceChildren();
  $('#gal-wechsel').textContent='Lade Veränderungen …';
  $('#inaktiv-anzahl').textContent='';
  $('#inaktiv-stand').textContent='Lade aktuellen Spielstand …';
  try {
    const j=await api('/api/plus/farmdaten?start='+encodeURIComponent($('#farm-start').value));
    if (!aktuell()) return;
    if (j.konto!==konto) throw new Error('Bitte Konto auswählen.');
    $('#farm-start').innerHTML=j.orte.map(p=>`<option value="${esc(p.key)}" ${p.key===j.von?'selected':''}>${esc(p.name)}</option>`).join('');
    $('#gal-wechsel').innerHTML='<h3>Veränderungen bei Spielern</h3>'+(j.wechsel.map(e=>`<p>${fmtZeit(e.zeit)} · <b>${esc(e.art)}</b> · ${e.vorher?esc(e.vorher)+' → ':''}${esc(e.name)} ${esc(e.key)}</p>`).join('') || 'Noch keine Änderungen seit Beginn der Beobachtung.');
    $('#inaktiv-liste').onclick=e=>farmKlick(e,konto,ladeInaktiveSpieler);
    const gruppen=new Map();
    for (const p of j.ziele) {
      if (p.inaktiv!==true) continue;
      if (!gruppen.has(p.besitzer)) gruppen.set(p.besitzer,{id:p.besitzer,name:p.name,planeten:[]});
      gruppen.get(p.besitzer).planeten.push(p);
    }
    inaktivListe=[...gruppen.values()];
    inaktivStand=new Date().toLocaleTimeString('de-DE');
    zeigeInaktiveSpieler();
  } catch(e) {
    if (aktuell()) $('#gal-wechsel').textContent=$('#inaktiv-stand').textContent='Liste nicht verfügbar: '+e.message;
  }
}
$('#inaktiv-neu').onclick=ladeInaktiveSpieler;
$('#farm-start').onchange=ladeInaktiveSpieler;
$('#farm-sort').onchange=zeigeInaktiveSpieler;
$('#inaktiv-suche').oninput=zeigeInaktiveSpieler;

async function scanInit() {
  const konto = aktivesKontoId;
  if (scanKonto !== konto) {
    $('#inaktiv-suche').value='';
    $('#farm-start').replaceChildren();
    $('#scan-spieler-liste').replaceChildren();
    $('#scan-spieler-anzahl').textContent='';
    scanKonto = konto;
    scanDaten = null;
    scanZeige({ spieler: [], truemmerfelder: {} });
  }
  if (!$('#gal-inaktiv').hidden || !$('#gal-wechsel').hidden) ladeInaktiveSpieler();
  if (!konto) return;
  /* Gespeicherten Scan zeigen, falls vorhanden */
  if (!scanDaten) {
    try {
      const j = await api('/api/universum/scan');
      if (konto !== aktivesKontoId) return;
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
  const konto = aktivesKontoId;
  const btn = $('#btn-scan-start');
  btn.disabled = true;
  $('#scan-info').textContent = '⏳ Scanne das gesamte Universum…';
  try {
    const j = await api('/api/universum/scan', { method: 'POST' });
    if (konto !== aktivesKontoId) { btn.disabled = false; return; }
    if (!j.ok) throw new Error(j.fehler || 'Scan fehlgeschlagen');
    scanDaten = j;
    scanZeige(j);
    if (!$('#gal-inaktiv').hidden || !$('#gal-wechsel').hidden) ladeInaktiveSpieler();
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
      ${sp.ki || istIch?'':`<button class="textlink" data-profil-id="${esc(sp.besitzer)}">Aktuelles Spielerprofil</button><div class="profil-inhalt"></div>`}
      ${sp.planeten.map(p => `<div class="scan-planet-zeile" data-koor="${esc((p.sysKey + ':' + p.pos).toLowerCase())}">
        <span>🪐 ${esc(p.name || 'Planet ' + p.pos)} <span class="klein-text">(${esc(p.sysKey)}:${p.pos})</span></span>
        ${p.truemmerfeld ? `<span class="klein-text">♻ ${fmt(p.truemmerfeld.metall)} 🪨 ${fmt(p.truemmerfeld.kristall)} 💎</span>` : ''}
      </div>`).join('')}
    </div>
  </details>`;
}
$('#scan-spieler-liste').onclick=async e=>{
  const b=e.target.closest('[data-profil-id]'), konto=aktivesKontoId;
  if (!b || konto!==scanKonto) return;
  const ziel=b.nextElementSibling;
  ziel.textContent='Lade Profil …';
  try {
    const j=await api('/api/plus/farmdaten');
    if (!b.isConnected || konto!==aktivesKontoId || j.konto!==konto) return;
    ziel.innerHTML=j.ziele.filter(p=>!p.veraltet && p.besitzer===b.dataset.profilId).map(p=>`<div class="farm-zeile">
      <b>${esc(p.planet || 'Planet')} · ${esc(p.key)}</b> ${p.inaktiv?'· Inaktiv':''}${farmProfil(p)}</div>`).join('') || 'Keine aktuellen Planeten.';
  } catch(err) {ziel.textContent=err.message;}
};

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
$$('#scan-filter .scan-chip').forEach(chip => chip.addEventListener('click', () => {
  scanFilter = chip.dataset.filter;
  $$('#scan-filter .scan-chip').forEach(c => c.classList.toggle('aktiv', c === chip));
  scanZeigeSpieler();
}));

function scanZeige(j) {
  window.kommandoKarte?.(j);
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
