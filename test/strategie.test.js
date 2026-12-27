'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const strategie = require('../lib/strategie');
const wirtschaft = require('../lib/wirtschaft');
const chronik = require('../lib/chronik');
const transport = require('../lib/transport');
const taktik = require('../lib/taktik');
const start='sys_2_1:1', ziel='sys_1_1:1';
function szene() {
  const c = structuredClone(strategie.standard);
  const p = { name:'Beta', ressourcen:{metall:20000,kristall:20000,tritium:10000},gebaeude:{raumschiffswerft:1},schiffe:{grosser_frachter:4,recycler:1} };
  const sp = { aktiverPlanet:start, forschung:{navigationstechnik:5},planeten:{[start]:p,[ziel]:{name:'Alpha',
    ressourcen:{metall:100,kristall:300,tritium:500},gebaeude:{}}} };
  const api = { schiffDaten:()=>({grosser_frachter:{kosten:{metall:7000,kristall:3000}}}),
    energieNachBau:()=>({erzeugung:120,verbrauch:100,faktor:1}),
    gebaeudeDaten:()=>({metallmine:{},kristallmine:{}}),gebaeudeKosten:()=>({metall:500,kristall:600,tritium:50}),
    mehrProduktion:(pk,k)=>k==='metallmine'?50:100, schiffMaxBaubar:()=>4,schiffKosten:()=>({metall:1000}),
    dist:()=>1, ladekapazitaet:()=>25000,transportKosten:()=>({tritium:30,flugzeit:120}),flugzeit:()=>({tritium:5,flugzeit:120}) };
  const flotten=[], befehle=[], jetzt=1800000000000;
  const bot = { config:{strategie:c,bauen:true,kiReserve:0,maxFlugzeitSekunden:9000,recyclerMaxMinuten:90,
    transport:{...transport.standard,aktiv:true,quellen:[start],ziel}}, api, kontoId:'test-strategie',
    client:{ jetzt:()=>jetzt, verbunden:true,ich:{spielerId:'ich'},zustand:{spieler:{ich:sp},flotten},
      befehl:async (typ,b)=>{befehle.push({typ,...b});return {ok:true};} },
    _spieler:()=>sp,_eigeneFlotten:()=>flotten,_ztpStatus:()=>({aktiv:false}),_freieFlottenplaetze:()=>4,
    _planetWechseln:async pk=>sp.aktiverPlanet===pk,store:{saveBotState(){}},
    state:{ warteschlange:{forschung:[],gebaeude:{},schiffe:{}} } };
  return { c,bot,sp,p,api,flotten,befehle,jetzt };
}
test('Über Mitternacht und am Wochenende wird nur das passende Profil aktiv',()=>{
  const {c,sp,api}=szene();
  c.woche=[{tag:'so',von:'21:00',bis:'05:00',profil:'urlaub'}];
  assert.equal(strategie.pruefe(c,sp,api),undefined);
  assert.equal(strategie.profil(c,new Date(2026,11,28,4,59)),'urlaub');
  assert.equal(strategie.profil(c,new Date(2026,11,28,5,0)),'standard');
  c.wuensche.push({planet:'sys_2_2:9',key:'grosser_frachter',bis:5});
  assert.ok(strategie.pruefe(c,sp,api));
});
test('Bedarfslogistik zieht Bestände und Hinlieferungen ab und versendet nur den Rest',()=>{
  const {bot,c,flotten}=szene();
  c.bedarf='auto';
  bot.state.warteschlange.gebaeude[ziel]=['metallmine'];
  flotten.push({zweck:'transport',zielPlanetKey:ziel,startPlanetKey:'sonst',fracht:{metall:200,kristall:700}});
  const plan=()=>transport.plan(bot,bot.config.transport,start);
  assert.deepEqual(plan().hinfracht,{metall:200,kristall:0,tritium:0});
  flotten[0].fracht.metall=400;
  assert.equal(plan(),undefined);
  bot.state.warteschlange.forschung.push('schild');
  c.bedarf='forschung';
  bot.api.forschungKosten=(key,pk)=>{assert.equal(pk,ziel);return {metall:800};};
  assert.equal(plan().hinfracht.metall,300);
});
test('Kolonievorlage greift nur bei neuen Planeten, Optimierung respektiert individuelle Ziele',()=>{
  const {bot,c}=szene();
  c.entwicklung=c.optimieren=true;
  c.kolonien=['metallmine','kristallmine'].map(key=>({planet:'neu',key,bis:4}));
  bot.config.kolonieBasis=[start];
  assert.equal(wirtschaft.ausbau(bot,start).key,undefined);
  assert.equal(wirtschaft.ausbau(bot,ziel).key,'kristallmine');
  bot.config.bauPlan={[ziel]:[{key:'metallmine',bis:3}]};
  assert.equal(wirtschaft.ausbau(bot,ziel).key,'metallmine');
});
test('Wunschflotte rechnet Rückkehrer ein und blockiert belegte Werft',async()=>{
  const {bot,c,p,flotten,befehle}=szene();
  c.flotte=true; c.wuensche=[{planet:start,key:'grosser_frachter',bis:9}];
  flotten.push({zweck:'angriff-rueckflug',zielPlanetKey:start,schiffe:{grosser_frachter:3}});
  p.schiffAuftrag={key:'recycler'};
  await wirtschaft.flotte(bot,()=>{});
  assert.equal(befehle.length,0);
  delete p.schiffAuftrag;
  await wirtschaft.flotte(bot,()=>{});
  assert.deepEqual(befehle,[{typ:'schiffeBauen',key:'grosser_frachter',menge:2}]);
});
test('Reservierungen zählen laufende Aufträge nur einmal und behalten Notfallplatz',()=>{
  const {bot,c,flotten}=szene();
  c.reserveKampf=2;c.reserveTransport=1;
  flotten.push({zweck:'angriff-rueckflug'});
  assert.equal(strategie.reserve(bot,'Recycling'),3);
  assert.equal(strategie.reserve(bot,'Kampf'),2);
  flotten.push({zweck:'transport'});
  assert.equal(strategie.reserve(bot,'Kampf'),1);
});
test('Farmer wartet auf geschätzte Nachproduktion und übernimmt keinen Ertrag bei Besitzerwechsel',()=>{
  const {bot,c,jetzt}=szene();
  c.farmer=true;
  bot.config.kiScanMin=1;
  const e={key:ziel,besitzer:'ki:a'};
  bot.chronik={ereignisse:[
    {...e,zeit:jetzt-300000,typ:'scan',lager:1000},
    {...e,zeit:jetzt-180000,typ:'scan',lager:2000},
    {...e,zeit:jetzt-90000,typ:'raid',beute:1000,netto:700}
  ]};
  assert.equal(chronik.rangfolge(bot)(ziel,'ki:a'),-Infinity);
  bot.client.jetzt=()=>jetzt+40000;
  assert.equal(chronik.rangfolge(bot)(ziel,'ki:a'),700);
  assert.equal(chronik.rangfolge(bot)(ziel,'ki:b'),0);
});
test('Wächter lässt pausierte Konten und laufende Jobs in Ruhe, erneuert einen ausgefallenen Timer einmal',()=>{
  const {bot,c}=szene();
  c.watchdog=true;
  bot.config.intervallSekunden=60;
  bot.state.letzterLauf=Date.now()-400000;
  let starts=0;
  bot.starte=()=>starts++;
  const k={config:bot.config,bot,client:bot.client};
  bot.pausiert=true;
  chronik.wartung(k);
  bot.pausiert=false;bot.laeuft=true;
  chronik.wartung(k);
  assert.equal(starts,0);
  bot.laeuft=false;
  chronik.wartung(k);chronik.wartung(k);
  assert.equal(starts,1);
});
test('Telegram sendet nur nach Aktivierung an den konfigurierten Chat, keine echten Netzaufrufe',t=>{
  const {c}=szene(), https=require('node:https'), {EventEmitter}=require('node:events');
  const gesendet=[];
  const mock=t.mock.method(https,'request',opts=>{
    assert.equal(opts.hostname,'api.telegram.org');
    const r=new EventEmitter();
    r.end=d=>gesendet.push(JSON.parse(d));
    return r;
  });
  process.env.NEBULA_TELEGRAM_TESTKONTO='123:demo';
  t.after(()=>{delete process.env.NEBULA_TELEGRAM_TESTKONTO;mock.mock.restore();});
  const k={id:'testkonto',info:{name:'Demo'},config:{strategie:c}};
  c.chat='456';
  chronik.sende(k,'aus');
  c.telegram=true;
  chronik.sende(k,'aktiv');
  assert.deepEqual(gesendet,[{chat_id:'456',text:'Demo · aktiv'}]);
});
test('Recycler nur zum bestätigten Bot-Flug, genau einmal und mit Nachlauf',async()=>{
  const {bot,c,jetzt,flotten,befehle}=szene();
  c.recycling=true;
  const schiffe={grosser_frachter:1};
  taktik.vormerken(bot,start,ziel,jetzt-10000,110,schiffe);
  await taktik.bergung(bot);
  assert.equal(befehle.length,0);
  flotten.push({besitzer:'ich',zweck:'angriff',startPlanetKey:start,zielPlanetKey:ziel,schiffe,abflug:jetzt-10000,ankunft:jetzt+100000});
  await taktik.bergung(bot);
  await taktik.bergung(bot);
  assert.deepEqual(befehle,[{typ:'recyclen',schiffe:{recycler:1},zielSys:'sys_1_1',zielPos:1}]);
});
test('Bilanz dedupliziert Berichte, trennt Verlust und Treibstoff, Sicherung enthält keine Zugangsdaten',t=>{
  const {bot,c,sp,jetzt,api}=szene();
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nebula-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const k={id:'test',config:{strategie:c,zugang:{passwort:'nicht-sichern'}},client:bot.client,bot,
    sStore:{pfade:{dir}},flugbuch:{hole:()=>[]}};
  sp.nachrichten=[{id:'b',zeit:jetzt,typ:'kampf',eigenerAngriff:true,zielPlanetKey:ziel,beute:{metall:12000},verlusteAngreifer:{grosser_frachter:1}}];
  const m={flotten:[{id:'f',abflug:jetzt-30000,ankunft:jetzt,besitzer:'ich',zweck:'angriff',zielPlanetKey:ziel,tritiumGesamt:100}]};
  for(let i=0;i<2;i++){k.erfasst=0;chronik.erfasse(k,api,m,sp);}
  const b=chronik.auswertung(k.chronik,jetzt).zeiten[0];
  assert.equal(b.netto,1900);assert.equal(b.anzahl,1);
  c.backup=true;
  chronik.wartung(k);
  assert.ok(!fs.readFileSync(path.join(dir,'sicherungen',k.sicherung+'.json'),'utf8').includes('nicht-sichern'));
});
