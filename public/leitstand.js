'use strict';
const leitstand=(()=>{
  const roh=['metall','kristall','tritium'];
  const res=r=>roh.map(k=>fmt(r?.[k])).join(' / ');
  const option=(k,t)=>`<option value="${esc(k)}">${esc(t)}</option>`;
  const orte=d=>d.orte.map(p=>option(p.key,p.name)).join('');
  const ort=(j,k)=>j.orte.find(x=>x.key===k)?.name || ({alle:'Alle Planeten',neu:'Neue Kolonien'})[k] || k;
  const zeit=s=>s==null?'unbekannt':s>86400?`${(s/86400).toFixed(1)} Tage`:`${Math.ceil(s/60)} min`;
  function mission(j,{box,panel,tab,link,post,aktuell}) {
    const plan=j.plan, arten={bau:'Gebäude',tech:'Forschung',schiff:'Schiffe',rolle:'Spezialisierung'};
    const name=x=>j.katalog[x.art].find(v=>v.key===x.key)?.name || x.key;
    box.innerHTML=panel('Missionsplaner · '+(plan.aktiv?'aktiv':'inaktiv'),`
      <p>Zielbestand oder Endstufe in der gewünschten Reihenfolge hinzufügen. Voraussetzungen werden mitgeplant. Schiffe im Flug zählen zum Bestand.</p>
      <div class="plus-felder">
      <label>Art<select id="m-art">${Object.entries(arten).map(x=>option(...x)).join('')}</select></label>
      <label>Planet<select id="m-ort"></select></label><label>Ziel<select id="m-key"></select></label>
      <label>Bis Stufe / Anzahl<input id="m-bis" type="number" min="1" value="1"></label></div>
      <button class="knopf" id="m-add">Ziel hinzufügen</button><div id="m-liste"></div>
      <p><label><input id="m-kraft" type="checkbox" ${plan.kraft?'checked':''}> Erforderliche Kraftwerke einplanen und freigeben</label></p>
      <p><label><input id="m-aktiv" type="checkbox" ${plan.aktiv?'checked':''}> Mission einschließlich angezeigter Voraussetzungen automatisch ausführen</label></p>
      <p>Bau und Forschung benötigen zusätzlich ihre jeweiligen Schalter. Individuelle Pläne und Warteschlangen haben Vorrang. ${link('minister','Versorgung einstellen')}</p>
      <div class="steuerleiste"><button class="knopf" id="m-test">Berechnen</button><button class="knopf knopf-cyan" id="m-save">Speichern</button>
      ${plan.aktiv?'<button class="knopf" id="m-stop">Mission anhalten</button>':''}<span role="status" id="m-status"></span></div>`)+`<div id="m-vorschau"></div>`;
    const art=$('#m-art'), pk=$('#m-ort'), key=$('#m-key'), bis=$('#m-bis'), status=$('#m-status');
    let version=0, geprueft=true;
    const aendern=()=>{version++;geprueft=false;$('#m-vorschau').replaceChildren();status.textContent='Noch nicht gespeichert – bitte berechnen.';};
    art.onchange=()=>{
      key.innerHTML=j.katalog[art.value].map(d=>option(d.key,d.name)).join('');
      pk.innerHTML=orte(j)+(['bau','rolle'].includes(art.value)?option('alle','Alle Planeten'):'')+
        (art.value==='rolle'?option('neu','Künftige Kolonien'):'');
      bis.disabled=art.value==='rolle';
    };
    art.onchange();
    const liste=()=>$('#m-liste').innerHTML=plan.ziele.map((x,i)=>`<div class="farm-zeile">${i+1}. ${esc(ort(j,x.planet))} · ${esc(name(x))} ${x.art==='rolle'?'':'→ '+fmt(x.bis)}
      <button class="knopf" data-hoch="${i}" ${i?'':'disabled'}>↑</button> <button class="knopf" data-weg="${i}">Entfernen</button></div>`).join('');
    liste();
    $('#m-add').onclick=()=>{
      if (!key.value || !pk.value || (!bis.disabled && !bis.checkValidity())) return;
      plan.ziele.push({planet:pk.value,key:key.value,art:art.value,bis:bis.disabled?1:+bis.value});
      liste();aendern();
    };
    $('#m-liste').onclick=e=>{
      const {hoch,weg}=e.target.dataset;
      if (weg!=null) plan.ziele.splice(+weg,1);
      else if (+hoch>0) plan.ziele.splice(+hoch-1,0,...plan.ziele.splice(+hoch,1));
      else return;
      liste();aendern();
    };
    $('#m-kraft').onchange=aendern;
    const zeige=d=>{
      $('#m-vorschau').innerHTML=panel('Fortschritt',`${esc(d.fehler)}<p>Restkosten ${res(d.kosten)} · davon fehlen ${res(d.fehlt)} (Metall / Kristall / Tritium)</p>
        <p>Reine Auftragszeit ${zeit(d.sek)} · mit Produktion ca. ${zeit(d.eta)}. Schätzung zu aktuellen Raten, ohne Warteschlangen und spätere Boni.</p>`+
        tab(['Planet','Ziel','Ist / Soll','Fortschritt'],d.fortschritt.map(x=>[ort(j,x.pk),x.key,`${x.ist} / ${x.bis}`,fmt(Math.min(100,x.ist/x.bis*100))+' %'])))+
        (d.bedarf?.length?panel('Transportbedarf',tab(['Ziel','Fehlend M / K / T','Quellen','Versorgung'],d.bedarf.map(x=>[ort(j,x.pk),res(x.offen),x.quellen.map(q=>ort(j,q)).join(', ') || '–',x.aktiv?'nach Bedarf':'aus']))):'')+
        panel('Baufolge · '+d.schritte.length+' offene Schritte',tab(['Planet','Schritt','Grund','M / K / T','Zeit'],d.schritte.map(x=>[ort(j,x.pk),x.name+' '+(x.art==='schiff'?'× '+x.n:x.stufe),x.grund,res(x.kosten),zeit(x.sek)])));
    };
    zeige(j);
    async function senden(speichern,stop=false) {
      if (!aktuell() || j.konto!==aktivesKontoId) return;
      const aktiv=!stop && $('#m-aktiv').checked;
      if (speichern && aktiv && !geprueft) return melde('Bitte zuerst berechnen.');
      const nr=++version;
      try {
        const d=await api('/api/plus/mission',post({version:plan.version,ziele:plan.ziele,aktiv,kraft:$('#m-kraft').checked,speichern,stop}));
        if (!aktuell() || j.konto!==aktivesKontoId || nr!==version) return;
        if (speichern) {melde('Mission gespeichert');window.kommandoSeite('mission');}
        else {geprueft=!d.fehler;zeige(d);status.textContent=d.fehler || 'Vorschau · nicht gespeichert';}
      } catch(e) {status.textContent=e.message;}
    }
    $('#m-test').onclick=()=>senden(false);
    $('#m-save').onclick=()=>senden(true);
    if ($('#m-stop')) $('#m-stop').onclick=()=>senden(true,true);
  }
  function minister(d,panel,tab) {
    if (!d) return '';
    return panel('Tagesproduktion · aus gemeldeten Raten geschätzt',tab(['Rohstoff','Heute','Ziel'],roh.map((k,i)=>[k,fmt(d.produktion?.[k]),fmt(d.ziele[i])])))+
      panel('Energie für zehn weitere Minenstufen',d.plan.map(x=>`<details><summary>${esc(x.name)}</summary>`+
        tab(['Mine','Kosten M / K / T','Amortisation','Kraftwerk bis','Energie'],x.reihe.map(y=>[y.key+' '+(y.l+1),res(y.kosten),y.stunden?fmt(y.stunden)+' h':'–',y.kraft,y.energie]))+'</details>').join(''));
  }
  function kolonien(j,ui) {
    const {box,panel,tab,link,aktuell}=ui;
    box.innerHTML=panel('Kolonie-Manager',`<label>Suche ab <select id="kol-start">${orte(j)}</select></label>
      <p>Bis zu 25 freie Kandidaten. Rang nach Feldern minus dreifacher Distanz. ≈ bedeutet Schätzwert nach Position; die tatsächliche Größe kann abweichen.</p>`+
      tab(['Position','Distanz','Felder','Energie','Tritium'],j.frei.map(x=>[x.key,x.dist,(x.geschaetzt?'≈ ':'')+x.felder,x.energie+' %',x.tritium+' %'])))+
      panel('Spezialisierungen',`Im ${link('mission','Missionsplaner')} als Ziel „Spezialisierung“ für einzelne, alle oder künftige Planeten festlegen.`+
        Object.entries(j.rollen).map(([k,v])=>`<p><b>${esc(k)}</b> · ${Object.entries(v).map(([key,l])=>esc(key)+' '+l).join(' · ')}</p>`).join(''));
    const s=$('#kol-start');s.value=j.start;
    s.onchange=async()=>{
      const key=s.value;
      try {
        const d=await api('/api/plus/kolonien?start='+encodeURIComponent(key));
        if (aktuell() && j.konto===aktivesKontoId && s.isConnected && s.value===key) kolonien(d,ui);
      } catch(e) {melde(e.message);}
    };
  }
  function karte(j) {
    const xy=k=>/^sys_(\d+)_(\d+)/.exec(k)?.slice(1).map(Number);
    const linien=[...j.fluege,...j.feinde].map(f=>({...f,a:xy(f.start),b:xy(f.ziel)})).filter(f=>f.a && f.b);
    const punkte=[...j.orte.map(x=>xy(x.pk)),...linien.flatMap(x=>[x.a,x.b])].filter(Boolean);
    const skala=i=>Math.max(1,...punkte.map(x=>x[i]));
    const w=skala(0),h=skala(1),pos=p=>[10+p[0]*480/w,10+p[1]*190/h];
    return `<svg class="live-karte" viewBox="0 0 500 210" aria-label="Flüge nach System">${punkte.map(p=>`<circle cx="${pos(p)[0]}" cy="${pos(p)[1]}" r="3" fill="currentColor"/>`).join('')}`+
      linien.map(f=>{
        const [x,y]=pos(f.a),[u,v]=pos(f.b),farbe=f.name?'#fb8484':'#31daba';
        const t=f.abflug?Math.min(1,Math.max(0,(Date.now()-f.abflug)/Math.max(1,f.ankunft-f.abflug))):0;
        return `<path d="M${x} ${y} L${u} ${v}" stroke="${farbe}" stroke-dasharray="6 4"><title>${esc(f.zweck)}</title></path>
          <circle r="4" fill="${farbe}" cx="${x+t*(u-x)}" cy="${y+t*(v-y)}"/>`;
      }).join('')+'</svg>';
  }
  function live(j,{box,panel,tab,link}) {
    const v=j.werte;
    box.innerHTML=(j.angriffe.length?panel('Bedrohungen',j.angriffe.map(x=>`<p class="live-alarm">${esc(x.planet)} · ${esc(x.zweck)} · ${esc(x.besitzer)} · <b data-einschlag="${Number(x.ankunft)}"></b></p>`).join('')):'')+
      panel('Imperium · '+j.lage,`<p>Wert ca. ${fmt(j.wert)} RS · ${fmt(v.punkte)} Punkte · Rang ${v.rang || '–'} → Prognose morgen ${j.prognose || '–'} · Flottenplätze ${v.slots}/${v.limit}</p>`+
        tab(['Rohstoff','Lager','pro Minute','pro Stunde','pro Tag'],roh.map(k=>[k,fmt(j.lager[k]),fmt(v.produktion[k]/60),fmt(v.produktion[k]),fmt(v.produktion[k]*24)])))+
      panel('Flüge · eigene türkis, fremde rot',karte(j)+tab(['Mission','Von','Nach','Ankunft'],[...j.fluege,...j.feinde].map(f=>[f.zweck,f.start,f.ziel,fmtZeit(f.ankunft)])))+
      panel('Nächste Aktionen',j.naechste.map(esc).join(' · ')+'<p>'+j.tipps.map(esc).join(' · ')+'</p>'+link('pilot','Autopilot')+' · '+link('mission','Missionen'))+
      panel('Auslastung',tab(['Planet','Bau','Werft','Schiffe vor Ort','Energie'],j.orte.map(p=>[p.name,p.bau || 'frei',p.werft || 'frei',fmt(p.schiffe),p.energie])))+
      panel('Tagesvergleich · Beute und Bergung abzüglich Kampfverlusten und Flugkosten',tab(['Konto','Heute','Gestern','Differenz'],j.vergleich.map(x=>x.offline?[x.name,'offline','–','–']:[x.name,fmt(x.heute),fmt(x.gestern),fmt(x.heute-x.gestern)])))+
      panel('Beobachtete Angreifer',tab(['Name','Angriffe','Zuletzt'],j.beobachtet.map(x=>[x.name,x.n,fmtZeit(x.zeit)])))+
      (j.jaeger?.length?panel('Flottenjäger · letzte 24 Stunden',tab(['Spieler','Bewegungen','Angriffe','Rückflüge','Letzte Ankunft'],j.jaeger.map(x=>[x.name,x.n,x.angriffe,x.heim,fmtZeit(x.ankunft)]))):'')+
      panel('Entscheidungen',tab(['Zeit','Grund'],j.entscheidungen.map(x=>[fmtZeit(x.zeit),x.text])));
    countdown();
  }
  function countdown() {
    for (const b of $$('[data-einschlag]')) b.textContent=Math.max(0,Math.ceil((+b.dataset.einschlag-Date.now())/1000))+' s';
  }
  setInterval(countdown,1000);
  function technik(j,{box,panel,link,post}) {
    box.innerHTML=panel('Systemzustand',`CPU ${j.cpu} % · RAM ${j.ram} MB · System frei ${j.frei} MB · Laufzeit ${zeit(j.laufzeit)}
      <p>${j.hinweise.map(esc).join('<br>') || 'Keine Störung erkannt.'}</p>`)+
      panel('Eine Einstellungsgruppe wiederherstellen',j.dateien.length?`<div class="steuerleiste"><select id="sicherung">${j.dateien.map(x=>option(x,x)).join('')}</select>
      <select id="gruppe-alt">${j.gruppen.map(x=>option(x,x)).join('')}</select><button class="knopf" id="restore">Wiederherstellen</button></div>`:
      `Noch keine Sicherung vorhanden. ${link('wartung','Sicherung einschalten')}`);
    if ($('#restore')) $('#restore').onclick=async()=>{
      const datei=$('#sicherung').value,gruppe=$('#gruppe-alt').value;
      if (j.konto!==aktivesKontoId || !confirm(`${gruppe} mit den Einstellungen aus ${datei} ersetzen? Auch gespeicherte Automatikschalter werden übernommen.`)) return;
      try {await api('/api/plus/technik',post({datei,gruppe}));melde('Gruppe wiederhergestellt');} catch(e) {melde(e.message);}
    };
  }
  return {mission,minister,live,technik,kolonien};
})();
