'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {GameClient}=require('../lib/game-client');
const plan=require('../lib/honig-plan');
const buch=require('../lib/honig-buch');
const honig=require('../lib/honig');
const pk='sys_1_1:2',ziel='sys_2_1:1',ki='ki:1';
function daten(t,modus='lernen') {
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'honig-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const zeit=Date.now(), sends=[];
  const p={name:'Test',schiffe:{jaeger:100,solarsatellit:5},ressourcen:{metall:1e6,kristall:2e6,tritium:1e6}};
  const q={name:'Ziel',schiffe:{},ressourcen:{metall:1e6,kristall:2e6,tritium:1e6}};
  const sp={aktiverPlanet:pk,planeten:{[pk]:p,[ziel]:q},forschung:{},nachrichten:[]};
  const client=Object.assign(new GameClient(),{verbunden:true,ich:{spielerId:'sp_a'},zustand:{flotten:[],spieler:{sp_a:sp}}});
  const fl=client.zustand.flotten;
  const feind=(id,an,zweck='spionage',besitzer=ki)=>({id,zweck,besitzer,abflug:zeit-1000,ankunft:zeit+an,
    zielPlanetKey:pk,startPlanetKey:'sys_3_1:1',schiffe:{jaeger:1}});
  const b={client,store:{pfade:{dir},saveBotState(){}},state:{gespaht:{}},config:{strategie:require('../lib/strategie').standard,
    savefluege:true,kiBerichtMin:10,maxFlugzeitSekunden:9000,tf:require('../lib/recycling').standard,
    autoRecyceln:false,recyclerAnzahl:100,recyclerMaxMinuten:140,kiReserve:0},
    _spieler:()=>sp,_ztpStatus:()=>({aktiv:false}),_aktiveRaids:()=>[],_saveAktiv:()=>true,
    _eigeneFlotten:()=>fl.filter(f=>f.besitzer==='sp_a'),_freieFlottenplaetze:()=>5,
    _planetWechseln:async key=>!!(sp.aktiverPlanet=key),api:{schiffDaten:()=>({jaeger:{geschwindigkeit:10,kosten:{metall:100}}}),
      angriffsTypen:()=>['jaeger'],ladekapazitaet:()=>0,dist:()=>5,transportKosten:()=>({flugzeit:120,tritium:500}),
      simulieren:()=>({ok:true,durchlaeufe:100,quoten:{verteidiger:1},wertVerlustVerteidiger:{metall:0},
        angreiferUeberlebt:{},truemmerfeld:{metall:50000}})},
    berichte:{hole:()=>[{zeit,zielBesitzer:ki,zielSys:'sys_3_1',zielPos:1,bericht:{forschung:{}}}]}};
  const tick=async ms=>{
    client.jetzt=()=>zeit+ms;b.lockPaket=zeit+ms;
    buch.beobachten(b);await honig.tick(b);
  };
  client.jetzt=()=>zeit;
  client.befehl=async(typ,d)=>{sends.push({typ,d});return {ok:true,flugzeit:120};};
  honig.verbinden(b,client);
  const config={...plan.standard,modus,planeten:[pk]};
  assert.equal(buch.einstellen(b,{config,version:0}),undefined);
  function unterwegs(id='neu') {
    const s=b.state.honig.flug;
    fl.push({id,zweck:'transport',besitzer:'sp_a',schiffe:s.schiffe,abflug:s.start,ankunft:s.start+s.dauer,
      geschwindigkeitsProzent:s.tempo,startPlanetKey:pk,zielPlanetKey:ziel});
    p.schiffe.jaeger=0;
  }
  return {b,sp,p,q,fl,feind,zeit,tick,sends,config,unterwegs};
}
test('Lockplatz zusätzlich zur Notfallreserve: 7/8 blockiert, 6/8 erlaubt nur den Lockflug',async t=>{
  const {b,fl,feind,tick,sends}=daten(t,'tarnen');
  const {reserve}=require('../lib/strategie');
  b.config.flotteReserve=1;
  b._freieFlottenplaetze=()=>8-b._eigeneFlotten().length;
  for(let i=0;i<7;i++) fl.push({id:'flug'+i,besitzer:'sp_a',zweck:'transport'});
  fl.push(feind(1,10000));
  await tick(0);
  await tick(500);
  assert.equal(sends.length,0);
  assert.equal(b.state.honig.buch.filter(e=>e.text.includes('Lockflug blockiert')).length,1);
  fl.shift();
  for(const art of ['Kampf','Transport','Recycling']) assert.equal(reserve(b,art),2);
  await tick(1000);
  assert.equal(sends.length,1);
  assert.equal(sends[0].d.modus,'transport');
  assert.equal(reserve(b,'Transport'),1);
});
test('Lernen: mehrere Kontrollscans je Angriff deduplizieren, Konto und Mensch ausschließen',async t=>{
  const {b,fl,feind,tick,sends,zeit}=daten(t);
  for (let i=0;i<3;i++) {
    const base=i*40000;
    fl.push({...feind('a'+i,base+30000,'angriff'),abflug:zeit+base},feind('s'+i,base+8000),
      feind('p'+i,base+18000),feind('m'+i,base+8000,'spionage','sp_m'));
    await tick(base);await tick(base+7000);fl.splice(1,1);await tick(base+8000);
    await tick(base+17000);fl.splice(1);await tick(base+18000);
    await tick(base+29000);fl.length=0;await tick(base+30000);
  }
  const j=buch.status(b);
  assert.equal(j.profile[0].n,3);
  assert.equal(j.profile[0].takt,10000);
  assert.equal(j.profile[0].spaet,12000);
  assert.equal(j.fluege.length,9);
  assert.equal(sends.length,0);
  b.client.ich.spielerId='sp_b';
  assert.equal(buch.konto(b),null);
});
test('Adaptiv: spätere Landung bei kurzen Scanabständen, Abbruch bei zu enger Lücke',()=>{
  const angriff={ankunft:100000}, c=plan.standard;
  const profil={n:5,spaet:11000,takt:10000};
  const p=plan.fenster(c,20000,10000,[{ankunft:88000}],angriff,profil);
  assert.equal(p.landung,93000);
  assert.equal(2*p.rueckruf-10000,p.landung);
  assert.ok(plan.fenster(c,20000,10000,[{ankunft:98000}],angriff,profil).fehler);
  assert.ok(plan.fenster(c,20000,10000,[{ankunft:88000}],angriff,profil,5000).fehler);
});
test('Überwachungsmeldung ergänzt verpasste Sonden und bestätigt bereits gezählte Anflüge nur einmal',async t=>{
  const {sp,fl,feind,tick,b,zeit}=daten(t);
  const m={typ:'privat',id:'s',kiSpionage:true,vonName:'Planetare Überwachung',spionVon:ki,zeit:zeit-9000,
    titel:'🔍 Wir wurden ausspioniert',text:'Test hat uns auf Demo (1,1 · Pos 2) ausspioniert.'};
  sp.nachrichten.push(m,{...m,id:'falsch',kiSpionage:false});
  fl.push(feind(1,5000));await tick(0);
  fl.pop();sp.nachrichten.push({...m,id:'neu',zeit:zeit+5100});
  await tick(5100);await tick(6000);
  assert.equal(buch.status(b).profile[0].sonden,2);
  assert.equal(b.state.honig.fluege.at(-1).scan,zeit+5100);
});
test('Lockflug: modusabhängige Jet-Stream-Formeln berechnen einen leeren Transport',async t=>{
  const {EventEmitter}=require('node:events');
  t.mock.method(require('node:https'),'get',()=>{
    const req=new EventEmitter();
    queueMicrotask(()=>req.emit('error',Error('offline')));
    return req;
  });
  const {ctx,api}=await require('../lib/game-data').init();
  const faktoren={transport:0.3,stationieren:0.5};
  ctx.jetStreamFlugzeit=(zeit,modus)=>zeit*faktoren[modus];
  ctx.jetStreamTritium=(kosten,modus)=>Math.ceil(kosten*faktoren[modus]);
  ctx.jetStreamAktiv=(_,modus)=>Object.hasOwn(faktoren,modus);
  ctx.berechneFlugzeitMitProzent=(_,speed,tempo,opt)=>opt.istRecyclen?330:400;
  ctx.flottenTritiumVerbrauch=()=>1000;
  const flotte={grosser_frachter:10};
  const angriff=api.flugzeit(flotte,5,100,true);
  const hilfe=api.flugzeit(flotte,5,100,false,'stationieren');
  const bergung=api.flugzeit({recycler:1},5,100,true,'recyclen');
  assert.deepEqual([angriff.flugzeit,angriff.tritium],[400,2000]);
  assert.deepEqual([hilfe.flugzeit,hilfe.tritium],[200,500]);
  assert.deepEqual([bergung.flugzeit,bergung.tritium],[330,2000]);
  const {b,fl,tick,sends,feind}=daten(t,'tarnen');
  b.api.transportKosten=api.transportKosten.bind({flugzeit:()=>({flugzeit:400,tritium:2000})});
  fl.push(feind(1,10000));
  await tick(0);
  assert.equal(sends[0].d.modus,'transport');
  assert.equal(b.state.honig.flug.dauer,120000);
  assert.equal(b.state.honig.buch.at(-1).kosten,600);
});
test('Leertransport, zusammenhängende Sonden, eindeutiger Rückruf genau einmal nach Neustart',async t=>{
  const {b,fl,tick,sends,feind,unterwegs}=daten(t,'tarnen');
  fl.push(feind(1,10000));await tick(0);
  assert.equal(sends[0].typ,'transport');
  assert.deepEqual(sends[0].d.schiffe,{jaeger:100});
  assert.equal(sends[0].d.hinfracht,undefined);
  assert.equal(sends[0].d.hinMax,false);
  unterwegs();fl.push(feind(2,18000));await tick(5000);
  b.state=structuredClone(b.state);
  fl.shift();await tick(13000);
  fl.pop();await tick(18000);
  assert.equal(sends.length,1);
  await tick(21000);await tick(22000);
  assert.equal(sends.length,2);
  assert.deepEqual(sends[1].d,{flotteId:'neu'});
});
test('Falle: nach Kontrollspionage landen, sichere Verteidigung nur mit frischem Bericht',async t=>{
  const {b,p,fl,tick,sends,feind,unterwegs,zeit}=daten(t,'falle');
  fl.push(feind('angriff',100000,'angriff'),feind('sonde',10000),feind('spaet',89000));
  await tick(0);unterwegs();await tick(1000);
  const s=b.state.honig.flug;
  assert.equal(s.landung,zeit+92000);
  fl.splice(1,1);await tick(45000);assert.equal(sends.length,1);
  await tick(46000);assert.equal(sends.length,2);
  fl.splice(1);p.schiffe.jaeger=100;await tick(92000);
  assert.ok(honig.halten(b,pk,'angriff'));
  b.berichte.hole=()=>[];await tick(95000);
  assert.equal(honig.halten(b,pk,'angriff'),false);
});
test('Unklare Flüge, fremde Angriffe und fehlende Reserven erlauben keine Befehle',async t=>{
  const {b,fl,tick,sends,feind,unterwegs}=daten(t,'falle');
  fl.push(feind(1,10000),feind(2,50000,'angriff','sp_m'));await tick(0);
  fl.pop();b._freieFlottenplaetze=()=>1;await tick(1000);
  assert.equal(sends.length,0);
  b._freieFlottenplaetze=()=>4;await tick(2000);unterwegs('a');unterwegs('b');
  await tick(5000);fl.pop();fl.shift();await tick(15000);
  assert.equal(sends.length,1);
  assert.ok(b.state.honig.flug.gesperrt);
});
test('Köderschutz sperrt automatische Ausgaben, niemals die manuelle Schnittstelle',async t=>{
  const {b,sends,config}=daten(t,'falle');
  config.schuetzen=true;config.metall=999999;
  b.api.gebaeudeKosten=()=>({metall:100});
  assert.equal((await b.client.befehl('bauen',{key:'test'})).ok,false);
  assert.equal((await b.client.befehl('angriff',{})).ok,false);
  await b.spielClient.befehl('bauen',{key:'test'});
  assert.equal(sends.length,1);
});
test('TF-Vorabflug vom Nachbarn nach geprüfter Simulation, kein Doppelstart',async t=>{
  const {b,fl,feind,tick,q,config,sends}=daten(t,'falle');
  config.bergung=true;
  q.schiffe.recycler=100;
  b.api.ladekapazitaet=()=>10000;
  b.api.flugzeit=()=>({flugzeit:103,tritium:5});
  fl.push(feind(1,100000,'angriff'));
  await tick(0);await tick(1000);
  assert.equal(sends.length,1);
  assert.equal(sends[0].typ,'recyclen');
  assert.deepEqual(sends[0].d.schiffe,{recycler:6});
});
test('Köderlieferung füllt nur die Ziellücke aus der erlaubten Quelle',async t=>{
  const {b,sp,tick,q,config,sends}=daten(t,'falle');
  Object.assign(config,{liefern:true,metall:1010000});
  sp.forschung.navigationstechnik=10;
  b.config.transport={...require('../lib/transport').standard,aktiv:true,quellen:[ziel],ziel:pk};
  q.schiffe.grosser_frachter=5;
  b.api.ladekapazitaet=()=>25000;
  await tick(0);await tick(16000);
  assert.equal(sends.length,1);
  assert.deepEqual(sends[0].d.hinfracht,{metall:10000,kristall:0,tritium:0});
});
test('Kontrollsonde unmittelbar vor Einschlag löst keinen riskanten Rückruf aus',async t=>{
  const {b,fl,tick,sends,feind,unterwegs,zeit}=daten(t,'falle');
  fl.push(feind(1,10000),feind(2,100000,'angriff'));
  await tick(0);unterwegs();await tick(1000);
  fl.shift();fl.push(feind(3,99000));await tick(40000);
  assert.ok(b.state.honig.flug.landung>zeit+100000);
  await tick(47000);
  assert.equal(sends.length,1);
});
test('Nacht, Testmodus, Kontowechsel oder verlorene Verbindung verhindern reale Starts',async t=>{
  const {b,fl,tick,sends,feind}=daten(t,'falle');
  fl.push(feind(1,10000));
  b._ztpStatus=()=>({aktiv:true,saveflug:true});await tick(0);
  b._ztpStatus=()=>({aktiv:false});b.config.kiNurTest=true;await tick(1000);
  b.config.kiNurTest=false;b.client.verbunden=false;await tick(2000);
  b.client.verbunden=true;b.client.ich.spielerId='sp_b';await tick(3000);
  assert.equal(sends.length,0);
});
test('Keine Rückrufe manueller oder beladener Transporte, keine Geheimnisse in Status oder Bot-State',async t=>{
  const {b,fl,tick,sends,feind,unterwegs,config}=daten(t,'tarnen');
  const url='https://discord.com/api/webhooks/123456789012345678/'+'x'.repeat(60);
  assert.equal(buch.einstellen(b,{config,url,version:1}),undefined);
  assert.ok(!JSON.stringify([buch.status(b),b.state]).includes(url));
  fl.push(feind(1,10000),{id:'alt',besitzer:'sp_a',zweck:'transport'});
  await tick(0);unterwegs('alt');unterwegs('beladen');
  fl.at(-1).fracht={metall:10};
  await tick(5000);fl.shift();await tick(13000);
  assert.equal(sends.length,1);
});
