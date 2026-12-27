'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Bot}=require('../lib/bot');
const recycling=require('../lib/recycling');
const a='sys_1_1:1', b='sys_2_1:1', ziel='sys_3_1:1';
function muster() {
  const planeten={
    [a]:{name:'A',sysId:'sys_1_1',position:1,schiffe:{recycler:8},ressourcen:{tritium:20000}},
    [b]:{name:'B',sysId:'sys_2_1',position:1,schiffe:{megarecycler:1,recycler:4},ressourcen:{tritium:20000}}
  };
  const sp={planeten,aktiverPlanet:b,forschung:{navigationstechnik:4}};
  const tf={[ziel]:{metall:200000,kristall:90000}};
  const befehle=[];
  const client={jetzt:Date.now,tfStand:Date.now(),verbunden:true,ich:{spielerId:'ich'},
    zustand:{spieler:{ich:sp},flotten:[],universum:{truemmerfelder:tf}},
    async befehl(typ,d){befehle.push([typ,d]);return {ok:true};}};
  const api={dist:(_,sys)=>sys==='sys_3_1'?2:1,tfSicht:x=>x,
    ladekapazitaet:s=>(s.megarecycler||0)*250000+(s.recycler||0)*25000,
    flugzeit:(s,d)=>({flugzeit:d*(s.recycler?500:300),tritium:100*((s.recycler||0)+(s.megarecycler||0))})};
  const bot=new Bot({kontoId:'demo',store:{loadBotState:x=>x,saveBotState(){}},api,client,
    config:{autoRecyceln:true,tf:{...recycling.standard},strategie:{...require('../lib/strategie').standard}}});
  bot._aktiveRaids=()=>[];
  bot.gestoppt=false;
  return {bot,sp,tf,befehle,client};
}

test('Netto/h bevorzugt schnelle Megarecycler, absoluter Ertrag eine passende Mischflotte',async()=>{
  const {bot,befehle}=muster();
  assert.deepEqual(recycling.plan(bot).ziele[0].schiffe,{megarecycler:1});
  bot.config.tf.prioritaet='netto';
  const x=recycling.plan(bot).ziele[0];
  assert.equal(x.netto,289700);
  assert.equal(befehle.length,0);
  await recycling.tick(bot,()=>{});
  assert.deepEqual(befehle,[['recyclen',{schiffe:{megarecycler:1,recycler:2},zielSys:'sys_3_1',zielPos:1}]]);
  const zweiter=muster().bot;
  zweiter.state=JSON.parse(JSON.stringify(bot.state));
  zweiter.state.tfWarteBis=0;
  assert.equal(recycling.plan(zweiter).ziele.length,0);
});

test('Gemeinsame Bergung reserviert nur bestätigte eigene Ladung, nächste Flotte von anderem Planeten',async()=>{
  const {bot,client,befehle}=muster();
  bot.config.plus={staffel:3,gemeinsam:true};
  bot.config.tf.parallel=3;
  bot._planetWechseln=async pk=>{bot._spieler().aktiverPlanet=pk;return true;};
  client.befehl=async(typ,d)=>{
    befehle.push(d);
    client.zustand.flotten.push({...d,zweck:typ,besitzer:'ich',startPlanetKey:bot._spieler().aktiverPlanet,
      abflug:Date.now(),ankunft:Date.now()+600000});
    return {ok:true};
  };
  await recycling.tick(bot,()=>{});
  assert.deepEqual(befehle.map(f=>f.schiffe),[{megarecycler:1},{recycler:2}]);
  assert.equal(recycling.plan(bot).ziele.length,0);
});

test('Startfreigaben, Schiffslimit, Reserve und Netto lassen nur bezahlbare Teilladungen zu',()=>{
  const {bot,sp}=muster();
  Object.assign(bot.config.tf,{alle:false,starts:[a]});
  sp.planeten[a].ressourcen.tritium=5240;
  const x=recycling.plan(bot).ziele[0];
  assert.equal(x.start,a);
  assert.deepEqual(x.schiffe,{recycler:2});
  assert.equal(x.netto,49800);
  bot.config.tf.netto=49801;
  assert.equal(recycling.plan(bot).ziele.length,0);
  bot.config.tf.starts=[ziel];
  assert.equal(recycling.gueltig(bot.config,sp.planeten),false);
  bot.config.tf.starts=[];
  assert.equal(recycling.gueltig(bot.config,sp.planeten),false);
});

test('Vorschau bleibt befehlsfrei bei Sperren, manuellen Flügen, Raids und veralteten Daten',async()=>{
  for (const sperren of [
    ({bot})=>{bot.config.autoRecyceln=false;},
    ({bot})=>{bot.config.strategie.profil='urlaub';},
    ({bot})=>{bot.config.tf.radius=1;},
    ({bot})=>{bot.config.tf.minimum=300000;},
    ({bot})=>{bot.config.recyclerMaxMinuten=9;},
    ({client})=>{client.tfStand-=301000;},
    ({sp})=>{sp.forschung.navigationstechnik=1;},
    ({bot})=>{bot._ztpStatus=()=>({aktiv:true,angriff:true,minBisEnde:20});},
    ({bot})=>{bot._ztpStatus=()=>({aktiv:true,angriff:true,minBisEnde:120,sStart:410,sEnde:500,minuten:400});},
    ({bot})=>{bot._aktiveRaids=()=>[{zielSys:'sys_3_1',zielPos:1}];},
    ({client})=>client.zustand.flotten.push({besitzer:'ich',zweck:'recyclen-rueckflug'}),
    ({client,bot})=>{bot.config.tf.parallel=3;client.zustand.flotten.push({besitzer:'ich',zweck:'recyclen',zielSys:'sys_3_1',zielPos:1});},
    ({bot})=>{bot.config.strategie.recycling=true;bot.state.bergung=[{key:ziel,ankunft:Date.now()+10000}];}
  ]) {
    const m=muster();
    sperren(m);
    await recycling.tick(m.bot,()=>{});
    assert.deepEqual(m.befehle,[],String(sperren));
  }
});

test('Nach dem Planetenwechsel verhindern neue Angriffe, leere TF und Konfigurationswechsel den Start',async()=>{
  for (const wechsel of [
    ({client})=>client.zustand.flotten.push({zweck:'angriff',besitzer:'ki',zielPlanetKey:b,ankunft:Date.now()+60000}),
    ({tf})=>delete tf[ziel],
    ({bot})=>{bot.config={...bot.config,autoRecyceln:false};},
    ({sp})=>{sp.planeten[b].schiffe={};}
  ]) {
    const m=muster();
    m.bot._planetWechseln=async()=>{wechsel(m);return true;};
    await recycling.tick(m.bot,()=>{});
    assert.deepEqual(m.befehle,[]);
  }
});

test('Entfernungsgrenze spart Flugberechnungen, bleibt je Typ getrennt und gilt nur für einen Lauf',()=>{
  const {bot,tf}=muster();
  for(let i=4;i<104;i++) tf[`sys_${i}_1:1`]={metall:60000,kristall:40000};
  bot.api.dist=(_,sys)=>sys==='sys_3_1'?12:13;
  const flug=bot.api.flugzeit;
  let aufrufe=0;
  bot.api.flugzeit=(...args)=>{aufrufe++;return flug(...args);};
  assert.equal(recycling.plan(bot).ziele.length,101);
  assert.ok(aufrufe<110);
  bot.config.recyclerMaxMinuten=150;
  bot.config.tf.typ='recycler';
  assert.equal(recycling.plan(bot).ziele.length,101);
});

test('Echte Spielformeln berücksichtigen Ökologie, Laderaum und Hin- und Rückflug',async t=>{
  const mock=t.mock.method(require('node:https'),'get',()=>{
    const r=new (require('node:events').EventEmitter)();
    queueMicrotask(()=>r.emit('error',Error('offline')));
    return r;
  });
  const {bot,sp,tf}=muster();
  bot.api=(await require('../lib/game-data').init()).api;
  mock.mock.restore();
  sp.forschung.oekologie=5;
  sp.klasse='krieger';
  delete tf[ziel];
  tf['sys_2_1:2']={metall:20000,kristall:4000};
  bot._zustandFrisch();
  bot.config.tf.typ='recycler';
  const plan=recycling.plan(bot);
  const x=plan.ziele[0];
  assert.ok(x,JSON.stringify(plan.gruende));
  assert.equal(x.ladung,26400);
  assert.equal(x.schiffe.recycler,2);
  assert.ok(x.tritium>0 && x.netto===26400-x.tritium);
});
