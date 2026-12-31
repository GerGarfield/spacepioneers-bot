'use strict';
(()=>{
  const box=$('#seite-plus'), dialog=$('#suchdialog');
  const panel=(name,inhalt)=>`<div class="panel"><h3>${esc(name)}</h3>${inhalt}</div>`;
  const link=(key,text)=>`<button class="textlink" type="button" data-zu="${esc(key)}">${esc(text)}</button>`;
  const tab=(kopf,zeilen)=>`<div class="matrix"><table class="daten"><thead><tr>${kopf.map(k=>`<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${zeilen.map(r=>`<tr>${r.map(w=>`<td>${esc(String(w??'–'))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const post=b=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
  const info={
    pilot:`Das Standardprofil passt sich an Flotte, Tritium, Missionsbedarf und Bedrohungen an. Der Wochenplan hat Vorrang. Bestehende Freigaben bleiben erforderlich. Freundesliste: eine ID, ein Name oder @Allianz je Zeile. Verbandsflug nur bei freiem Platz und zwei passenden Startplaneten. ${link('live','Live-Kommandocenter')} · ${link('routen','Lernfunktion')}`,
    minister:`Nur markierte Planeten und Zielstufen. Baupläne haben Vorrang. Auto-Bau und bei Bedarf Auto-Kraftwerke einschalten. Versorgung und Überschussabfuhr nutzen die aktiven Transportquellen und Reserven. ${link('@transport','Transport')} · ${link('mission','Missionen')}`,
    funk:`Für Meldungen den allgemeinen Webhook konfigurieren und Discord unter ${link('meldungen','Benachrichtigungen')} einschalten. Der Kanal für TF Top 20 bleibt separat. Für Befehle Bot-Token und IDs am Server setzen (siehe README).`,
    farm:`Nur einzeln freigegebene Inaktive im KI- oder Spielermodus. Der Manager vergleicht erreichbare Starts nach geschätztem Ertrag pro Flugzeit. Jeder Angriff verlangt neue Spionage und Simulation. Die Prognose ist keine Freigabe. ${link('scanner','Galaxie')} · ${link('@angriff','Auto-Fight & Mindestmenge')} · ${link('routen','Farmrouten & Grenzen')} · ${link('@recycling','Bergung')}`,
    routen:`Nur automatische Angriffe. Sperren haben Vorrang. Einträge durch Komma oder Zeilenumbruch trennen. @ID verwendet die gemeldete Allianz. Die Positivliste erweitert keine Zielfreigabe. Wellen warten auf den Einschlag, die Scanpause und einen neuen Bericht mit eigener Simulation. ${link('@angriff','Auto-Fight & Inaktive')}`,
    einsatz:`Stationierungen bleiben am Ziel. Die Verteilung deckt bestehende Sollbestände aus freigegebenen Überschüssen. Der Ausgleich nutzt freie Frachter und lässt fest konfigurierte Lieferquellen und das Ausbauziel in Ruhe. ${link('flottenstrategie','Wunschflotte bearbeiten')}`,
    bergung:`Die Parallelgrenze für freie Felder gilt auch bei Staffelstarts. Gemeinsame Bergung reserviert nur die noch freie Ladung bestätigter Bot-Flüge. Für Bau und Verteilung zählen erreichbare Felder und die Obergrenzen. ${link('@recycling','TF-Suche und Startplaneten')} · ${link('einsatz','Einsatzorte')} · ${link('meldungen','TF-Meldungen')}`,
    wache:`Verstärkung erfordert aktiven Saveflug, die Strategie „Verteidigung simulieren“, aktuelle Gegnerdaten und 100 verlustfreie Simulationen. Schiffe bleiben am Ziel. ${link('@savefluege','Notfallschutz')} · ${link('einsatz','Freigegebene Planeten')} · ${link('profile','Urlaubsprofil')}`,
    meldungen:`Die Kategorien gelten gemeinsam für die aktivierten Kanäle. Discord wird über die Umgebungsvariable NEBULA_DISCORD_KONTO_1 (je Konto) eingerichtet. ${link('wartung','Telegram einrichten')}`
  };
  let menue,route,profil,timer,flugListe=[],install;
  const teile=Array.from($('#seite-zentrale').children);
  const namen=['Kennzahlen','Automatik','Planeten','Schnellaktionen','Labor'];
  const widgets=[[teile[0]],[teile[1]],[teile[2],teile[3]],[teile[4]],[teile[5]]];
  const speicher=()=>`nebula-ansicht-${aktivesKontoId}`;
  let ansicht;
  function ordnen() {
    for (const i of ansicht.reihe) for (const el of widgets[i]) $('#seite-zentrale').append(el);
    document.body.dataset.akzent=ansicht.farbe;
  }
  function speichern() {
    if (aktivesKontoId) localStorage.setItem(speicher(),JSON.stringify(ansicht));
    ordnen();
  }
  function favoriten() {
    const alt=$('#favoriten');
    if (alt) alt.remove();
    const keys=ansicht.favoriten.filter(k=>menue.has(k));
    if (keys.length) $('#modul-nav').insertAdjacentHTML('afterbegin',`<div id="favoriten">${keys.map(k=>link(k,'★ '+menue.get(k).firstChild.textContent)).join('')}</div>`);
    $('#favorit').textContent=keys.includes(route)?'★':'☆';
    $('#favorit').setAttribute('aria-pressed',String(keys.includes(route)));
  }
  function kontoAnsicht() {
    profil=aktivesKontoId;
    ansicht={reihe:[0,1,2,3,4],farbe:'blau',favoriten:[]};
    try { Object.assign(ansicht,JSON.parse(localStorage.getItem(speicher()))); } catch {}
    ordnen();
    favoriten();
  }
  window.plusNavigation=(key,links)=>{
    clearTimeout(timer);
    route=key; menue=links;
    if (!ansicht || profil!==aktivesKontoId) kontoAnsicht();
    else favoriten();
    if (dialog.open) dialog.close();
  };
  $('#favorit').onclick=()=>{
    ansicht.favoriten=ansicht.favoriten.includes(route)?ansicht.favoriten.filter(k=>k!==route):ansicht.favoriten.concat(route);
    speichern();favoriten();
  };
  function uhr() {
    const b=$('#flug-uhr'), liste=flugListe.filter(f=>f.zeit>Date.now()).sort((a,b)=>a.zeit-b.zeit);
    b.hidden=!liste.length;
    const rest=f=>fmtDauer(Math.ceil((f.zeit-Date.now())/1000));
    if (liste.length) {
      b.textContent=`✈ ${liste.length} · ${rest(liste[0])}`;
      b.title=liste.map(f=>`${f.art} · ${rest(f)}`).join('\n');
    }
  }
  setInterval(uhr,1000);
  window.plusStatus=s=>{
    if (menue && profil!==aktivesKontoId) kontoAnsicht();
    flugListe=s.ankuenfte || [];uhr();
    $('#panik').disabled=s.vorschau || !s.verbunden || !s.config?.plus;
  };
  $('#panik').onclick=async()=>{
    const s=window._status, minuten=s?.config?.plus?.panik, konto=aktivesKontoId;
    if (!minuten || !konto || !confirm(`${s.spielerName}: Flotten aller Planeten für ${minuten} Minuten per Sammel-Saveflug sichern?`)) return;
    try {
      const r=await api('/api/aktion/sammel-saveflug',post({minuten}));
      if (konto===aktivesKontoId) melde(r.ok?`Saveflug: ${r.schiffe} Schiffe · ${r.uebersprungen?.length || 0} Planeten übersprungen`:r.grund || 'Keine Bestätigung');
    } catch(e) { melde(e.message); }
  };
  $('#suchende').onclick=()=>dialog.close();
  document.addEventListener('keydown',e=>{if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='k') { e.preventDefault(); $('#suchen').click(); }});
  $('#suchen').onclick=async()=>{
    const konto=aktivesKontoId, feld=$('#suchfeld');
    dialog.showModal(); feld.value='';feld.focus();
    const treffer=[...menue].map(([key,b])=>[key,b.firstChild.textContent]);
    for (const s of CONFIG_SECTIONS) for (const [,text] of s.felder) treffer.push(['@'+s.id,text]);
    for (const [k,v] of Object.entries(info)) treffer.push([k,v.replace(/<[^>]+>/g,'')]);
    const anzeige=()=>{
      const q=feld.value.trim().toLowerCase();
      const liste=treffer.filter(([,text])=>text.toLowerCase().includes(q)).slice(0,60);
      $('#treffer').innerHTML=liste.map(([k,t],i)=>`<button data-index="${i}">${esc(t)}<small>${esc(menue.get(k)?.firstChild.textContent || '')}</small></button>`).join('') || 'Keine Treffer';
      $('#treffer').onclick=e=>{
        const el=e.target.closest('[data-index]');
        if (!el || konto!==aktivesKontoId) return;
        const [k,,name]=liste[+el.dataset.index];
        window.kommandoSeite(k);
        if (name) {$('[data-gal="liste"]').click();$('#scan-suche').value=name;$('#scan-suche').dispatchEvent(new Event('input'));}
      };
    };
    feld.oninput=anzeige;anzeige();
    if (!konto) return;
    const [j,s,kat,felder]=await Promise.all([api('/api/universum/scan'),api('/api/spielstand'),katalogLade(),api('/api/plus/suche')].map(p=>p.catch(()=>({}))));
    if (!dialog.open || konto!==aktivesKontoId || feld.oninput!==anzeige) return;
    for (const p of s.planeten || []) treffer.push(['imperium',p.name+' · '+p.key]);
    for (const x of j.spieler || []) {
      treffer.push(['scanner',x.name,x.name]);
      for (const p of x.planeten) treffer.push(['scanner',`${p.name || 'Planet'} · ${p.sysKey}:${p.pos} · ${x.name}`,x.name]);
    }
    for (const [name] of Object.values(kat.kampfFelder || {})) treffer.push(['@angriff',name]);
    for (const [k,g] of Object.entries(felder))
      for (const text of g) treffer.push([k,text]);
    anzeige();
  };
  const sicher=window.isSecureContext && 'serviceWorker' in navigator;
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  const installiert=()=>navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const registrierung=sicher && navigator.serviceWorker.register('/sw.js').catch(()=>null);
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e;});
  function appInfo() {
    if (installiert()) return 'App installiert. Unter „Benachrichtigungen“ kannst du dieses Gerät für Push anmelden.';
    const android=`<p><b>Android · Chrome</b></p><p>In den Einstellungen nach „Zertifikat installieren“ suchen → CA-Zertifikat → heruntergeladene Datei auswählen. Dann den HTTPS-Link öffnen.</p>
      <p>Menü ⋮ → Zum Startbildschirm hinzufügen → Installieren.</p>`;
    const apple=`<p><b>iPhone und iPad · Safari</b></p><p>Download erlauben. Einstellungen → Allgemein → VPN und Geräteverwaltung → Nebula Heimnetz → Installieren. Danach unter Allgemein → Info → Zertifikatsvertrauenseinstellungen das volle Vertrauen für Nebula Heimnetz aktivieren. Dann den HTTPS-Link öffnen.</p>
      <p>Teilen → Zum Home-Bildschirm → Als Web-App öffnen (falls angezeigt) → Hinzufügen. Für Push die App vom Home-Bildschirm starten (ab iOS 16.4).</p>`;
    return (sicher && !ios?'<button class="knopf" id="installation">Installieren</button>':'')+
      (ios?apple+android:android+apple);
  }
  async function netzLaden(el,aktion) {
    try {
      const j=await api('/api/heimnetz',aktion?post(aktion):undefined);
      if (!el.isConnected) return;
      if (j.demo) {el.textContent='Vorschau · Zertifikat und QR-Codes findest du auf dem installierten Bot-Server.';return;}
      if (location.protocol==='https:' && aktion && (!j.aktiv || aktion.erneuern)) {
        location.replace(`http://${location.hostname}:8787/#ansicht`);return;
      }
      const auswahl=el.querySelector('select')?.value || location.hostname;
      el.innerHTML=`<div class="steuerleiste"><b>HTTPS ${j.aktiv?'aktiv · Port 8788':'aus'}</b>
        <button id="netz-schalter" class="knopf">${j.aktiv?'HTTPS ausschalten':'HTTPS einschalten'}</button>
        <button id="netz-neu" class="textlink">Adressen aktualisieren</button></div>
        <p>${esc(j.fehler)} Gilt für alle Konten. HTTP auf Port 8787 bleibt erreichbar. ${j.aktiv?'':'App-Installation und Push im WLAN benötigen HTTPS.'}</p>
        <p><a class="knopf knopf-cyan" href="/nebula-heimnetz.crt?speichern" download="nebula-heimnetz.crt">Zertifikat speichern</a> · <a href="/nebula-heimnetz.crt">Direkt öffnen</a></p>
        <p>Beim ersten Start erzeugt und unter <code>daten/nebula-heimnetz.crt</code> gespeichert. Gültig bis ${fmtZeit(j.ablauf)}. Vor dem Vertrauen mit dem Fingerabdruck am Server vergleichen.</p>
        <small>SHA-256</small><br><code>${esc(j.fingerabdruck)}</code>
        ${j.ziele.length?`<p><label>Adresse für beide QR-Codes <select id="netz-ziel">${j.ziele.map(z=>`<option value="${esc(z.name)}">${esc(z.name)}${z.gueltig?'':' · nur HTTP'}</option>`).join('')}</select></label></p>
        <div id="netz-codes"></div><p>Im gleichen WLAN zuerst das Zertifikat installieren, danach die App öffnen. Computernamen funktionieren bei lokaler Namensauflösung. Andernfalls die LAN-IP wählen.</p>`:
        '<p>Keine LAN-Adresse verfügbar. Serverbindung oder Netzwerk prüfen.</p>'}
        <details><summary>Zertifikat erneuern</summary><p>Nur nötig, wenn die gewünschte Adresse fehlt oder das Zertifikat ersetzt werden soll. Danach auf jedem Gerät das alte Zertifikat entfernen und das neue installieren.</p>
        <button class="knopf" id="netz-ersetzen">Neues Zertifikat erzeugen</button></details>`;
      const sel=$('#netz-ziel');
      if (sel) {
        if (j.ziele.some(z=>z.name===auswahl)) sel.value=auswahl;
        sel.onchange=()=>{
          const z=j.ziele.find(t=>t.name===sel.value), https=j.aktiv && z.gueltig;
          const qr=(art,titel,url)=>`<div><b>${titel}</b><a href="${esc(url)}"><img width="192" height="192" alt="${titel}" src="/api/heimnetz/qr?art=${art}&amp;host=${encodeURIComponent(z.name)}&amp;tls=${Number(https)}">${esc(url)}</a></div>`;
          $('#netz-codes').innerHTML=qr('cert','1 · Zertifikat',`http://${z.name}:8787/nebula-heimnetz.crt`)+
            qr('app',https?'2 · App öffnen':'2 · Webansicht',`${https?'https':'http'}://${z.name}:${https?8788:8787}/#ansicht`)+
            (!z.gueltig?'<p>Für HTTPS mit dieser Adresse das Zertifikat einmal erneuern.</p>':'');
        };
        sel.onchange();
      }
      const aendern=async b=>{
        el.querySelectorAll('button').forEach(x=>x.disabled=true);
        await netzLaden(el,b);
      };
      $('#netz-neu').onclick=()=>aendern();
      $('#netz-schalter').onclick=()=>{
        if (!j.aktiv || confirm('HTTPS für alle Konten ausschalten? Offene HTTPS-Verbindungen müssen zu HTTP wechseln.')) aendern({aktiv:!j.aktiv});
      };
      $('#netz-ersetzen').onclick=()=>{
        if (confirm('Zertifikat ersetzen? Alle verbundenen Geräte müssen dem neuen Zertifikat erneut vertrauen.')) aendern({erneuern:true,fingerabdruck:j.fingerabdruck});
      };
    } catch(e) {
      if (!el.isConnected) return;
      el.textContent=e.message+' ';
      const neu=document.createElement('button');neu.className='knopf';neu.textContent='Neu laden';neu.onclick=()=>netzLaden(el);el.append(neu);
    }
  }
  function anpassen() {
    box.innerHTML=panel('Heimnetz · HTTPS & QR-Codes','<div id="netz-status">Ermittle Netzwerkadressen …</div>')+
      panel('App installieren',appInfo())+panel('Reihenfolge der Übersicht',ansicht.reihe.map((i,n)=>`<div class="plus-zeile"><b>${namen[i]}</b>
      <button class="knopf" data-ort="${n}" data-richtung="-1" ${!n?'disabled':''}>↑</button>
      <button class="knopf" data-ort="${n}" data-richtung="1" ${n===4?'disabled':''}>↓</button></div>`).join('')+
      `<p>Seiten mit dem Stern neben der Überschrift als Favoriten markieren. Diese Ansicht wird je Konto in diesem Browser gespeichert.</p>
      <label>Akzentfarbe <select id="akzent"><option value="blau">Blau</option><option value="gruen">Smaragd</option><option value="violett">Violett</option></select></label>`);
    netzLaden($('#netz-status'));
    $('#akzent').value=ansicht.farbe;
    $('#akzent').onchange=e=>{ansicht.farbe=e.target.value;speichern();};
    if ($('#installation')) $('#installation').onclick=async()=>{if (!install) return melde('Im Browsermenü „Zum Startbildschirm“ wählen.');await install.prompt();install=null;};
    box.querySelectorAll('[data-ort]').forEach(b=>b.onclick=()=>{
      const r=ansicht.reihe,i=+b.dataset.ort,j=i+Number(b.dataset.richtung);
      [r[i],r[j]]=[r[j],r[i]];speichern();anpassen();
    });
  }
  async function push(entfernen) {
    const konto=aktivesKontoId;
    try {
      if (!entfernen && Notification.permission!=='granted' && await Notification.requestPermission()!=='granted')
        return melde('Mitteilungen für Nebula in den Geräteeinstellungen erlauben.');
      if (!await registrierung) return melde('App-Dienst nicht verfügbar. HTTPS und Zertifikat prüfen.');
      const key=(await api('/api/plus/push')).key;
      const sw=await navigator.serviceWorker.ready;
      let sub=await sw.pushManager.getSubscription();
      if (!entfernen && !sub) sub=await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      if (!sub || konto!==aktivesKontoId) return melde('Kein Gerät angemeldet.');
      if (sub.options.applicationServerKey) {
        const alt=btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
        if (alt!==key) return melde('Dieses Gerät ist für ein anderes Konto angemeldet. Dort zuerst abmelden.');
      }
      await api('/api/plus/push',post({...sub.toJSON(),entfernen}));
      if (entfernen) await sub.unsubscribe();
      melde(entfernen?'Gerät abgemeldet':'Gerät angemeldet. Push aktivieren und speichern.');
    } catch(e) {melde(e.message);}
  }
  function farmAnzeige(d) {
    if (!d) return panel('Farm-Manager','Kein aktueller Spielstand.');
    const liste=d.ziele.sort((a,b)=>(b.proStunde??-Infinity)-(a.proStunde??-Infinity));
    const status=`Auto-Fight: ${d.angriffe?esc(d.modus):'aus'} ${d.test?'· Testmodus':''} · Mindestmenge ${fmt(d.minimum)} · Kampfbergung ${d.bergung?'an':'aus'}`;
    return panel('Farm-Ranking',`<p>${status}</p>
      ${d.ranking?.length?tab(['Spieler','Siege / Kämpfe','Netto je Flugstunde'],d.ranking.map(x=>[x.name,`${x.siege} / ${x.anzahl}`,x.proStunde==null?'–':fmt(x.proStunde)])):'Noch keine Kämpfe mit aktuellen Spielern.'}`)+
      panel('Freigaben & Prognose',`<button type="button" class="knopf" id="farm-scanner">Inaktive auswählen</button>
      <p>Netto/h basiert auf Kämpfen mit bekannten Flugkosten und geschätzter Hin- und Rückflugzeit. „Ab“ berücksichtigt Scanpausen und Manager-Sperren. Flugfenster und Flotten werden beim Start geprüft.</p>
      ${d.auftrag?`Sonde vorgemerkt: ${esc(d.auftrag)}`:''}
      <div id="farm-liste">${liste.map(p=>`<div class="farm-zeile"><b>${esc(p.name)} · ${esc(p.key)}</b> · ${p.freigabe?(p.inaktiv?'Freigegeben':'Inaktivität nicht bestätigt'):'Historie'}
        <p>Netto/h ${p.proStunde==null?'–':fmt(p.proStunde)} · Letzter Lagerwert ${p.lager==null?'–':fmt(p.lager)} ${p.scan?'('+fmtZeit(p.scan)+')':''}
        · Schwelle geschätzt ${p.ab?fmtZeit(p.ab):'–'} · Ab ${p.fruehestens>Date.now()?fmtZeit(p.fruehestens):'jetzt'}</p>
        <div class="steuerleiste">${farmAktion(p)}</div>${farmProfil(p)}</div>`).join('') || 'Noch keine Freigaben oder Kämpfe mit Spielern.'}</div>`);
  }
  function einstellungen(key,j) {
    const feld=([k,[label,def,min,max]])=>{
      const v=j.werte[k];
      if (Array.isArray(def)) return `<fieldset><legend>${esc(label)}</legend>${j.planeten.map(p=>`<label><input type="checkbox" name="${k}" value="${esc(p.key)}" ${v.includes(p.key)?'checked':''}> ${esc(p.name)}</label>`).join('')}</fieldset>`;
      if (typeof def==='boolean') return `<label><input name="${k}" type="checkbox" ${v?'checked':''}> ${esc(label)}</label>`;
      if (typeof def==='string') return `<label>${esc(label)}<textarea name="${k}" maxlength="3000">${esc(v)}</textarea></label>`;
      return `<label>${esc(label)}<input name="${k}" type="number" required min="${min}" max="${max}" value="${v}" step="${k==='panik'?10:1}"></label>`;
    };
    const teil=key==='farm'?farmAnzeige(j.farm):key==='meldungen'?panel('Geräte und Zustellung',`Discord: ${esc(j.discord)} · Push: ${esc(j.push)}
      <p>${ios && !installiert()?'Für Push ab iOS 16.4 die App vom Home-Bildschirm starten.':sicher && 'PushManager' in window && 'Notification' in window?'<button class="knopf" id="push-an">Gerät anmelden</button> <button class="knopf" id="push-aus">Abmelden</button>':'Push ist nur über HTTPS oder localhost mit unterstütztem Browser verfügbar.'}</p>`+
      tab(['Zeit','Kategorie','Nachricht'],j.liste.map(x=>[fmtZeit(x.zeit),x.art,x.text]))):
      key==='minister'?leitstand.minister(j.wirtschaft,panel,tab):
      key==='pilot'?panel('Aktuelle Entscheidung',esc(j.lage || 'Kein Spielstand')):
      key==='funk'?panel('Verbindung',`Allgemeiner Webhook: ${j.funk?.webhook?(j.funk.aktiv?'aktiv':'deaktiviert'):'fehlt'} · Bot: ${esc(j.funk?.bot || 'Vorschau')}<p>/status · /flotten · /rohstoffe · /angriffe · /save · /pause</p>`):
      key==='wache'?panel('Aktuelle Verteidigungsprognose',j.prognose?.length?tab(['Planet','Angriffe','Simulation'],j.prognose.map(x=>[x.name,x.angriffe,x.halten?'100× verlustfrei':'Keine sichere Prognose'])):'Keine Bedrohung.')+link('statistik','Angreiferhistorie'):
      key==='routen'?panel('Angriffsverluste heute',fmt(j.verluste || 0)+' Rohstoffe · '+link('ki-beobachtung','Zielerträge')) :
      key==='bergung'?panel('Errechneter Sollbestand',(j.bedarf || []).map(x=>`${esc(j.planeten.find(p=>p.key===x.planet)?.name)}: ${x.bis} × ${esc(x.key)}`).join(' · ') || 'Kein aktueller Bedarf oder Nachbau und Verteilung ausgeschaltet.'):'';
    box.innerHTML=`<form class="panel" id="plus-form"><p>${info[key]}</p><div class="plus-felder">${Object.entries(j.schema).map(feld).join('')}</div>
      <div class="steuerleiste"><button class="knopf knopf-cyan">Speichern</button><span id="plus-status" role="status"></span></div></form>`+teil;
    if ($('#push-an')) { $('#push-an').onclick=()=>push(false);$('#push-aus').onclick=()=>push(true); }
    const form=$('#plus-form'),status=$('#plus-status');
    if ($('#farm-liste')) $('#farm-liste').onclick=e=>farmKlick(e,j.konto,()=>window.kommandoSeite('farm'));
    if ($('#farm-scanner')) $('#farm-scanner').onclick=()=>{window.kommandoSeite('scanner');$('[data-gal="inaktiv"]').click();};
    form.oninput=()=>{status.textContent='Ungespeicherte Änderungen';};
    form.onsubmit=async e=>{
      e.preventDefault();
      if (j.konto!==aktivesKontoId) return;
      const f=new FormData(form), b={};
      for (const [k,[,v]] of Object.entries(j.schema)) b[k]=Array.isArray(v)?f.getAll(k):typeof v==='boolean'?f.has(k):typeof v==='number'?Number(f.get(k)):f.get(k);
      try {
        await api('/api/plus/'+key,post(b));
        if (form.isConnected && aktivesKontoId===j.konto) {melde('Einstellungen gespeichert'); window.kommandoSeite(key,false);}
      } catch(err) { status.textContent=err.message; }
    };
  }
  function grafik(name,reihe,key) {
    const daten=reihe.filter(x=>Number.isFinite(x[key])), max=Math.max(1,...daten.map(x=>Math.abs(x[key])));
    const min=key==='punkte'?Math.min(...daten.map(x=>x[key])):0;
    return panel(name,!daten.length?'Noch keine Messwerte.':`<b>${fmt(daten.at(-1)[key])}</b> · ${fmtZeit(daten.at(-1).zeit)}
      <div class="plus-chart">${daten.map(x=>`<i title="${fmtZeit(x.zeit)} · ${fmt(x[key])}" style="height:${Math.max(3,Math.abs(x[key]-min)*100/(max-min || 1))}%;background:var(--${x[key]<0?'rot':'cyan'})"></i>`).join('')}</div>
      <small>${fmtZeit(daten[0].zeit)} bis ${fmtZeit(daten.at(-1).zeit)} · ${key==='punkte'?'Basis '+fmt(min):'Rot = negativ'}</small>`);
  }
  function statistik(j) {
    box.innerHTML=panel('Alle Konten',tab(['Konto','Punkte','Produktion/h','Flotten','Netto 24 h'],j.kompakt.map(x=>[x.name,x.offline?'Offline':fmt(x.punkte),x.offline?'–':fmt(Object.values(x.produktion).reduce((a,b)=>a+b,0)),x.offline?'–':`${x.slots}/${x.limit}`,x.offline?'–':fmt(x.netto)])))+
      `<div class="plus-grid">${grafik('Raid-Netto je Stunde',j.reihe,'netto')}${grafik('Angriffsverluste je Stunde',j.reihe,'verlust')}${grafik('Punkteentwicklung',j.punkte,'punkte')}${grafik('Produktion je Stunde',j.punkte,'produktion')}${grafik('Bergung · bestätigte Rückfracht je Stunde',j.reihe,'bergung')}
      ${panel('Bergung · 24 Stunden',`<h2>${fmt(j.reihe.reduce((n,x)=>n+x.bergung,0))} Rohstoffe</h2>Nur vom Spiel gemeldete Ladungen auf Recycler-Rückflügen. Keine Schätzwerte.`)}</div>`+
      panel('Angreiferhistorie · bis zu 31 Tage',j.angreifer.length?tab(['Angreifer','Angriffe','Häufigste Stunde','Zuletzt'],j.angreifer.map(a=>[a.name,a.anzahl,a.stunden.indexOf(Math.max(...a.stunden))+' Uhr',fmtZeit(a.zeit)])):'Keine beobachteten Angriffe.');
  }
  function zeitachse(s) {
    const jetzt=Date.now(), events=(s.flotten || []).map(f=>[f.zweck,f.ankunft,f.abflug]);
    for (const p of s.planeten || []) if (p.bauauftrag) events.push([p.name+' · '+p.bauauftrag.key,p.bauauftrag.fertigUm,p.bauauftrag.start]);
    if (s.forschungsauftrag) events.push(['Labor · '+s.forschungsauftrag.key,s.forschungsauftrag.fertigUm]);
    const offen=events.filter(x=>x[1]>jetzt).sort((a,b)=>a[1]-b[1]);
    const max=(offen.at(-1)?.[1] || jetzt)-jetzt;
    box.innerHTML=panel('Ab jetzt · nach Ankunft oder Abschluss',offen.map(([titel,ende])=>`<p>${esc(titel)} · ${fmtZeit(ende)} · ${fmtDauer(Math.ceil((ende-jetzt)/1000))}</p><div class="zeitbalken" style="width:${(ende-jetzt)*100/max}%"></div>`).join('') || 'Keine laufenden Aufträge.');
  }
  function prognose(s,kat) {
    const konto=aktivesKontoId;
    if (!s.planeten?.length) {box.textContent='Kein Spielstand.';return;}
    box.innerHTML=panel('Ausbau bis zur Zielstufe',`<form id="prognose" class="steuerleiste">
      <select aria-label="Planet">${s.planeten.map(p=>`<option value="${esc(p.key)}">${esc(p.name)}</option>`).join('')}</select>
      <select aria-label="Gebäude">${Object.entries(kat.gebaeude).filter(([,d])=>!d.klassenLimit || d.klassenLimit.includes(s.klasse)).map(([k,d])=>`<option value="${esc(k)}">${esc(d.name)}</option>`).join('')}</select>
      <label>Zielstufe <input type="number" min="1" max="100" required></label><button class="knopf knopf-cyan">Berechnen</button></form>
      <p>Schätzung ab jetzt bei konstanter Produktion und freiem Bauplatz. Voraussetzungen und zusätzliche Kraftwerke sind nicht eingerechnet. ${link('planung','Zum Bauplan')}</p><div id="kostenreihe"></div>`);
    const form=$('#prognose'), [pk,k,bis]=form.elements, aus=$('#kostenreihe');
    form.onchange=e=>{if (e.target!==bis) bis.value=(s.planeten.find(p=>p.key===pk.value).gebaeude[k.value] || 0)+1;aus.textContent='';};
    form.onchange({});
    form.onsubmit=async e=>{
      e.preventDefault();
      if (konto!==aktivesKontoId) return;
      try {
        const j=await api('/api/plus/prognose?'+new URLSearchParams({planet:pk.value,key:k.value,bis:bis.value}));
        aus.innerHTML=!j.stufen.length?'Ziel bereits erreicht.':`<p>Gesamt: ${fmt(j.kosten.metall)} M · ${fmt(j.kosten.kristall)} K · ${fmt(j.kosten.tritium)} T · ${j.sekunden==null?'Lieferung erforderlich':fmtDauer(Math.ceil(j.sekunden))}</p>`+
          tab(['Stufe','Metall','Kristall','Tritium','Bauzeit','Energie frei'],j.stufen.map(x=>[x.stufe,...['metall','kristall','tritium'].map(k=>fmt(x.preis[k] || 0)),fmtDauer(x.zeit),x.energie.erzeugung-x.energie.verbrauch]));
      } catch(err) {aus.textContent=err.message;}
    };
  }
  function honig(j,aktuell) {
    const c=j.config, modi={aus:'Aus',lernen:'Beobachten & simulieren',tarnen:'Täuschung bei Spionage',falle:'Honigtopf · Hinterhalt'};
    const select=(k,label,werte)=>`<label>${label}<select name="${k}">${Object.entries(werte).map(([v,t])=>`<option value="${v}" ${c[k]===v?'selected':''}>${t}</option>`).join('')}</select></label>`;
    const zahl=(k,label,min=0,max=1e12)=>`<label>${label}<input type="number" min="${min}" max="${max}" required name="${k}" value="${c[k]}"></label>`;
    const check=(k,label)=>`<label><input type="checkbox" name="${k}" ${c[k]?'checked':''}> ${label}</label>`;
    const uhr=t=>t?new Date(t).toLocaleTimeString('de-DE'):'–';
    const sek=t=>t==null?'–':(t/1000).toFixed(1)+' s';
    const neu=j.konto;
    box.innerHTML=`<div id="lock-live"></div><form id="lock-form" autocomplete="off">`+
      panel('KI-Locksystem · Operation Honigtopf',`<div class="plus-felder">
      ${select('modus','Betriebsart',modi)}
      ${select('wahl','Planetenauswahl',{fest:'Fest · erster markierter Planet',auto:'Größte Flotte der Auswahl',hybrid:'Größte Flotte mit Mindestanteil'})}
      ${zahl('anteil','Mindestanteil am Flottenwert (%)',1,100)}</div>
      <p>Freigegebene Lockplaneten · Beobachtung für alle markierten Planeten, nur eine aktive Falle.</p>
      <div class="plus-felder">${j.orte.map(p=>`<label><input type="checkbox" name="planet" value="${esc(p.key)}" ${c.planeten.includes(p.key)?'checked':''}> ${esc(p.name)}</label>`).join('')}</div>
      <p>Beobachten sendet keine Spielbefehle. Täuschung und Honigtopf reservieren die Flotte und starten echte Leertransporte zu einem zweiten eigenen Planeten. Automatische Nachtflüge und Notfallschutz haben Vorrang. Ein Rückflug lässt sich nicht mehr verschieben.</p>
      <details><summary>Rückkehr, Simulation und Schutz</summary><div class="plus-felder">
      ${select('tempo','Rückkehr',{adaptiv:'Adaptiv · KI-Verhalten und Latenz',sicher:'Sicher · 30 s',praezise:'Präzise · 10 s',extrem:'Spätestmöglich mit Reserve'})}
      ${zahl('vorlauf','Start vor Sonde (s)',5,60)}${zahl('nachlauf','Puffer nach Sonde (s)',2,30)}
      ${zahl('reserve','Mindestens vor Einschlag (s)',5,60)}${zahl('treibstoff','Tritiumreserve')}
      ${zahl('verlust','Max. Verlustwert (%)',0,10)}${zahl('vernichtung','Min. vernichtete Schiffe (%)',0,100)}
      ${zahl('schwach','Günstige Schiffe zurücklassen',0,1000)}
      ${check('aufklaerung','Defensive Aufklärung ab freigegebenen Starts')}
      ${check('hilfe','Verstärkung gemäß Einsatzorten & Wertschutz')}</div>
      <p>Nur Honigtopf: Angriff nur bei frischer Aufklärung und 100 simulierten Siegen annehmen. Ohne sichere Rückkehr keine neue Täuschung. ${link('wache','Verstärkung')} · ${link('@savefluege','Notfallschutz')}</p></details>
      <details><summary>Köderlager und Recycling</summary><div class="plus-felder">
      ${check('schuetzen','Köder vor automatischen Ausgaben schützen')}${check('liefern','Köder aus aktiven Transportquellen auffüllen')}
      ${zahl('metall','Ziel Metall')}${zahl('kristall','Ziel Kristall')}${zahl('tritium','Ziel Tritium')}
      ${check('bergung','TF-Bergung und Restfelder')}${zahl('extra','Zusätzliche Kapazität (%)',0,100)}${zahl('tfNachlauf','Bergung nach Einschlag (s)',3,60)}</div>
      <p>Nur Honigtopf. Es gelten die Quellen und Grenzen aus ${link('@transport','Transport')} und ${link('bergung','Recycling')}. Von anderen Planeten geborgene Rohstoffe landen zunächst am Recycler-Startort.</p></details>
      <details><summary>Discord · eigener Kanal</summary><div class="plus-felder">${check('discord','Fallenmeldungen ohne Koordinaten')}
      <label>Webhook<input type="password" name="url" autocomplete="new-password" placeholder="${j.hook?'Gespeichert · leer lassen':'Discord-Webhook-URL'}"></label>
      <label><input type="checkbox" name="loeschen"> Link löschen</label></div></details>
      <div class="steuerleiste"><button class="knopf knopf-cyan" ${j.demo?'disabled':''}>Einstellungen speichern</button>
      <button type="button" class="knopf" id="lock-stop" ${j.demo?'disabled':''}>Ausschalten</button><span role="status"></span></div>`)+
      '</form><div id="lock-daten"></div>';
    const f=$('#lock-form');
    let schreibt=false;
    function render(r) {
      const s=r.stand || {}, p=s.plan || {}, k=s.kampf, fl=r.flug, lager=r.lager;
      const name=key=>r.orte.find(o=>o.key===key)?.name || '–';
      $('#lock-live').innerHTML=panel(`${name(r.pk)} · ${modi[r.config.modus]}`,
        `<p><b>${esc(r.block || fl?.phase || s.text || 'Warte auf Spielstand')}</b> · Flottenwert vor Ort ${fmt(r.anteil)} %</p>
        ${r.config.modus==='lernen' && s.text?`<p>Simulation: ${esc(s.text)}</p>`:''}
        ${lager?`<p>Metall ${fmt(lager.metall)} · Kristall ${fmt(lager.kristall)} · Tritium ${fmt(lager.tritium)} · Recycler vor Ort: ${fmt(r.kapazitaet)} Kapazität</p>`:''}
        ${fl || p.letzte?`<p>Letzte Sonde ${uhr(p.letzte)} · Rückruf ${uhr(fl?.rueckruf || p.rueckruf)} · Landung ${uhr(fl?.landung || p.landung)} · Reserve ${sek(p.reserve)}</p>`:''}
        ${k?`<p>${esc(k.grund)}${k.siege==null?'':` · ${k.siege}/100 Siege · ${fmt(k.vernichtung)} % vernichtet · Verlust ${fmt(k.verlust)} · TF geschätzt ${fmt(k.tf)}`}</p>`:''}`+
        tab(['KI','Anflug','Ankunft','In'],r.fluege.filter(e=>!e.ende).map(e=>[e.ki,e.art,uhr(e.an),sek(e.an-r.jetzt)])));
      $('#lock-daten').innerHTML=panel('Lernprofile nach Lockplanet',
        '<p>Ab drei beobachteten Angriffen mit Kontrollsonden fließt das Muster in die adaptive Planung ein. Späte Sonden verkürzen die sichtbare Zeit, nie die Sicherheitsreserve.</p>'+
        tab(['Planet','KI','Sonden','Angriffe','Mit Kontrollscan','Später Scan vor Einschlag','Typischer Abstand','Siege'],
          r.profile.map(e=>[name(e.pk),e.ki,e.sonden,e.angriffe,e.n,sek(e.spaet),sek(e.takt),e.siege])))+
        panel('Bilanz · alle Lockplaneten',tab(['Zeitraum','Sonden','Flotte abwesend','Angriffe','Siege','Komplett vernichtet','Schiffe zerstört','Geborgen','Verlust','Tritium','Netto'],
          r.perioden.map(e=>[e.tage?e.tage+' T.':'Gespeichert',e.sonden,e.leer,e.angriffe,e.siege,e.komplett,e.zerstoert,fmt(e.geborgen),fmt(e.verlust),fmt(e.kosten),fmt(e.netto)]))+
        '<p>Beobachtete Ereignisse, keine Garantie für Täuschung. Verlust vor Wiederaufbau. Nur zugeordnete Bergungen und Kosten des Locksystems.</p>'+
        tab(['Köder ab','Scans','Anschließende Angriffe (30 Min.)','Anteil'],r.gruppen.map(g=>[fmt(g.min),g.n,g.folgen,g.n?fmt(100*g.folgen/g.n)+' %':'–']))+
        (r.empfehlung?`<p>Höchste beobachtete Angriffsquote: Gruppe ab ${fmt(r.empfehlung.min)} Ressourcen (${r.empfehlung.n} Scans).</p>`:'<p>Für einen Ködervergleich fehlen noch Beobachtungen (ab 10 Scans je Gruppe).</p>'))+
        panel('Letzte Anflüge',tab(['Ankunft','Planet','KI','Art','Verlauf','Lager'],r.fluege.map(e=>[fmtZeit(e.an),name(e.pk),e.ki,e.art,e.ende || 'Unterwegs',e.lager==null?'–':fmt(e.lager)])))+
        panel('Fallenprotokoll',tab(['Zeit','Meldung'],r.buch.map(e=>[fmtZeit(e.zeit),e.text])));
    }
    render(j);
    async function speichern(aus) {
      if (schreibt || !aktuell() || neu!==aktivesKontoId) return;
      const data=new FormData(f), config={...c};
      if (aus) config.modus='aus';
      else for (const [k,v] of Object.entries(c)) config[k]=k==='planeten'?data.getAll('planet'):
        typeof v==='boolean'?data.has(k):typeof v==='number'?Number(data.get(k)):data.get(k);
      if (['tarnen','falle'].includes(config.modus) && !confirm('Echte Flüge und Flottenreservierung für dieses Konto freigeben?')) return;
      schreibt=true;
      try {
        const r=await api('/api/plus/honig',post({config,ich:j.ich,version:j.version,url:aus?'':data.get('url').trim(),loeschen:!aus && data.has('loeschen')}));
        if (aktuell() && neu===aktivesKontoId) {clearTimeout(timer);honig(r,aktuell);melde('Locksystem gespeichert');}
      } catch(e) {f.querySelector('[role=status]').textContent=e.message;}
      finally {schreibt=false;}
    }
    f.onsubmit=e=>{e.preventDefault();speichern(false);};
    $('#lock-stop').onclick=()=>speichern(true);
    const refresh=async()=>{
      if (!aktuell() || !f.isConnected || neu!==aktivesKontoId) return;
      try {
        const r=await api('/api/plus/honig');
        if (aktuell() && f.isConnected && neu===aktivesKontoId && !schreibt) render(r);
      } catch(e) {if (f.isConnected) $('#lock-live').textContent=e.message;}
      if (aktuell() && f.isConnected) timer=setTimeout(refresh,2000);
    };
    if (!j.demo) timer=setTimeout(refresh,2000);
  }
  function discord(j) {
    box.innerHTML=panel('Top 20 Trümmerfelder · alle vier Stunden',`<p>Dieser Webhook erhält ausschließlich eine Rangliste nach Metall + Kristall, unabhängig von den Fluggrenzen. Positionen in eigenen Systemen bleiben verborgen.</p>
      <form id="tf-hook" autocomplete="off"><div class="plus-felder">
      <label>Discord-Webhook für den Zielkanal<input type="password" autocomplete="new-password" name="url" placeholder="${j.eingerichtet?'Gespeichert · leer lassen zum Behalten':'https://discord.com/api/webhooks/…'}"></label>
      <label><input type="checkbox" name="aktiv" ${j.aktiv?'checked':''}> Automatisch alle 4 Stunden posten</label></div>
      <p>Versand um 00:00, 04:00, 08:00, 12:00, 16:00 und 20:00 Uhr (Serverzeit). 15 Sekunden vorher ruft der Bot die Trümmerfelder neu ab. Bei einem Fehler versucht er es zum Termin erneut. Ohne aktuelle Daten entfällt der Termin. Die Adresse bleibt auf dem Bot-Server.</p>
      <div class="steuerleiste"><button class="knopf knopf-cyan">Speichern</button>${j.eingerichtet?'<button type="button" class="knopf knopf-rot" id="hook-weg">Webhook löschen</button>':''}<span role="status"></span></div></form>`)+
      panel('Versandstatus',`${j.aktiv?'Aktiv':'Aus'} · ${esc(j.status || 'Noch kein Versand')}<p>Zuletzt zugestellt: ${j.letzter?fmtZeit(j.letzter):'–'} · Nächster Termin: ${j.aktiv && j.naechster?fmtZeit(j.naechster):'–'}</p>${j.tfStand?`<p>TF-Daten des letzten Reports: ${fmtZeit(j.tfStand)}</p>`:''}`);
    const f=$('#tf-hook');
    const save=async loeschen=>{
      if (j.konto!==aktivesKontoId) return;
      try {
        const r=await api('/api/plus/tf-discord',post({url:f.elements.url.value,aktiv:f.elements.aktiv.checked,loeschen}));
        f.reset();
        if (f.isConnected && r.konto===aktivesKontoId) {discord(r);melde(loeschen?'Webhook gelöscht':'Webhook gespeichert');}
      } catch(e) {f.querySelector('span').textContent=e.message;}
    };
    f.onsubmit=e=>{e.preventDefault();save(false);};
    if ($('#hook-weg')) $('#hook-weg').onclick=()=>save(true);
  }
  window.kommandoKarte=async j=>{
    const ort=$('#gal-karte'), konto=aktivesKontoId;
    ort.innerHTML='';
    if (!j?.spieler?.length) {ort.textContent='Bitte zuerst das Universum scannen.';return;}
    const map=new Map();
    const system=key=>{
      if (!/^sys_\d+_\d+$/.test(key)) return;
      if (!map.has(key)) {
        const [,x,y]=key.split('_').map(Number);
        map.set(key,{key,x,y,planeten:[],tf:[],routen:[]});
      }
      return map.get(key);
    };
    for (const s of j.spieler) for (const p of s.planeten) system(p.sysKey)?.planeten.push({s,p});
    for (const key of j.npcSysteme || []) {const x=system(key);if (x) x.npc=true;}
    for (const [k,v] of Object.entries(j.truemmerfelder || {})) system(k.split(':')[0])?.tf.push([k,v]);
    ort.innerHTML=`<div class="steuerleiste"><select id="kartenfilter" aria-label="Kartenebene">
      <option value="alle">Alle Systeme</option><option value="tf">Trümmerfelder</option><option value="gewinn">Netto nach System</option>
      <option value="npc">NPC</option><option value="ki">KI</option><option value="spieler">Spieler</option><option value="inaktiv">Inaktive Spieler</option></select>
      <label><input id="linien" type="checkbox" checked> Flugrouten</label><button class="knopf" id="karte-neu">Flüge aktualisieren</button></div>
      <p>Türkis: eigene Planeten · Blau: KI · Orange: Spieler · Grau: NPC · Gelber Ring: Trümmer · Netto: Grün / Rot</p>
      <div id="sternfeld"></div><div id="system-details">System für Details auswählen.</div>`;
    const feld=$('#sternfeld'), filter=$('#kartenfilter'), linien=$('#linien');
    let region={},fluege=[],auswahl,inaktive=new Map();
    const ruht=({s,p})=>inaktive.get(`${p.sysKey}:${p.pos}`)===s.besitzer;
    const zeichne=()=>{
      const punkte=[...map.values()], typ=filter.value;
      const w=Math.max(1,...punkte.map(x=>x.x))+2,h=Math.max(1,...punkte.map(x=>x.y))+2;
      const farbe=x=>x.planeten.some(t=>t.s.besitzer===j.eigeneId)?'#37f8cd':x.planeten.some(t=>!t.s.ki)?'#ffae53':x.planeten.length?'#749eff':'#677b95';
      const sichtbar=x=>typ==='alle' || (typ==='gewinn' && Object.hasOwn(region,x.key)) || (typ==='tf' && x.tf.length) ||
        (typ==='inaktiv' && x.planeten.some(ruht)) || (typ==='npc' && x.npc) || (typ==='spieler' && x.planeten.some(t=>!t.s.ki)) || (typ==='ki' && x.planeten.some(t=>t.s.ki));
      const max=Math.max(1,...Object.values(region).map(Math.abs));
      feld.innerHTML=`<svg viewBox="-1 -1 ${w} ${h}" aria-label="Systemkarte">${linien.checked?fluege.map(({a,b,eigen})=>`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${eigen?'#7fefff':'#ff829e'}" stroke-width=".09" stroke-dasharray=".22 .12"/>`).join(''):''}
      ${punkte.filter(sichtbar).map(x=>{
        const netto=region[x.key] || 0;
        const r=typ==='gewinn'?.15+.3*Math.sqrt(Math.abs(netto)/max):x.planeten.length || x.tf.length?.32:.12;
        return `<circle data-system="${x.key}" cx="${x.x}" cy="${x.y}" r="${r}" fill="${typ==='gewinn'?(netto<0?'#ff6c83':'#49ed9f'):farbe(x)}" stroke="${x.tf.length?'#ffdc62':'none'}" stroke-width=".08"><title>${x.key} · ${esc(x.planeten.map(t=>t.s.name).join(', '))} · TF ${x.tf.length} · Netto ${fmt(netto)}</title></circle>`;
      }).join('')}</svg>`;
      if (auswahl) {
        const x=auswahl;
        $('#system-details').innerHTML=`<h3>${x.key} · Netto ${fmt(region[x.key] || 0)}</h3>`+
          tab(['Position','Besitzer / Art','Details'],[
            ...x.planeten.map(t=>[t.p.pos,t.s.name+(ruht(t)?' (i)':''),t.p.name]),
            ...(x.npc?[[4,'NPC','–']]:[]),
            ...x.tf.map(([k,t])=>[k.split(':')[1],'TF',`${fmt(t.metall)} M · ${fmt(t.kristall)} K`]),
            ...x.routen.map(f=>['↗',f.art,`${f.a.key} → ${f.b.key} · ${fmtZeit(f.zeit)}`])]);
      }
    };
    feld.onclick=e=>{auswahl=map.get(e.target.dataset.system);if (auswahl) zeichne();};
    filter.onchange=linien.onchange=zeichne;
    const aktualisiere=async()=>{
      try {
        const [s,d,z]=await Promise.all([api('/api/spielstand?fremd=1'),api('/api/plus/statistik'),api('/api/spielerziele').catch(()=>null)]);
        if (!feld.isConnected || konto!==aktivesKontoId) return;
        inaktive=new Map((z?.ziele || []).filter(t=>t.inaktiv).map(t=>[t.key,t.besitzer]));
        region=d.region || {};
        fluege=[];
        for (const x of map.values()) x.routen=[];
        for (const f of [...(s.flotten || []),...(s.fremdfluege || [])]) {
          const a=system((f.startPlanetKey || f.start || '').split(':')[0]);
          const b=system((f.zielPlanetKey || f.ziel || f.zielSys || '').split(':')[0]);
          if (!a || !b || f.ankunft<Date.now()) continue;
          const eintrag={a,b,art:f.zweck,zeit:f.ankunft,eigen:!f.start};
          fluege.push(eintrag);a.routen.push(eintrag);if (a!==b) b.routen.push(eintrag);
        }
        zeichne();
      } catch { if (feld.isConnected) melde('Flugdaten derzeit nicht verfügbar.'); }
    };
    $('#karte-neu').onclick=aktualisiere;
    zeichne();await aktualisiere();
  };
  window.plusLaden=async(key,aktuell)=>{
    box.textContent='Lade …';
    if (!aktivesKontoId) await ladeKontenUI();
    if (!aktuell()) return;
    if (key==='ansicht') return anpassen();
    const konto=aktivesKontoId;
    const laden=async()=>{
      try {
        const j=await api(['prognose','zeitachse'].includes(key)?'/api/spielstand':'/api/plus/'+key);
        const kat=key==='prognose'?await katalogLade():null;
        if (!aktuell() || konto!==aktivesKontoId) return;
        if (['live','mission','kolonien','technik'].includes(key)) leitstand[key](j,{box,panel,tab,link,post,aktuell});
        else if (key==='prognose') prognose(j,kat);
        else if (key==='zeitachse') zeitachse(j);
        else if (key==='statistik') statistik(j);
        else if (key==='honig') honig(j,aktuell);
        else if (key==='tf-discord') discord(j);
        else einstellungen(key,j);
      } catch(e) {if (aktuell()) box.textContent=e.message;}
      if (aktuell() && ['statistik','zeitachse','live'].includes(key)) timer=setTimeout(laden,key==='statistik'?30000:5000);
    };
    await laden();
  };
})();
