'use strict';
(() => {
  const gruppen = [
    ['Kommando','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
      [['zentrale','Übersicht'],['imperium','Imperium'],['strategie','Bilanz & Vergleich'],['scanner','Galaxie']]],
    ['Aufbau','M3 21h18 M5 21V10h5V4h5v9h4v8 M10 10v11 M15 13v8',
      [['planung','Gebäude & Bauplan','bauen'],['forschung','Forschung'],['werft','Raumschiffwerft'],['warteschlange','Warteschlange'],['@minen','Minen & Energie'],['@kolonisation','Kolonisation']]],
    ['Wirtschaft','M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
      [['wirtschaft','Ausbau & Kolonieziele'],['@transport','Rohstofftransport'],['@handel','Handelsposten']]],
    ['Flotten','M3 11l18-8-8 18-2-8z M11 13L21 3',
      [['fluege','Aktuelle Flüge'],['aktivitaet','Flugbuch'],['@schiffe','Schiffe & Sonden'],['flottenstrategie','Wunschflotte & Plätze']]],
    ['Farming','M12 2v5 M12 17v5 M2 12h5 M17 12h5 M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
      [['angriffsplan','Angriffsplan'],['@angriff','Auto-Fight & Spionage','angreifen'],['@recycling','Recycler & Trümmerfelder'],['ziele','Zielauswertung'],['raids','Raids'],['simulator','Kampfsimulator']]],
    ['Defender','M12 2l8 3v6q0 7-8 11-8-4-8-11V5z M8 12l3 3 5-6',
      [['schutz','Bedrohungen'],['@savefluege','Saveflüge','savefluege'],['@abfang','KI-Abfangsystem'],['@verteidigung','Verteidigung']]],
    ['Zeitplanung','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2',
      [['zeitplaner','Flugzeiten & Nachtruhe'],['profile','Profile & Wochenplan']]],
    ['Auswertung','M3 4v17h18 M8 16v-4 M13 16V5 M18 16V9',
      [['berichte','Berichte'],['ki-beobachtung','KI & Abfanghistorie'],['log','Live-Protokoll']]],
    ['Verwaltung','M4 6h5 M13 6h7 M4 18h8 M16 18h4 M4 12h1 M9 12h11 M9 4h4v4H9z M5 10h4v4H5z M12 16h4v4h-4z',
      [['konten','Konten'],['@zugang','Zugangsdaten'],['@system','Bot-Einstellungen'],['wartung','Wartung & Telegram'],['updates','Updates']]]
  ];
  const strategieSeiten = ['strategie','wirtschaft','flottenstrategie','profile','ki-beobachtung','wartung'];
  const planSeiten = { planung:'gebaeude', forschung:'forschung', werft:'werft' };
  const alias = { einstellungen:'@system',hauptspiel:'imperium','@forschung':'forschung','@gebaeude':'planung','@spionage':'@angriff' };
  const nav = $('#modul-nav'), schalter = $('#menue-schalter');
  nav.innerHTML = gruppen.map(([titel,pfad,links])=>`<details><summary>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${pfad}"/></svg>${titel}</summary>
    ${links.map(([key,name,licht])=>`<button class="nav-knopf" data-seite="${key}">${esc(name)}${
      licht?`<span data-licht="${licht}"></span>`:key==='konten'?'<span id="konten-anzahl" class="zaehler"></span>':
      key==='raids'?'<span id="nav-raids"></span>':''}</button>`).join('')}</details>`).join('');
  const knoepfe = new Map($$('#modul-nav [data-seite]').map(b=>[b.dataset.seite,b]));
  function mobil(an) {
    document.body.classList.toggle('menue-offen',an);
    schalter.setAttribute('aria-expanded',String(an));
    schalter.setAttribute('aria-label',an?'Menü schließen':'Menü öffnen');
    schalter.textContent = an?'×':'☰';
  }
  schalter.onclick = ()=>mobil(!document.body.classList.contains('menue-offen'));
  $('main').addEventListener('click',()=>{ if (document.body.classList.contains('menue-offen')) mobil(false); });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape') mobil(false); });
  let route = 'zentrale';
  let seite = 'zentrale', abruf = 0, sp, kat, ziele = [], buch = [], stunde;
  const uhr = ms => new Date(ms).toLocaleTimeString('de-DE');
  const summe = o => Object.values(o || {}).reduce((a,b) => a + Number(b || 0), 0);
  const zahl = (name, wert, ziel) => `<button data-zu="${ziel}"><span>${esc(name)}</span><strong>${esc(wert)}</strong></button>`;
  const link = (ziel, name) => `<button class="textlink" data-zu="${ziel}">${esc(name)}</button>`;
  const tabelle = (kopf, zeilen) => `<table class="daten"><thead><tr>${kopf.map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${zeilen.join('')}</tbody></table>`;
  function zeige(ziel, historyEintrag = true) {
    if (Object.hasOwn(alias,ziel)) ziel=alias[ziel];
    route = knoepfe.has(ziel) ? ziel : 'zentrale';
    const b = knoepfe.get(route), gruppe=b.closest('details');
    for (const d of nav.querySelectorAll('details')) d.open = d===gruppe;
    for (const el of knoepfe.values()) el.removeAttribute('aria-current');
    b.setAttribute('aria-current','page');
    $('#bereich-titel').textContent = b.firstChild.textContent;
    $('#bereich-pfad').textContent = gruppe.querySelector('summary').textContent.trim();
    if (historyEintrag && location.hash !== '#'+route) history.pushState(null,'','#'+route);
    seite = route;
    if (route.startsWith('@')) { configSection=route.slice(1); seite='einstellungen'; }
    if (strategieSeiten.includes(route)) seite='strategie';
    if (Object.hasOwn(planSeiten,route)) {
      seite='planung';
      $$('#seite-planung .reiter-inhalt').forEach(el=>el.classList.toggle('aktiv',el.id==='reiter-'+planSeiten[route]));
    }
    mobil(false);
    oeffneSeite(seite);
    b.classList.add('aktiv');
    if (b.offsetTop<nav.scrollTop || b.offsetTop+b.offsetHeight>nav.scrollTop+nav.clientHeight)
      nav.scrollTop=Math.max(0,b.offsetTop-70);
    window.scrollTo(0, 0);
    lade();
  }
  window.kommandoSeite = zeige;
  window.kommandoWechsel = () => {
    zentraleAuswahl = null;
    zentraleName = '';
    katalogCache = null;
    sp = kat = stunde = null;
    $('#fremd-live').replaceChildren();
    $('#fremd-suche').value = '';
    buch = []; ziele = [];
    window._status = null;
    $$('#ueberblick,#modul-status,#farmer-stand,#schutz-stand,#imperium-matrix,#flug-live,#flug-zahlen,#flug-raster,#flug-historie,#ziel-tabelle,#planeten-raster').forEach(el => el.replaceChildren());
    zeige(route, false);
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-zu],.nav-knopf[data-seite]');
    if (b) zeige(b.dataset.zu || b.dataset.seite);
  });
  window.addEventListener('popstate', () => zeige(location.hash.slice(1), false));
  document.body.classList.toggle('hell', localStorage.getItem('nebula-theme') !== 'dunkel');
  $('#ansicht-theme').onclick = () => {
    localStorage.setItem('nebula-theme', document.body.classList.toggle('hell') ? 'hell' : 'dunkel');
  };

  window.kommandoZahlen = s => {
    if (!s.planeten) return;
    const total = k => fmt(s.planeten.reduce((n, p) => n + p.resourcen[k], 0));
    $('#ueberblick').innerHTML = zahl('Planeten', s.planeten.length, 'imperium') + zahl('Metall', total('metall'), 'imperium') +
      zahl('Kristall', total('kristall'), 'imperium') + zahl('Tritium', total('tritium'), 'imperium') +
      zahl('Flottenplätze', `${s.flotten.filter(f=>!f.zweck.startsWith('spionage')).length} / ${s.forschung?.navigationstechnik || 0}`, 'fluege');
  };
  window.kommandoStatus = s => {
    zeigeSondenStand(s);
    zeigeTransportStand(s);
    const c = s.config || {}, bot = s.bot || {}, aus = !s.verbunden || !s.bot || bot.gestoppt;
    $('#btn-bot-start').style.display = aus ? '' : 'none';
    $('#btn-bot-stop').style.display = aus ? 'none' : '';
    $('#nav-raids').textContent = s.raidAktiv || '';
    $$('[data-licht]').forEach(el => {
      const an = !!c[el.dataset.licht];
      el.className = 'punkt ' + (an ? (aus || bot.pausiert ? 'wartet' : 'an') : '');
      el.title = an ? (aus || bot.pausiert ? 'Eingeschaltet, Bot inaktiv' : 'Eingeschaltet') : 'Ausgeschaltet';
    });
    const modus = !c.angreifen ? 'Aus' : s.kampfModus === 'spieler' ? `Spieler · ${c.spielerZiele.length} Ziele${c.kiNurTest ? ' · Test' : ''}` :
      s.kampfModus === 'ki' ? (c.kiNurTest ? 'KI · Testmodus' : 'KI mit Spionage') : s.kampfModus === 'npc' ? 'NPC · Position 4' : 'Gesperrt';
    const anfluege = Object.values(s.bedrohungen || {}).flat().filter(f => f.zweck === 'angriff');
    const schutz = !c.savefluege ? 'Aus' : aus || bot.pausiert ? 'Bot inaktiv' : anfluege.length ? `${anfluege.length} Angriffe` : 'Bereit';
    const nacht = c.zeitplaner?.saveflug;
    const fenster = c.savefluege && c.zeitplaner?.aktiv && nacht ? `${nacht.start} – ${nacht.ende}` : 'Aus';
    const module = [
      ['Aufbau', c.bauen ? 'Bauplan aktiv' : 'Aus', 'planung'],
      ['Forschung', c.forschung ? 'Automatisch' : 'Nur Aufträge', '@forschung'],
      ['Defender', schutz, 'schutz'], ['Farming', modus, 'angriffsplan'], ['Nachtschutz', fenster, 'zeitplaner']
    ];
    const html = module.map(([name, wert, ziel]) => zahl(name, wert, ziel)).join('');
    if ($('#modul-status').innerHTML !== html) $('#modul-status').innerHTML = html;
    if (seite === 'angriffsplan') $('#farmer-stand').innerHTML = zahl('Modus', modus, '@angriff') +
      zahl('Sonden / Ziel', c.sondenProZiel, '@angriff') + zahl('Siegquote ab', c.kiSieg + ' %', '@angriff') +
      zahl('Offener Scan', s.scanZiel || '–', 'ziele');
    if (seite === 'schutz') {
      const ab = (s.abfang || []).map(a => `<tr><td>${esc(a.besitzer)} · ${esc(a.key)}</td><td>${esc(a.ziel)}</td>
        <td>${fmtZeit(a.heim)}</td><td>${esc(a.start || '–')} · ${a.abflug ? fmtZeit(a.abflug) : '–'}</td>
        <td>${fmtZeit((a.letzteHeimkehr || a.heim) + c.kiAbfangSek * 1000)}</td><td>${a.wellen ? a.wellen+' Wellen · ' : ''}${esc(a.text)}</td></tr>`);
      $('#schutz-stand').innerHTML = '<div class="kennzahlen">' + zahl('Notfall-Saveflug', schutz, '@savefluege') +
        zahl('Vorlauf', `${c.saveVorlaufSekunden} s`, '@savefluege') + zahl('Rückruf danach', `${c.saveRueckrufMinuten} min`, '@savefluege') +
        zahl('Nachtfenster', fenster, 'zeitplaner') + '</div><div class="panel"><h3>Bedrohungen und Rückrufe</h3>' +
        (warnHtml(s) || (s.verbunden ? 'Keine eingehenden Angriffe oder Spionageflüge.' : 'Keine Verbindung zum Spiel.')) +
        '</div><div class="panel"><h3>KI-Abfangsystem · ' + link('@abfang','Einstellen') + '</h3>' +
        (!c.kiAbfang ? 'Aus' : aus || bot.pausiert || !c.angreifen || s.kampfModus !== 'ki' ? 'Wartet auf aktiven KI-Modus' :
          `${c.kiNurTest ? 'Testmodus' : 'Aktiv'} · Ziel: ${c.kiAbfangSek} s nach der berechneten Rückkehr`) +
        (c.kiAbfang && s.sondenStatus?.bereich === 'Gesamt' && s.sondenStatus.amBoden < c.sondenProZiel ?
          `<p>Zu wenige Sonden am Boden: ${s.sondenStatus.amBoden} von ${c.sondenProZiel} für einen Scan. ${link('@schiffe','Sondennachschub einstellen')}</p>` : '') +
        (ab.length ? '<div class="matrix">' + tabelle(['KI / Herkunft','Eigenes Ziel','Rückkehr ca.','Start / Abflug','Geplante Ankunft','Status'], ab) + '</div>' : '') +
        '</div><div class="panel"><h3>Sammel-Saveflug</h3>' + esc($('#ztp-nachtflug').textContent || 'Start gemäß Zeitplan.') + '</div>';
    }
  };

  async function lade() {
    const nr = ++abruf, konto = aktivesKontoId;
    if (window._status) window.kommandoStatus(window._status);
    try {
      const aktuell = () => nr === abruf && (!konto || konto === aktivesKontoId);
      if (seite === 'strategie') {
        await window.strategieLaden(aktuell,strategieSeiten.indexOf(route));
      } else if (seite === 'imperium' || seite === 'fluege') {
        const [s, k] = await Promise.all([api('/api/spielstand?' + (seite === 'fluege' ? 'fremd=1' : 'imperium=1')), katalogLade()]);
        if (!aktuell()) return;
        sp = s; kat = k;
        if (seite === 'imperium') imperium(); else fluege();
      } else if (seite === 'ziele') {
        const j = await api('/api/berichte?typ=spionage&limit=200');
        if (!aktuell()) return;
        ziele = j.berichte || [];
        zielListe();
      } else if (seite === 'aktivitaet') {
        const j = await api('/api/flugbuch');
        if (!aktuell()) return;
        buch = j.fluege || [];
        aktivitaet();
      }
    } catch (e) { if (nr === abruf) melde(e.message); }
  }

  function imperium() {
    const box = $('#imperium-matrix'), ps = sp?.planeten;
    if (!ps?.length) { box.textContent = 'Kein Spielstand verfügbar.'; return; }
    const filter = $('#imperium-filter').value;
    const zeilen = [];
    for (const [k, titel] of Object.entries({ resourcen:'Bestand', produktion:'Produktion / Stunde', gebaeude:'Gebäude', schiffe:'Flotte vor Ort', verteidigung:'Verteidigung' })) {
      if (filter && filter !== (k === 'produktion' ? 'resourcen' : k)) continue;
      const keys = new Set([...Object.keys(kat[k] || {}), ...ps.flatMap(p => Object.keys(p[k] || {}))]);
      zeilen.push(`<tr class="kategorie ${k}"><td colspan="${ps.length+2}">${titel}</td></tr>`);
      for (const key of keys) {
        const werte = ps.map(p => p[k]?.[key] || 0);
        if (!werte.some(Boolean) && !$('#imperium-leer').checked) continue;
        const name = kat[k]?.[key]?.name || key[0].toUpperCase()+key.slice(1);
        zeilen.push(`<tr><td>${esc(name)}</td>${werte.map((n,i) => `<td>${ps[i][k] ? fmt(n) : '–'}</td>`).join('')}<td><b>${fmt(summe(werte))}</b></td></tr>`);
      }
    }
    if (!filter || filter === 'forschung') {
      zeilen.push(`<tr class="kategorie"><td colspan="${ps.length+2}">Forschung · gilt für alle Planeten dieses Kontos</td></tr>`);
      for (const [key,n] of Object.entries(sp.forschung || {})) {
        if (n || $('#imperium-leer').checked) zeilen.push(`<tr><td>${esc(kat.forschung?.[key]?.name || key)}</td><td colspan="${ps.length+1}">Stufe ${fmt(n)}</td></tr>`);
      }
    }
    box.innerHTML = tabelle(['Bereich', ...ps.map(p => `<button class="textlink" data-bau="${esc(p.key)}">${esc(p.name)}</button><br>${esc(p.key)}`), 'Summe'], zeilen);
  }
  $('#imperium-matrix').onclick = e => {
    const pk = e.target.dataset.bau;
    if (pk) { planungPlanet = pk; zeige('planung'); }
  };
  $('#imperium-filter').onchange = $('#imperium-leer').onchange = imperium;
  const zielKey = f => f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
  function zielListe() {
    const suche = $('#ziel-suche').value.toLowerCase(), typ = $('#ziel-typ').value, sort = $('#ziel-sort').value;
    const neu = new Map();
    for (const b of ziele) {
      const key = zielKey(b);
      if (!b.bericht || !b.zielSys || (neu.get(key)?.zeit >= b.zeit)) continue;
      neu.set(key, b);
    }
    const liste = [...neu.values()].filter(b => `${zielKey(b)} ${b.zielBesitzer}`.toLowerCase().includes(suche) &&
      (!typ || (typ === 'ki' ? b.zielBesitzer?.startsWith('ki:') : b.zielBesitzer === 'npc')));
    const wert = b => sort === 'zeit' ? b.zeit : sort === 'wert' ? summe(b.bericht.ressourcen) :
      b.bericht.flotte && b.bericht.verteidigung ? -summe(b.bericht.flotte) - summe(b.bericht.verteidigung) : -Infinity;
    liste.sort((a,b) => wert(b)-wert(a));
    $('#ziel-tabelle').innerHTML = !liste.length ? 'Keine passenden Spionageberichte.' :
      tabelle(['Ziel','Besitzer','Letzter Bericht','Metall','Kristall','Tritium','Flotte','Abwehr','Aktion'], liste.map(b => {
        const d = b.bericht;
        return `<tr><td>${esc(zielKey(b))}</td><td>${esc(b.zielBesitzer)}</td><td>${fmtZeit(b.zeit)}</td>
          ${['metall','kristall','tritium'].map(k => `<td>${d.ressourcen ? fmt(d.ressourcen[k]) : '?'}</td>`).join('')}
          <td>${d.flotte ? fmt(summe(d.flotte)) : '?'}</td><td>${d.verteidigung ? fmt(summe(d.verteidigung)) : '?'}</td>
          <td><button class="textlink" data-simziel="${esc(b.id)}">Simulieren →</button></td></tr>`;
      }));
  }
  $('#ziel-tabelle').onclick = e => {
    if (e.target.dataset.simziel) zurSimMitBericht(ziele.find(b => b.id === e.target.dataset.simziel));
  };
  $('#ziel-suche').oninput = $('#ziel-sort').onchange = $('#ziel-typ').onchange = zielListe;
  const restzeit = ts => {
    const sek = Math.max(0, Math.ceil((ts - Date.now())/1000));
    return [Math.floor(sek/3600), Math.floor(sek/60)%60, sek%60].map(n => String(n).padStart(2,'0')).join(':');
  };
  function fremde() {
    const filter = $('#fremd-filter').value, q = $('#fremd-suche').value.trim().toLowerCase();
    const liste = (sp?.fremdfluege || []).filter(f => (filter === 'alle' || (f.ki && (filter === 'ki' || f.rueckflug))) &&
      `${f.name} ${f.start} ${f.ziel}`.toLowerCase().includes(q));
    $('#fremd-live').innerHTML = liste.length ? tabelle(['Besitzer','Mission','Von','Nach','Ankunft','Restzeit'], liste.map(f =>
      `<tr><td>${esc(f.name)}</td><td>${f.rueckflug ? '↩ ' : ''}${esc(f.zweck)}</td><td>${esc(f.start)}</td><td>${esc(f.ziel)}</td>
       <td>${fmtZeit(f.ankunft)}</td><td data-rest="${Number(f.ankunft)}">${restzeit(f.ankunft)}</td></tr>`)) : 'Keine passenden Flüge sichtbar.';
  }
  $('#fremd-filter').onchange = $('#fremd-suche').oninput = fremde;
  function fluege() {
    fremde();
    const liste = (sp.flotten || []).slice().sort((a,b) => a.ankunft - b.ankunft);
    const plaetze = sp.forschung?.navigationstechnik || 0;
    $('#flug-zahlen').innerHTML = zahl('Unterwegs', liste.length, 'aktivitaet') +
      zahl('Freie Plätze', Math.max(0, plaetze-liste.filter(f=>!f.zweck.startsWith('spionage')).length), 'imperium') +
      zahl('Schiffe im Flug', fmt(liste.reduce((a,f) => a+summe(f.schiffe),0)), 'imperium') +
      zahl('Nächste Ankunft', liste.length ? uhr(liste[0].ankunft) : '–', 'fluege');
    $('#flug-live').innerHTML = liste.length ? tabelle(['Mission','Start','Ziel','Schiffe','Ankunft','Restzeit'], liste.map(f =>
      `<tr><td>${esc(f.zweck)}</td><td>${esc(f.startPlanetKey)}</td><td>${esc(zielKey(f))}</td><td>${Object.entries(f.schiffe || {}).filter(([,n])=>n).map(([k,n])=>fmt(n)+'× '+esc(kat.schiffe?.[k]?.name || k)).join('<br>')}</td>
      <td>${fmtZeit(f.ankunft)}</td><td data-rest="${Number(f.ankunft)}">${restzeit(f.ankunft)}</td></tr>`)) : sp.leer ? 'Kein Spielstand.' : 'Keine eigenen Flotten unterwegs.';
  }
  setInterval(() => {
    if (seite === 'fluege') $$('[data-rest]').forEach(el => { el.textContent = restzeit(Number(el.dataset.rest)); });
  }, 1000);
  setInterval(() => { if (!document.hidden && ['fluege','aktivitaet'].includes(seite)) lade(); }, 10000);
  const zeitKey = d => `${d.toLocaleDateString('de-DE')} · ${d.getHours()} Uhr`;
  function aktivitaet() {
    const counts = new Map(), stunden = Array.from({length:24}, (_,i)=>i);
    for (const f of buch) {
      const key = zeitKey(new Date(f.abflug));
      counts.set(key, (counts.get(key) || 0)+1);
    }
    $('#flug-raster').innerHTML = tabelle(['Tag', ...stunden], Array.from({length:7}, (_,i) => {
      const d = new Date();
      d.setDate(d.getDate()-6+i);
      return `<tr><td>${d.toLocaleDateString('de-DE')}</td>${stunden.map(h => {
        const key = `${d.toLocaleDateString('de-DE')} · ${h} Uhr`, n = counts.get(key) || 0;
        return `<td><button class="stunde" data-stunde="${key}" title="${key} · ${n} Starts" style="--dichte:${n ? Math.min(1,.24+n*.13) : 0}">${n || ''}</button></td>`;
      }).join('')}</tr>`;
    }));
    historie();
  }
  function historie() {
    const q = $('#flug-suche').value.toLowerCase();
    const liste = buch.filter(f => (!stunde || zeitKey(new Date(f.abflug)) === stunde) &&
      `${f.zweck} ${f.startPlanetKey} ${zielKey(f)}`.toLowerCase().includes(q));
    $('#flug-zeit').textContent = `${stunde || 'Alle Stunden'} · ${liste.length} Abschnitte`;
    $('#flug-historie').innerHTML = liste.length ? tabelle(['Abflug','Mission','Von','Nach','Schiffe','Geplante Ankunft'], liste.map(f =>
      `<tr><td>${fmtZeit(f.abflug)}</td><td>${esc(f.zweck)}</td><td>${esc(f.startPlanetKey)}</td><td>${esc(zielKey(f))}</td><td>${fmt(summe(f.schiffe))}</td><td>${fmtZeit(f.ankunft)}</td></tr>`)) : 'Keine passenden Flugabschnitte.';
  }
  $('#flug-raster').onclick = e => { if (e.target.dataset.stunde) { stunde = e.target.dataset.stunde; historie(); } };
  $('#flug-alle').onclick = () => { stunde = null; historie(); };
  $('#flug-suche').oninput = historie;
  window.kommandoKarte = j => {
    const systeme = new Map();
    for (const s of j.spieler) for (const p of s.planeten) {
      if (!/^sys_\d+_\d+$/.test(p.sysKey)) continue;
      if (!systeme.has(p.sysKey)) systeme.set(p.sysKey, []);
      systeme.get(p.sysKey).push(s);
    }
    const kreise = [];
    for (const [key, liste] of systeme) {
      const [,x,y] = key.split('_').map(Number);
      const farbe = liste.some(s=>s.besitzer===j.eigeneId) ? '#35efab' : liste.some(s=>!s.ki) ? '#ffb758' : '#759aff';
      kreise.push({ key,x,y,farbe,namen:liste.map(s=>s.name).join(', ') });
    }
    const w = Math.max(1,...kreise.map(p=>p.x))+1, h = Math.max(1,...kreise.map(p=>p.y))+1;
    $('#gal-karte').innerHTML = !kreise.length ? 'Noch keine Kartendaten. Bitte scannen.' :
      `<p>Grün: eigene Systeme · Orange: Spieler · Blau: KI · System anklicken für Details</p>
      <svg viewBox="-1 -1 ${w+1} ${h+1}" aria-label="Besiedelte Systeme">${kreise.map(p=>`<circle data-system="${p.key}" cx="${p.x}" cy="${p.y}" r=".38" fill="${p.farbe}"><title>${p.key} · ${esc(p.namen)}</title></circle>`).join('')}</svg>
      <div id="system-details"></div>`;
  };
  $('#gal-karte').onclick = e => {
    const key = e.target.dataset.system;
    if (!key || !scanDaten) return;
    $('#system-details').innerHTML = tabelle(['Koordinate','Besitzer','Planet'], scanDaten.spieler.flatMap(s => s.planeten.filter(p=>p.sysKey === key)
      .map(p => `<tr><td>${esc(key)}:${Number(p.pos)}</td><td>${esc(s.name)}</td><td>${esc(p.name || '–')}</td></tr>`)));
  };
  $$('[data-gal]').forEach(btn => btn.onclick = () => {
    const karte = btn.dataset.gal === 'karte';
    $('#gal-karte').hidden = !karte;
    $('#seite-scanner .sim-gitter').style.display = karte ? 'none' : '';
    $$('[data-gal]').forEach(b=>b.classList.toggle('aktiv', b === btn));
  });
  zeige(location.hash.slice(1) || 'zentrale', false);
})();
