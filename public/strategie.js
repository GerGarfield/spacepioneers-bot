'use strict';
(() => {
  const tabs = ['Bilanz','Wirtschaft','Flotte & Schutz','Profile & Woche','KI-Beobachtung','Protokoll & Wartung'];
  const profile = { standard:'Standard', wirtschaft:'Wirtschaft', krieg:'Krieg', farming:'Farming', nacht:'Nachtbetrieb', urlaub:'Urlaub' };
  const tage = { mo:'Montag', di:'Dienstag', mi:'Mittwoch', do:'Donnerstag', fr:'Freitag', sa:'Samstag', so:'Sonntag' };
  const box = $('#strategie-inhalt');
  let tab = 0, daten, c, kat;
  const optionen = (liste,v) => Object.entries(liste).map(([k,t])=>`<option value="${esc(k)}" ${k===v?'selected':''}>${esc(t)}</option>`).join('');
  const panel = (name,html) => `<div class="panel"><h3>${esc(name)}</h3>${html}</div>`;
  const hinweis = text => `<p class="hinweis-text">${esc(text)}</p>`;
  const tabelle = (kopf,liste) => liste.length ? `<div class="matrix"><table class="daten"><thead><tr>${kopf.map(k=>`<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${liste.map(zeile=>`<tr>${zeile.map(x=>`<td>${esc(x ?? '–')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : hinweis('Noch keine Einträge.');
  const gruppe = (...teile) => `<div class="config-formular">${teile.join('')}</div>`;
  const auswahl = (k,t,liste) => `<label>${t}<select data-option="${k}">${optionen(liste,c[k])}</select></label>`;
  const schalter = (k,t) => `<label class="check-zeile"><input type="checkbox" data-option="${k}" ${c[k]?'checked':''}> ${t}</label>`;
  const zahl = (k,t,min=0,max=100) => `<label>${t}<input type="number" data-option="${k}" min="${min}" max="${max}" required value="${c[k]}"></label>`;
  const planeten = () => Object.fromEntries(daten.planeten.map(x=>[x.key,`${x.name} · ${x.key}`]));
  const rs = r => ['metall','kristall','tritium'].map(k=>fmt(r[k])).join(' / ');
  function bilanz() {
    const v = daten.vergleich;
    return panel('Imperien im Vergleich',tabelle(['Konto','Punkte','Rang (Δ 24 h)','Flottenwert','Feuerkraft','Plätze','Auslastung','Netto 24 h'],v.map(x=>x.offline ?
      [x.name,'Offline'] : [x.name,fmt(x.punkte),x.rang?`${x.rang} (${x.differenz ?? '–'})`:'–',fmt(x.wert),fmt(x.feuer),`${x.slots}/${x.limit}`,x.limit?fmt(100*x.slots/x.limit)+' %':'–',fmt(x.netto)])) +
      hinweis('Flottenwert = Grundkosten aller Schiffe. Feuerkraft = Grundangriff × Waffenanzahl, ohne Boni. Rang unter den zuletzt vollständig gemeldeten Spielern.')) +
      panel('Produktion · Metall / Kristall / Tritium',tabelle(['Konto','Pro Stunde','Pro Tag bei gleicher Leistung'],v.filter(x=>!x.offline).map(x=>[x.name,rs(x.produktion),Object.values(x.produktion).map(n=>fmt(n*24)).join(' / ')]))) +
      panel('Raid-Bilanz',tabelle(['Zeitraum','Kämpfe','Beute + Bonus','Verlustwert','Tritium','Netto','Abwehrverluste','Ohne Flugkostenbeleg'],
        daten.zeiten.map((x,i)=>[['1 Stunde','24 Stunden','7 Tage'][i],x.anzahl,fmt(x.beute),fmt(x.verlust),fmt(x.kosten),fmt(x.netto),fmt(x.abwehr),x.offen])) +
        hinweis('Beute laut Bericht, Verluste zu Grundkosten. Treibstoff zählt beim beobachteten Angriffsstart. Fehlende Flugkosten sind nicht enthalten. Abwehrverluste vor Wiederaufbau sind separat.')) +
      panel('Engpässe & Lieferungen',daten.engpaesse.map(hinweis).join('') || hinweis('Keine aktuellen Hinweise.')) +
      panel('Punkteverlauf',tabelle(['Zeit','Punkte','Rang'],daten.punkte.slice(-24).reverse().map(x=>[fmtZeit(x.zeit),fmt(x.punkte),x.rang])));
  }
  function reihen(k,t,katalog) {
    const typen = Object.fromEntries(Object.entries(katalog).map(([k,d])=>[k,d.name]));
    return panel(t,`<div class="strategie-reihen">${c[k].map((x,i)=>`<div class="strategie-zeile">
      <select aria-label="Planet" data-liste="${k}" data-i="${i}" data-feld="planet">${optionen(k==='kolonien'?{...planeten(),neu:'Künftige Kolonien'}:planeten(),x.planet)}</select>
      <select aria-label="Typ" data-liste="${k}" data-i="${i}" data-feld="key">${optionen(typen,x.key)}</select>
      <label>Ziel <input required type="number" min="1" max="${k==='wuensche'?100000:100}" data-liste="${k}" data-i="${i}" data-feld="bis" value="${x.bis}"></label>
      <button type="button" class="knopf" data-entferne="${k}" data-i="${i}">Entfernen</button></div>`).join('')}</div>
      <button class="knopf" type="button" data-neu="${k}" ${daten.planeten.length?'':'disabled'}>+ Ziel hinzufügen</button>`);
  }
  function wirtschaft() {
    const b = daten.bedarf;
    return panel('Bedarfsgesteuerte Logistik',gruppe(auswahl('bedarf','Liefermodus',{aus:'Normaler Transport',auto:'Bau vor Forschung',bau:'Nur Bau',forschung:'Nur Forschung'})) +
      hinweis('Verwendet die ausgewählten Lieferplaneten und das Ausbauziel im Rohstofftransport. Bei Forschungsbedarf wird vor dem Start auf den Zielplaneten gewechselt. Die letzte Restlieferung darf kleiner als die Mindestladung sein.') +
      (b?.key?hinweis(`${b.key} · Fehlmenge nach Anflügen: ${rs(b.fehlt)}`):'') +
      '<button class="textlink" type="button" data-zu="@transport">Rohstofftransport einstellen</button>') +
      panel('Ausbauplaner',schalter('optimieren','Freigegebene Gebäude nach kürzester Amortisation sortieren')+
        schalter('entwicklung','Zusätzliche Kolonieziele bei aktivem Auto-Bau ausführen') +
        hinweis('Nur ausgewählte Gebäude. Explizite Warteschlangen gehen vor. „Künftige Kolonien“ gilt ab Aktivierung nur für neue Planeten ohne eigenen Plan.') +
        tabelle(['Planet','Nächster Ausbau','Amortisation'],daten.ausbau.map(x=>[x.planet,kat.gebaeude[x.key]?.name || x.key,x.stunden!=null?fmt(x.stunden)+' h':'–']))) +
      reihen('kolonien','Individuelle Kolonieziele · Zielstufe',kat.gebaeude);
  }
  function flotte() {
    return panel('Flottenplätze reservieren',gruppe(zahl('reserveKampf','Angriffe'),zahl('reserveTransport','Lieferungen'),zahl('reserveRecycling','Recycling'))+
      hinweis('Zusätzlich zur Notfallreserve. Bereits fliegende Missionen belegen ihre Reservierung. Zu hohe Werte blockieren andere Starts.')) +
      panel('Farmer & Abfangen',schalter('farmer','Profit und geschätzte Lagerfüllung bei der Zielwahl berücksichtigen')+
        schalter('synchron','Zweiten KI-Abfangangriff von einem anderen freigegebenen Startplaneten synchronisieren')+
        schalter('recycling','Recycler zu bestätigten Bot-Angriffen schicken')+
        gruppe(zahl('nachlauf','Recycler nach Einschlag (Sek.)',3,600))+
        hinweis('Zweitflug nur mit eigener Simulation und aktuellem Bericht. Für Recycler gelten die Anzahl und Flugzeit aus den Recycling-Einstellungen.')) +
      panel('Notfallstrategie',gruppe(auswahl('schutz','Bei eingehendem Angriff',{save:'Notfall-Saveflug',simulation:'Verteidigung simulieren, sonst retten',station:'Stationieren, sonst Saveflug'}),
        auswahl('station','Ausweichplanet',{'':'Keine Stationierung',...planeten()}))+
        hinweis('Erfordert aktiven Notfallschutz. Halten nur bei 100 verlustfreien Siegen und frischen Gegnerdaten. Bei Stationierung bleiben Schiffe am Ziel.')) +
      panel('Flottenaufbau',schalter('flotte','Wunschbestand je Planet nachbauen')+hinweis('Fliegende Schiffe zählen mit. Laufende und vorgemerkte Werftaufträge sowie der Sondennachschub haben Vorrang.'))+
      reihen('wuensche','Wunschflotte · Zielbestand',kat.schiffe);
  }
  function woche() {
    return panel('Strategieprofil',gruppe(auswahl('profil','Grundprofil',profile))+
      hinweis('Profile schränken aktive Automatiken ein. Standard: alle. Wirtschaft: ohne Angriffe. Krieg: Kampf, Flotte, Recycling und Transport. Farming: Kampf, Recycling und Transport. Nacht: Bau und Flotte. Urlaub: keine Routineaktionen. Schutz und separat geplante Raids bleiben eigenständig.')) +
      panel('Wochenplan · Serverzeit',hinweis('Gleiche Zeiten gelten ganztägig. Über Mitternacht möglich. Außerhalb gilt das Grundprofil. Bestehende Flugfenster bleiben verbindlich.')+
        Object.entries(tage).map(([tag,name])=>{
          const x = c.woche.find(e=>e.tag===tag);
          return `<div class="strategie-zeile" data-tag="${tag}"><b>${name}</b><select aria-label="${name} Profil">${optionen({'':'Grundprofil',...profile},x?.profil)}</select>
            <label>Von <input type="time" required value="${x?.von || '00:00'}"></label><label>Bis <input type="time" required value="${x?.bis || '00:00'}"></label></div>`;
        }).join(''));
  }
  function beobachtung() {
    return panel('KI-Aktivität · letzte 31 Tage',hinweis('Angriffszeiten basieren auf beobachteten Abflügen. Scans sind eigene Aufklärungsberichte. Keine Aussage über unsichtbare Flüge.')+
      tabelle(['KI','Angriffe','Scans','Häufigste Startstunden','Zuletzt'],daten.muster.map(x=>[x.name,x.angriffe,x.scans,Object.entries(x.stunden).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([h,n])=>`${h} Uhr (${n})`).join(', ') || '–',fmtZeit(x.zuletzt)])))+
      panel('Farmer · Zielerträge',tabelle(['Planet','Besitzer','Kämpfe','Ø Netto','Lager wieder voll (Schätzung)'],daten.ziele.slice(0,100).map(x=>[x.key,x.besitzer,x.anzahl,fmt(x.score),x.ab?fmtZeit(x.ab):'zu wenig Daten'])))+
      panel('Abfanghistorie',tabelle(['Rückkehr','KI','Ziel','Ergebnis'],daten.historie.map(x=>[fmtZeit(x.zeit),x.besitzer,x.key,x.text])));
  }
  function protokoll() {
    return panel('Wartung',schalter('watchdog','Verbindungs- und Laufüberwachung aktivieren')+schalter('backup','Tägliche lokale Sicherung · 14 Stände')+
      hinweis('Letzte Sicherung in dieser Sitzung: '+(daten.sicherung || '–'))) +
      panel('Telegram',schalter('telegram','Angriffe, Kampfergebnisse und Verbindungsabbrüche melden')+
        gruppe(`<label>Chat-ID<input data-option="chat" value="${esc(c.chat)}" autocomplete="off"></label>`) +
        hinweis(`Servervariable NEBULA_TELEGRAM_${daten.konto.toUpperCase()} · ${daten.telegram}`))+
      panel('Entscheidungsprotokoll',tabelle(['Zeit','Entscheidung'],daten.entscheidungen.map(x=>[fmtZeit(x.zeit),x.text])));
  }
  function render() {
    $('#strategie-tabs').innerHTML = tabs.map((t,i)=>`<button class="knopf ${i===tab?'knopf-cyan':''}" data-tab="${i}">${t}</button>`).join('');
    const bearbeitbar = ![0,4].includes(tab);
    box.innerHTML = `<div class="steuerleiste"><b>${esc(daten.vergleich.find(x=>x.name===window._status?.spielerName)?.name || daten.konto)} · ${esc(profile[daten.profil])}</b>
      ${bearbeitbar?'':'<button type="button" class="textlink" id="strategie-neu">Aktualisieren</button>'}</div>
      <form id="strategie-form">${[bilanz,wirtschaft,flotte,woche,beobachtung,protokoll][tab]()}
      <div class="steuerleiste strategie-speichern"><button type="submit" class="knopf knopf-cyan">Strategie speichern</button><span id="strategie-info" role="status"></span></div></form>`;
    const form = $('#strategie-form');
    $('#strategie-neu')?.addEventListener('click',()=>window.kommandoSeite('strategie',false));
    form.oninput = e => {
      const el = e.target, d = el.dataset;
      const wert = el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;
      if (d.option) c[d.option]=wert;
      if (d.liste) c[d.liste][d.i][d.feld]=wert;
      if (el.closest('[data-tag]')) c.woche = $$('#strategie-form [data-tag]').map(row=>{
        const [von,bis] = row.querySelectorAll('input');
        return { tag:row.dataset.tag,profil:row.querySelector('select').value,von:von.value,bis:bis.value };
      }).filter(x=>x.profil);
      $('#strategie-info').textContent = 'Ungespeicherte Änderungen';
    };
    form.onclick = e => {
      const d = e.target.dataset;
      if (d.neu) c[d.neu].push({planet:daten.planeten[0].key,key:Object.keys(d.neu==='wuensche'?kat.schiffe:kat.gebaeude)[0],bis:1});
      if (d.entferne) c[d.entferne].splice(+d.i,1);
      if (d.neu || d.entferne) render();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      const status = $('#strategie-info');
      if (daten.konto!==aktivesKontoId) return;
      try {
        const r = await api('/api/strategie',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c)});
        if (!r.ok) throw new Error('Nicht gespeichert.');
        status.textContent='Strategie gespeichert';
      } catch(err) { status.textContent=err.message; }
    };
  }
  $('#strategie-tabs').onclick = e => {
    if (e.target.dataset.tab!=null && daten?.konto===aktivesKontoId) { tab=Number(e.target.dataset.tab); render(); }
  };
  window.strategieLaden = async aktuell => {
    box.textContent='Lade Strategie …';
    $('#strategie-tabs').replaceChildren();
    try {
      if (!aktivesKontoId) await ladeKontenUI();
      const [j,k] = await Promise.all([api('/api/strategie'),katalogLade()]);
      if (!aktuell() || j.konto!==aktivesKontoId) return;
      daten=j; c=j.config; kat=k;
      render();
    } catch (e) { if (aktuell()) box.textContent=e.message; }
  };
})();
