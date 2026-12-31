'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Bot } = require('../lib/bot');
const plan = require('../lib/angriffsplan');
const https = require('node:https');
const { EventEmitter } = require('node:events');

let g;
test.before(async () => {
  const mock = test.mock.method(https, 'get', () => {
    const req = new EventEmitter();
    queueMicrotask(() => req.emit('error', new Error('offline')));
    return req;
  });
  try { g = (await require('../lib/game-data').init()).api; }
  finally { mock.mock.restore(); }
});

function szene() {
  const start = 'sys_1_1:6';
  const p = { name: 'Alpha', sysId: 'sys_1_1', position: 6, ressourcen: { tritium: 10000 },
    schiffe: { spionagesonde: 10, grosser_frachter: 10, zerstoerer: 2 } };
  const sp = { aktiverPlanet: start, planeten: { [start]: p }, punkte: { gesamt: 35000 },
    forschung: { navigationstechnik: 3 }, klasse: 'krieger' };
  const ziele = { 4: { besitzer: 'npc' }, 5: { besitzer: 'sp_fremd' }, 9: { besitzer: 'ki:ki_1' } };
  const befehle = [], berichte = [], flotten = [];
  let zeit = Date.now(), gespeichert;
  const client = { ich: { spielerId: 'ich' }, verbunden: true, jetzt: () => zeit,
    zustand: { spieler: { ich: sp }, flotten, universum: { systeme: { sys_1_1: { planeten: ziele } } } },
    async befehl(typ, daten) {
      befehle.push({ typ, ...daten });
      return { ok: true, flugId: 'sonde1', ankunft: zeit + 10000 };
    } };
  const config = { autoFightModus: 'auto', sondenProZiel: 10, spionage: false, savefluege: false,
    bauen: false, forschung: false, autoKraftwerke: false, autoVerteidigung: false, autoSonden: false, minenOptimierung: false };
  function neu() {
    const bot = new Bot({ config, kontoId: 'test-ki', api: g, client,
      store: { loadBotState: d => gespeichert || d, saveBotState: s => { gespeichert = structuredClone(s); } },
      berichte: { hole: () => berichte, addNeu: () => [] } });
    bot.state.warteschlange.forschung = [];
    bot.gestoppt = false;
    return bot;
  }
  const bot = neu();
  return { bot, sp, p, befehle, flotten, ziele, neu,
    zeitSetzen(ms) { zeit = ms; },
    async lauf(b = bot) {
      const r = await b.einmal('auto');
      assert.equal(r.ok, true, r.fehler);
      return r.zeilen;
    },
    bericht(nach = 60000) {
      zeit += nach;
      const b = { id: 'm', typ: 'spionage', flugId: 'sonde1', zeit, zielSys: 'sys_1_1', zielPos: 9,
        zielBesitzer: 'ki:ki_1', bericht: { flotte: {}, verteidigung: {}, forschung: {},
          ressourcen: { metall: 100000, kristall: 100000, tritium: 100000 } } };
      berichte.push(b);
      return b;
    } };
}

function farmSzene() {
  const s=szene(), id='sp_fremd', key='sys_1_1:5';
  s.bot.client.spielerMeta={[id]:{inaktiv:true,stand:Date.now()}};
  s.bot.config.plus={...require('../lib/module').standard,farmAktiv:true};
  s.bot.config.inaktiveZiele=[{key,besitzer:id}];
  return {...s,id,key};
}

test('Farm-Manager: bevorzugt Freigabe vor KI, simuliert weitere erlaubte Starts, keine Freigabe durch den Bericht',async t=>{
  const s=farmSzene(), start=s.sp.aktiverPlanet, beta='sys_1_2:2';
  s.sp.planeten[beta]={...structuredClone(s.p),name:'Beta',sysId:'sys_1_2',position:2};
  s.sp.planeten[beta].schiffe.spionagesonde=0;
  s.p.schiffe={spionagesonde:10,grosser_frachter:1};
  s.bot.config.kiNetto=90000;
  const orte=[start,beta].map((planetKey,i)=>({planetKey,id:'plan'+i,umkreis:100,aktiv:true}));
  for (const k of ['liste','reifeEintraege']) t.mock.method(plan,k,()=>orte);
  t.mock.method(plan,'markiereAngegriffen',()=>{});
  s.bot._planetWechseln=async key=>{s.sp.aktiverPlanet=key;return true;};
  await s.lauf();
  assert.equal(s.bot.state.kiMission?.key,s.key);
  assert.equal(s.bot.state.kiMission?.start,start);
  Object.assign(s.bericht(),{zielPos:5,zielBesitzer:s.id});
  await s.lauf();
  assert.deepEqual(s.befehle.map(b=>b.typ),['spionage','angriff']);
  assert.ok(s.bot.state.kiStart[beta]);
});

test('Farm-Manager: Einzelspionage verbraucht Auftrag ohne Kampfmission und respektiert Scanpause',async()=>{
  const s=farmSzene();
  delete s.ziele[9];
  s.bot.config.inaktiveZiele=[];
  s.bot.config.autoFightModus='spieler';
  s.bot.farmSonde={key:s.key,besitzer:s.id,ich:'ich',bis:s.bot.client.jetzt()+900000};
  await s.lauf();
  assert.equal(s.bot.farmSonde,undefined);
  assert.equal(s.bot.state.kiMission,undefined);
  assert.ok(s.bot.state.gespaht[s.key]);
  assert.deepEqual(s.bot.config.inaktiveZiele,[]);
  Object.assign(s.bericht(),{zielPos:5,zielBesitzer:s.id});
  await s.lauf();
  assert.deepEqual(s.befehle.map(b=>b.typ),['spionage']);
});

test('Farm-Manager: manuelle Sonde weicht nicht aus und prüft Inaktivität nach dem Wechsel erneut',async()=>{
  const s=farmSzene();
  s.bot.config.inaktiveZiele=[];
  s.bot.farmSonde={start:'sys_2_1:2',key:s.key,besitzer:s.id,ich:'ich',bis:s.bot.client.jetzt()+900000};
  await s.lauf();
  assert.deepEqual(s.befehle,[]);
  s.bot.farmSonde.start=s.sp.aktiverPlanet;
  s.bot._planetWechseln=async()=>{s.bot.client.spielerMeta[s.id].inaktiv=false;return true;};
  await s.lauf();
  assert.deepEqual(s.befehle,[]);
});

test('Farm-Manager: Sperre und Nachproduktion gelten auch für den normalen Suchlauf',async()=>{
  for (const art of ['risiko','prognose','keineFreigabe','gefahr']) {
    const s=farmSzene(),zeit=s.bot.client.jetzt();
    delete s.ziele[9];
    if (art==='risiko') s.bot.state.farmRisiko={[s.key]:{id:s.id,zeit}};
    if (art==='prognose') s.bot.chronik={ereignisse:[10000,12000].map((lager,i)=>({
      typ:'scan',zeit:zeit-(2-i)*60000,key:s.key,besitzer:s.id,lager}))};
    if (art==='keineFreigabe') s.bot.config.inaktiveZiele=[];
    if (art==='gefahr') s.flotten.push({besitzer:s.id,zielPlanetKey:s.sp.aktiverPlanet,zweck:'angriff',ankunft:zeit+600000});
    await s.lauf();
    assert.deepEqual(s.befehle,[],art);
  }
});

function abfangSzene() {
  const s = szene(), bot = s.bot;
  Object.assign(bot.config, { kiAbfang: true, kiAbfangSek: 10, kiLimits: { grosser_frachter: 0 } });
  bot._zustandFrisch();
  const dist = g.dist(s.sp.aktiverPlanet, 'sys_1_1', 9);
  const dauer = g.flugzeit({ zerstoerer: 1 }, dist, 100, true).flugzeit * 1000;
  const sonde = g.sondenKosten(10, dist).flugzeit * 1000;
  const start = bot.client.jetzt() + sonde + 12000;
  const heim = start + dauer - 10000;
  const einschlag = bot.client.jetzt() + 1000;
  const f = { id: 'anflug', zweck: 'angriff', startPlanetKey: 'sys_1_1:9', zielPlanetKey: s.sp.aktiverPlanet,
    besitzer: 'ki:ki_1', schiffe: { frachtschiff: 1 }, abflug: 2 * einschlag - heim, ankunft: einschlag };
  s.flotten.push(f);
  function kampf(schiffe = f.schiffe) {
    s.flotten.pop();
    s.sp.nachrichten = [{ typ: 'kampf', zeit: einschlag, rolle: 'verteidiger', zielBesitzer: f.besitzer,
      zielPlanetKey: f.zielPlanetKey, angreiferUeberlebt: schiffe }];
    s.zeitSetzen(einschlag + 500);
  }
  return { ...s, start, heim, sonde, kampf, f, dauer };
}

test('Abfangen: eigener Einschlag zehn Sekunden nach berechneter KI-Rückkehr, kein Doppelstart', async () => {
  const s = abfangSzene();
  await s.bot.abfangTick();
  assert.equal(s.bot.state.abfang[0].heim, s.heim);
  assert.deepEqual(s.befehle, []);
  s.kampf();
  await s.bot.abfangTick();
  assert.equal(s.befehle[0]?.typ, 'spionage');
  s.bericht(s.sonde);
  await s.bot.abfangTick();
  assert.equal(s.bot.state.abfang[0].abflug, s.start, s.bot.state.abfang[0].text);
  assert.equal(s.befehle.length, 1);
  s.zeitSetzen(s.start);
  await Promise.all([s.bot.abfangTick(), s.bot.abfangTick()]);
  await s.bot.abfangTick();
  assert.deepEqual(s.befehle.map(b => b.typ), ['spionage','angriff']);
  assert.equal(s.bot.client.jetzt() + s.dauer - s.heim, 10000);
});

test('Abfangen: Rückruf, vernichtete oder überlegene KI, Testmodus und verpasster Start verhindern Angriff', async () => {
  for (const fall of ['weg','vernichtet','zu stark','test','zu spät','aus']) {
    const s = abfangSzene();
    if (fall === 'test') s.bot.config.kiNurTest = true;
    await s.bot.abfangTick();
    if (fall === 'weg') s.flotten.pop();
    else s.kampf(fall === 'vernichtet' ? {} : fall === 'zu stark' ? { zerstoerer: 100 } : undefined);
    await s.bot.abfangTick();
    s.bericht(s.sonde);
    await s.bot.abfangTick();
    if (fall === 'aus') s.bot.config.kiAbfang = false;
    s.zeitSetzen(s.start + (fall === 'zu spät' ? 4000 : 0));
    await s.bot.abfangTick();
    assert.ok(!s.befehle.some(b => b.typ === 'angriff'), fall);
  }
});

test('Abfangen vor Einschlag: volle Anflugstärke einrechnen, Rückruf bricht den geplanten Start ab', async () => {
  for (const fall of ['start','rueckruf','uebermacht']) {
    const s = abfangSzene();
    s.f.ankunft = s.start + 45000;
    s.f.abflug = 2 * s.f.ankunft - s.heim;
    if (fall === 'uebermacht') s.f.schiffe = { zerstoerer: 100 };
    await s.bot.abfangTick();
    assert.equal(s.befehle[0]?.typ, 'spionage');
    s.bericht(s.sonde);
    await s.bot.abfangTick();
    if (fall === 'rueckruf') s.flotten.pop();
    s.zeitSetzen(s.start);
    await s.bot.abfangTick();
    assert.equal(s.befehle.some(b => b.typ === 'angriff'), fall === 'start', fall);
  }
});

test('Verbandsflug ohne Abfang: nur gegen KI und nur mit bestätigter Erstflotte und frischem Bericht',async t=>{
  const s=szene(), beta='sys_1_1:7';
  s.sp.planeten[beta]={...structuredClone(s.p),position:7,name:'Beta'};
  s.bot.config.plus={...require('../lib/module').standard,verband:true};
  s.bot.config.kiLimits={grosser_frachter:0};
  const starts=[s.sp.aktiverPlanet,beta].map((planetKey,i)=>({planetKey,id:'plan'+i,aktiv:true,umkreis:20}));
  for (const k of ['liste','reifeEintraege']) t.mock.method(plan,k,()=>starts);
  t.mock.method(plan,'markiereAngegriffen',()=>{});
  t.mock.method(s.bot,'_planetWechseln',async pk=>{s.sp.aktiverPlanet=pk;return true;});
  await s.lauf();
  const bericht=s.bericht();
  await s.lauf();
  const m=s.bot.state.kiMission;
  assert.equal(m?.verband,true);
  assert.equal(m.start,beta);
  await s.bot.abfangTick();
  assert.equal(s.befehle.length,2);
  s.flotten.push({besitzer:'ich',zweck:'angriff',startPlanetKey:starts[0].planetKey,zielPlanetKey:m.key,
    schiffe:s.befehle[1].schiffe,abflug:bericht.zeit,ankunft:m.gruppe.ankunft});
  await s.bot.abfangTick();
  assert.ok(m.wecker>bericht.zeit);
  s.zeitSetzen(m.wecker);
  await s.bot.abfangTick();
  assert.deepEqual(s.befehle.map(x=>x.typ),['spionage','angriff','angriff']);
  assert.equal(s.sp.aktiverPlanet,beta);
  assert.equal(s.bot.state.kiMission,undefined);
});

test('Synchrone zweite Welle braucht bestätigte erste Flotte, anderen freigegebenen Start und erneute Simulation', async t=>{
  const s = abfangSzene();
  const zweite='sys_1_1:7';
  s.sp.planeten[zweite]={...structuredClone(s.p),position:7,name:'Beta'};
  s.bot._zustandFrisch();
  s.bot.config.strategie={...require('../lib/strategie').standard,synchron:true};
  const starts=[s.sp.aktiverPlanet,zweite].map((planetKey,i)=>({planetKey,id:'plan'+i,aktiv:true,umkreis:20}));
  const mocks=[t.mock.method(plan,'liste',()=>starts),t.mock.method(plan,'reifeEintraege',()=>starts),
    t.mock.method(plan,'markiereAngegriffen',()=>{}),t.mock.method(s.bot,'_planetWechseln',async pk=>{s.sp.aktiverPlanet=pk;return true;})];
  t.after(()=>mocks.forEach(m=>m.mock.restore()));
  await s.bot.abfangTick();
  s.kampf();
  await s.bot.abfangTick();
  s.bericht(s.sonde);
  await s.bot.abfangTick();
  s.zeitSetzen(s.start);
  await s.bot.abfangTick();
  assert.equal(s.bot.state.kiMission?.start,zweite);
  await s.bot.abfangTick();
  assert.equal(s.befehle.length,2);
  s.flotten.push({besitzer:'ich',zweck:'angriff',startPlanetKey:starts[0].planetKey,zielPlanetKey:'sys_1_1:9',
    schiffe:s.befehle[1].schiffe,abflug:s.start,ankunft:s.start+s.dauer});
  await s.bot.abfangTick();
  const abflug=s.bot.state.kiMission.wecker;
  assert.ok(abflug>s.start);
  s.zeitSetzen(abflug);
  await s.bot.abfangTick();
  assert.equal(s.sp.aktiverPlanet,zweite);
  assert.deepEqual(s.befehle.map(x=>x.typ),['spionage','angriff','angriff']);
  assert.equal(s.bot.state.kiMission,undefined);
});

test('Minen: Warteschlange bleibt bis zur Energieversorgung erhalten, kein zweiter Baubefehl',async()=>{
  const s=szene(), pk=s.sp.aktiverPlanet;
  s.p.gebaeude={metallmine:10,kraftwerk:1};
  s.p.ressourcen={metall:1e8,kristall:1e8,tritium:1e8};
  s.p.minenLeistung={metallmine:0};
  s.bot.config.angreifen=false;
  const q=s.bot.state.warteschlange.gebaeude[pk]=['metallmine'];
  await s.lauf();
  assert.equal(g.energie(pk).faktor,1);
  assert.ok(g.energieNachBau(pk,'metallmine').faktor<1);
  assert.ok(g.minenOptimal(pk).aktiv);
  assert.deepEqual(s.befehle,[]);
  s.bot.config.autoKraftwerke=true;
  await s.lauf();
  assert.deepEqual(s.befehle,[{typ:'bauen',key:'kraftwerk'}]);
  assert.deepEqual(q,['metallmine']);
  s.p.gebaeude.kraftwerk=20;
  await s.lauf();
  assert.equal(s.befehle[1].key,'metallmine');
  assert.equal(q.length,0);
  assert.equal(s.p.minenLeistung.metallmine,0);
});
test('Minen: aktuelle Energie reicht, nächste Stufe erfordert Kraftwerk, auch bei optimiertem Plan',async()=>{
  for (const optimieren of [false,true]) {
    const s=szene(), pk=s.sp.aktiverPlanet;
    s.p.gebaeude={tritiummine:0,kraftwerk:1};
    s.p.ressourcen={metall:1e8,kristall:1e8,tritium:1e8};
    Object.assign(s.bot.config,{angreifen:false,bauen:true,strategie:{optimieren},
      bauPlan:{[pk]:[{key:'tritiummine',bis:5}]}});
    s.bot._zustandFrisch();
    for (let i=0;i<5 && g.energieNachBau(pk,'tritiummine').faktor>=1;i++) s.p.gebaeude.tritiummine++;
    assert.equal(g.energie(pk).faktor,1);
    await s.lauf();
    assert.deepEqual(s.befehle,[]);
    s.bot.config.autoKraftwerke=true;
    await s.lauf();
    assert.deepEqual(s.befehle,[{typ:'bauen',key:'kraftwerk'}]);
  }
});

test('Wirtschaft bewertet zusätzliche Produktion mit Spielformeln ohne Level zu verändern',()=>{
  const s=szene(), pk=s.sp.aktiverPlanet;
  s.p.gebaeude={metallmine:3,kraftwerk:10};
  s.bot._zustandFrisch();
  const delta=g.mehrProduktion(pk,'metallmine');
  assert.ok(delta>0);
  assert.equal(s.p.gebaeude.metallmine,3);
});

test('Abfangen ignoriert Spieler, Spionage und Angriffe auf fremde Planeten', async () => {
  for (const patch of [{ besitzer: 'sp_fremd' }, { zweck: 'spionage' }, { zielPlanetKey: 'sys_1_1:5' }]) {
    const s = abfangSzene();
    Object.assign(s.f, patch);
    await s.bot.abfangTick();
    assert.deepEqual(s.bot.state.abfang, []);
  }
});

test('Automatisch schaltet exakt bei 35.000 um, beide festen Modi bleiben verfügbar', async () => {
  const s = szene();
  assert.equal(s.bot._kampfModus(), 'ki');
  s.bot.config.autoFightModus = 'npc';
  await s.lauf();
  assert.equal(s.befehle.length, 0);
  s.sp.punkte.gesamt--;
  s.bot.config.autoFightModus = 'ki';
  assert.equal(s.bot._kampfModus(), 'ki');
  s.bot.config.autoFightModus = 'auto';
  await s.lauf();
  assert.deepEqual(s.befehle.map(b => [b.typ, b.zielPos]), [['angriff', 4]]);
});

test('Spielermodus ohne Ziel bleibt still, dann nur der gewählte Planet nach eigenem frischem Bericht', async () => {
  const s = szene();
  const auswahl = require('../lib/spielerziele');
  s.bot.config.autoFightModus = 'spieler';
  s.ziele[6] = { besitzer: 'ich' };
  await s.lauf();
  assert.equal(s.befehle.length, 0);
  const z = auswahl.liste(s.bot.client);
  assert.deepEqual(z.map(e => e.key), ['sys_1_1:5']);
  assert.ok(auswahl.gueltig(s.bot.client, z));
  assert.equal(auswahl.gueltig(s.bot.client, [{ key: 'sys_1_1:9', besitzer: 'ki:ki_1' }]), false);
  s.bot.config.spielerZiele = z;
  await s.lauf();
  assert.deepEqual(s.befehle.map(b => b.typ), ['spionage']);
  Object.assign(s.bericht(), { zielPos: 5, zielBesitzer: 'sp_fremd' });
  await s.lauf();
  assert.deepEqual(s.befehle.map(b => [b.typ, b.zielPos]), [['spionage', 5], ['angriff', 5]]);
});

test('Inaktive im KI-Modus: nur markiert, ab exakt dem Mindestbestand und nur solange inaktiv',async()=>{
  for (const fall of ['knapp','grenze','aktiv','veraltet','unvollstaendig','besitzer']) {
    const s=szene(), id='sp_fremd';
    const meta={stand:Date.now(),inaktiv:true};
    s.bot.client.spielerMeta={[id]:meta};
    delete s.ziele[9];
    Object.assign(s.bot.config,{inaktivMinimum:100000,inaktiveZiele:[{key:'sys_1_1:5',besitzer:id}]});
    await s.lauf();
    assert.deepEqual(s.befehle.map(f=>f.typ),['spionage']);
    const b=s.bericht();
    Object.assign(b,{zielPos:5,zielBesitzer:id});
    b.bericht.ressourcen={metall:60000,kristall:35000,tritium:fall==='knapp'?4999:5000};
    if (fall==='aktiv') meta.inaktiv=false;
    if (fall==='veraltet') meta.stand-=310000;
    if (fall==='unvollstaendig') delete b.bericht.ressourcen.tritium;
    if (fall==='besitzer') s.ziele[5].besitzer='sp_neu';
    await s.lauf();
    assert.equal(s.befehle.some(f=>f.typ==='angriff'),fall==='grenze',fall);
  }
});

test('Freigabe entzogen, Besitzer gewechselt oder Testmodus: kein Spielerangriff', async () => {
  for (const aendern of [
    s => { s.bot.config.spielerZiele = []; },
    s => { s.ziele[5].besitzer = 'sp_neu'; },
    s => { s.bot.config.kiNurTest = true; },
    s => { s.bot.config.autoFightModus = 'ki'; }
  ]) {
    const s = szene();
    Object.assign(s.bot.config, { autoFightModus: 'spieler', spielerZiele: [{ key: 'sys_1_1:5', besitzer: 'sp_fremd' }] });
    await s.lauf();
    Object.assign(s.bericht(), { zielPos: 5, zielBesitzer: 'sp_fremd' });
    aendern(s);
    await s.lauf();
    assert.deepEqual(s.befehle.map(b => b.typ), ['spionage']);
  }
});

function lieferung() {
  const s = szene();
  s.bot.config.angreifen = false;
  s.bot.config.transport = { ...require('../lib/transport').standard, aktiv: true, ziel: 'sys_2_1:3', quellen: [s.sp.aktiverPlanet] };
  s.sp.planeten['sys_2_1:3'] = { name: 'Beta', position: 3, sysId: 'sys_2_1' };
  s.p.ressourcen = { metall: 20000, kristall: 18000, tritium: 6000 };
  return s;
}

test('Transport mit Spielformeln: Reserven, Rückflugkosten und Intervall auch nach Neustart', async () => {
  const s = lieferung();
  await s.lauf();
  const b = s.befehle[0];
  assert.equal(b.typ, 'transport');
  assert.equal(b.zielSys, 'sys_2_1');
  const kosten = g.transportKosten(b.schiffe, g.dist(s.sp.aktiverPlanet, b.zielSys, b.zielPos));
  assert.ok(kosten.tritium > 0);
  assert.ok(b.hinfracht.tritium + kosten.tritium <= 1000);
  assert.ok(b.hinfracht.kristall <= 8000 && b.hinfracht.metall <= 10000);
  assert.ok(Object.values(b.hinfracht).reduce((a,b) => a+b) <= g.ladekapazitaet(b.schiffe));
  const neu = s.neu();
  neu.config.transport = s.bot.config.transport;
  neu.config.angreifen = false;
  await s.lauf(neu);
  assert.equal(s.befehle.length, 1);
});

test('Letzter nutzbarer Platz geht an die Lieferung, Spionage hat eigene Plätze', async () => {
  const s = lieferung();
  s.bot.config.angreifen = true;
  s.sp.forschung.navigationstechnik = 8;
  for (let i = 0; i < 7; i++) s.flotten.push({ besitzer: 'ich', zweck: 'abbruch-rueckflug' });
  await s.lauf();
  assert.equal(s.befehle.length, 0);
  assert.match(s.bot.transportStand[0].text, /7\/8.*Reserve 1/);
  s.flotten.pop();
  await s.lauf();
  assert.deepEqual(s.befehle.map(b => b.typ), ['transport']);
  const t = lieferung();
  t.sp.forschung.navigationstechnik = 2;
  t.flotten.push({ besitzer: 'ich', zweck: 'spionage-rueckflug' });
  await t.lauf();
  assert.equal(t.befehle[0].typ, 'transport');
});

test('Ablehnung sperrt nicht drei Stunden, Timeout schützt vor Doppelstart', async () => {
  for (const timeout of [false, true]) {
    const s = lieferung();
    s.bot.config.transport.minuten = 180;
    let versuche = 0;
    s.bot.client.befehl = async () => {
      versuche++;
      return { ok: false, grund: timeout ? 'Server antwortet nicht (Timeout).' : 'Fluglimit erreicht' };
    };
    await s.lauf();
    await s.lauf();
    assert.equal(versuche, 1);
    s.zeitSetzen(s.bot.client.jetzt() + 121000);
    await s.lauf();
    assert.equal(versuche, timeout ? 1 : 2);
  }
});

test('Kein Transport zu Fremden, bei Angriff, Nacht, Platzmangel, laufendem Flug oder fehlendem Überschuss', async () => {
  for (const aendern of [
    s => { s.bot.config.transport.ziel = 'sys_1_1:5'; },
    s => { s.flotten.push({ besitzer: 'ki:1', zweck: 'angriff', zielPlanetKey: s.sp.aktiverPlanet, ankunft: Date.now()+60000 }); },
    s => { s.bot._ztpStatus = () => ({ aktiv: true, angriff: true, minBisEnde: 1 }); },
    s => { s.sp.forschung.navigationstechnik = 1; },
    s => { s.flotten.push({ besitzer: 'ich', zweck: 'transport', startPlanetKey: s.sp.aktiverPlanet }); },
    s => { s.p.ressourcen.tritium = 4999; },
    s => { s.bot.config.transport.minimum = 40000; },
    s => { s.bot.config.transport.aktiv = false; }
  ]) {
    const s = lieferung();
    aendern(s);
    await s.lauf();
    assert.deepEqual(s.befehle, []);
  }
});

test('Flottenanzeige trennt KI-Rückkehr von Hinflug, eigenen und abgelaufenen Flügen', () => {
  const s = szene(), lesen = require('../lib/fremdfluege');
  const f = { besitzer: 'ki:ki_1', zweck: 'angriff-rueckflug', zielSys: 'sys_1_1', zielPos: 9, ankunft: Date.now()+60000 };
  s.flotten.push(f, { ...f, besitzer: 'ich' }, { ...f, ankunft: 1 }, { ...f, zweck: 'angriff', ankunft: f.ankunft+1 });
  assert.deepEqual(lesen(s.bot.client).map(x => [x.ki, x.rueckflug, x.ziel]), [[true,true,'sys_1_1:9'],[true,false,'sys_1_1:9']]);
  s.bot.client.verbunden = false;
  assert.deepEqual(lesen(s.bot.client), []);
});

function werft() {
  const s = szene();
  Object.assign(s.bot.config, { autoSonden: true, angreifen: false, sondenZiel: 100 });
  Object.assign(s.sp.forschung, { robotik: 8, spionagetechnik: 7 });
  s.p.gebaeude = { raumschiffswerft: 10 };
  s.p.schiffe.spionagesonde = 0;
  s.p.ressourcen = { metall: 17575, kristall: 10690, tritium: 49583 };
  return s;
}

test('Nachschub baut beim Ziel 100 die bezahlbaren 25 Sonden mit Robotik 8', async () => {
  const s = werft();
  await s.lauf();
  await s.lauf();
  assert.deepEqual(s.befehle, [{ typ: 'schiffeBauen', key: 'spionagesonde', menge: 25 }]);
});

test('Nachschub berücksichtigt eigene reisende Sonden und baut genau eine fehlende', async () => {
  const s = werft();
  s.p.schiffe.spionagesonde = 89;
  s.flotten.push({ besitzer: 'ich', schiffe: { spionagesonde: 10 } }, { besitzer: 'fremd', schiffe: { spionagesonde: 1 } });
  await s.lauf();
  assert.equal(s.befehle[0].menge, 1);
});

test('Aufträge auf anderen Planeten zählen mit, blockieren aber nicht die freie Werft', async () => {
  const s = werft();
  s.sp.planeten['sys_2_1:2'] = { name: 'Epsilon', schiffAuftrag: { key: 'spionagesonde', menge: 81 } };
  await s.lauf();
  assert.equal(s.bot.sondenStatus.bestellt, 81);
  assert.deepEqual(s.befehle, [{ typ: 'schiffeBauen', key: 'spionagesonde', menge: 19 }]);
  const voll = werft();
  voll.sp.planeten['sys_2_1:2'] = { name: 'Epsilon', schiffQueue: [{ key: 'spionagesonde', menge: 100 }] };
  await voll.lauf();
  assert.equal(voll.befehle.length, 0);
});

test('Je Startplanet: Epsilons 109 bestellte Sonden zählen nicht für Alpha, eigene Rückflüge schon', async () => {
  const s = werft();
  s.bot.config.sondenJeStartplanet = true;
  s.sp.planeten['sys_2_1:2'] = { name: 'Epsilon', schiffAuftrag: { key: 'spionagesonde', menge: 109 } };
  s.flotten.push({ besitzer: 'ich', zweck: 'spionage-rueckflug', zielPlanetKey: s.sp.aktiverPlanet, schiffe: { spionagesonde: 90 } });
  await s.lauf();
  assert.equal(s.bot.sondenStatus.bereich, 'Alpha');
  assert.deepEqual(s.befehle, [{ typ: 'schiffeBauen', key: 'spionagesonde', menge: 10 }]);
});

test('keine Sonden bei fehlenden Mitteln, Forschung, Werft oder laufendem Auftrag', async () => {
  for (const aendern of [
    s => { s.p.ressourcen.kristall = 419; },
    s => { s.sp.forschung.spionagetechnik = 1; },
    s => { s.p.gebaeude.raumschiffswerft = 0; },
    s => { s.p.schiffAuftrag = { key: 'zerstoerer' }; },
    s => { s.p.schiffQueue = [{ key: 'spionagesonde' }]; },
    s => { s.p.schiffe.spionagesonde = 100; }
  ]) {
    const s = werft();
    aendern(s);
    await s.lauf();
    assert.equal(s.befehle.length, 0);
  }
});

test('Tarnmodus: KI-Scan und simulierter Angriff nur zwischen Lockflügen, keine falsche Scanpause',async()=>{
  const s=szene(), b=s.bot, pk=s.sp.aktiverPlanet;
  b.config.savefluege=true;
  b.state.honig={ich:'ich',config:{...require('../lib/honig-plan').standard,modus:'tarnen',planeten:[pk],anteil:1}};
  require('../lib/honig').verbinden(b,b.client);
  b.lockPaket=b.client.jetzt();
  s.flotten.push({besitzer:'ki:ki_1',zweck:'spionage',zielPlanetKey:pk,id:'an',abflug:b.lockPaket,ankunft:b.lockPaket+20000});
  await s.lauf();
  assert.deepEqual(b.state.gespaht,{});
  assert.equal(s.befehle.length,0);
  s.flotten.pop();
  await s.lauf();
  assert.deepEqual(s.befehle.map(x=>x.typ),['spionage']);
  s.bericht();
  b.lockPaket=b.client.jetzt();
  b.state.honig.flug={pk};
  await s.lauf();
  assert.equal(s.befehle.length,1);
  delete b.state.honig.flug;
  await s.lauf();
  assert.deepEqual(s.befehle.map(x=>x.typ),['spionage','angriff']);
});
test('KI-Operation: echter Simulator, 200 Durchläufe, Frachterpflicht und Logistikreserve',async()=>{
  for (const reserve of [0,10]) {
    const s=szene();
    Object.assign(s.bot.config,{kiOperation:true,kiLaeufe:200,kiFrachtReserve:reserve});
    await s.lauf();
    s.bericht();
    await s.lauf();
    const angriff=s.befehle.find(x=>x.typ==='angriff');
    if (reserve) assert.equal(angriff,undefined);
    else {
      assert.ok(angriff?.schiffe.grosser_frachter>0,s.bot.state.kiKalkulation?.text);
      assert.ok(g.ladekapazitaet(angriff.schiffe)>=300000*g.beuteRate()*1.1-1);
      assert.equal(s.bot.state.kiFluege.length,1);
    }
  }
});

test('KI-Operation: nur bestätigter Vorflug erlaubt TF-Gewinn und zeitlich passenden Angriff',async t=>{
  for(const fall of ['ok','fehlt','test','abgelehnt','fremd','zu klein','zu spät']) {
    const s=szene(),b=s.bot;
    Object.assign(b.config,{kiOperation:true,kiTf:true,kiTfNetto:1000,kiNurTest:fall==='test',kiLaeufe:10,
      kiNetto:1000,kiWertverlust:100,autoRecyceln:true,tf:{...require('../lib/recycling').standard,reserve:0},
      recyclerMaxMinuten:360,recyclerAnzahl:10,maxFlugzeitSekunden:21600});
    s.sp.forschung.navigationstechnik=8;
    s.p.schiffe.recycler=fall==='zu klein'?0:10;
    b.api=Object.create(g);
    b.api.flugzeit=(_,dist,tempo,hin,typ)=>({flugzeit:typ==='recyclen'?10020:10000,tritium:10});
    b.api.simulieren=({angreifer},n)=>({ok:true,durchlaeufe:n,quoten:{angreifer:1},bilanz:-5000,
      wertVerlustAngreifer:{metall:5000},angreiferUeberlebt:angreifer.schiffe,truemmerfeld:{metall:50000}});
    await s.lauf();
    const scan=s.bericht();
    const zeit=scan.zeit;
    const senden=b.client.befehl.bind(b.client);
    b.client.befehl=async(typ,d)=>{
      if (typ!=='recyclen') return senden(typ,d);
      s.befehle.push({typ,...d});
      return {ok:fall!=='abgelehnt',flotteId:'rec'};
    };
    await s.lauf();
    const rec=s.befehle.find(x=>x.typ==='recyclen');
    if (['test','zu klein'].includes(fall)) {
      assert.deepEqual(s.befehle.map(x=>x.typ),['spionage']);
      continue;
    }
    assert.ok(rec,fall+': '+b.state.kiKalkulation?.text);
    assert.equal(s.befehle.length,2);
    if (fall!=='fehlt') s.flotten.push({id:fall==='fremd'?'anderer':'rec',besitzer:'ich',zweck:'recyclen',
      zielPlanetKey:'sys_1_1:9',startPlanetKey:s.sp.aktiverPlanet,schiffe:rec.schiffe,abflug:zeit,ankunft:zeit+10020000});
    s.zeitSetzen(zeit+(fall==='zu spät'?19000:15000));
    await b.abfangTick();
    await b.abfangTick();
    assert.equal(s.befehle.filter(x=>x.typ==='angriff').length,fall==='ok'?1:0,fall);
    assert.equal(s.befehle.filter(x=>x.typ==='recyclen').length,1);
  }
});

test('Flottenplätze: Verleih-Rückflug und Spionage belegen keinen normalen Platz',()=>{
  const s=szene();
  s.sp.forschung.navigationstechnik=8;
  for(const zweck of ['verleih-rueckflug','recyclen','recyclen','transport','recyclen','transport','recyclen-rueckflug','spionage'])
    s.flotten.push({besitzer:'ich',zweck});
  assert.equal(s.bot._freieFlottenplaetze(s.sp),2);
  s.flotten.push({besitzer:'ich',zweck:'transport'});
  assert.equal(s.bot._freieFlottenplaetze(s.sp),1);
});

test('KI: geänderte Flugzeit oder Kosten nach dem Planetenwechsel verhindern den Angriff',async t=>{
  for (const feld of ['flugzeit','tritium']) {
    const s=szene();
    await s.lauf();
    s.bericht();
    let geprueft=false;
    const original=g.flugzeit;
    const wechsel=t.mock.method(s.bot,'_planetWechseln',async ()=>{
      g.flugzeit=(...args)=>{
        geprueft=true;
        const f=original(...args);
        f[feld]++;
        return f;
      };
      return true;
    });
    try { await s.lauf(); }
    finally { g.flugzeit=original; wechsel.mock.restore(); }
    assert.ok(geprueft);
    assert.deepEqual(s.befehle.map(x=>x.typ),['spionage']);
  }
});

test('KI: genau ein Scan, nach Neustart nur mit zugehörigem Bericht und echtem Simulator angreifen', async () => {
  const s = szene();
  await s.lauf();
  await s.lauf();
  assert.deepEqual(s.befehle.map(b => [b.typ, b.sonden, b.zielPos]), [['spionage', 10, 9]]);
  const b = s.neu();
  s.bericht();
  const log = await s.lauf(b);
  await s.lauf(b);
  assert.equal(s.befehle.length, 2, log.join(' '));
  assert.equal(s.befehle[1].typ, 'angriff');
  assert.equal(s.befehle[1].zielPos, 9);
  for (const [k, n] of Object.entries(s.befehle[1].schiffe)) assert.ok(n <= s.p.schiffe[k] && k !== 'spionagesonde');
});

test('keine Freigabe bei unklarer Zuordnung, Verlust, Lücken, Besitzerwechsel, Doppelziel oder fehlender Reserve', async () => {
  for (const aendern of [
    b => { b.flugId = 'manuell'; }, b => { b.zeit -= 400000; }, b => { b.zielPos = 5; },
    b => { delete b.bericht.verteidigung; }, b => { delete b.bericht.forschung; },
    b => { b.bericht.flotte = { zerstoerer: 100 }; }, b => { b.bericht.ressourcen = {}; },
    (_, s) => { s.ziele[9].besitzer = 'sp_fremd'; }, (_, s) => { s.p.schiffe = {}; },
    (_, s) => { s.sp.forschung.navigationstechnik = 1; },
    (_, s) => s.flotten.push({ besitzer: 'ich', zweck: 'angriff', zielPlanetKey: 'sys_1_1:9' })
  ]) {
    const s = szene();
    await s.lauf();
    aendern(s.bericht(), s);
    await s.lauf();
    assert.deepEqual(s.befehle.map(b => b.typ), ['spionage'], String(aendern));
  }
});

test('deaktivierter Plan und zu kurzes Zeitfenster blockieren bereits die Sonden', async t => {
  const s = szene();
  const mock = t.mock.method(plan, 'liste', () => [{ planetKey: s.sp.aktiverPlanet, aktiv: false }]);
  await s.lauf();
  mock.mock.restore();
  s.bot._ztpStatus = () => ({ aktiv: true, angriff: true, minBisEnde: 3 });
  await s.lauf();
  assert.equal(s.befehle.length, 0);
});

test('einstellbare Punkteschwelle, Plätze, Treibstoff und Schiffsausschlüsse greifen vor Sondenstart', async () => {
  const s = szene();
  s.sp.punkte.gesamt = 20000;
  Object.assign(s.bot.config, { kiAbPunkte: 20000, flotteReserve: 3 });
  assert.equal(s.bot._kampfModus(), 'ki');
  await s.lauf();
  Object.assign(s.bot.config, { flotteReserve: 1, kiReserve: 10000 });
  await s.lauf();
  Object.assign(s.bot.config, { kiReserve: 0, kiLimits: { zerstoerer: 0, grosser_frachter: 0 } });
  await s.lauf();
  assert.equal(s.befehle.length, 0);
});

test('KI-Limits beschränken den endgültigen Mix; Mindestgewinn und Testmodus verhindern Starts', async () => {
  for (const extra of [{}, { kiNetto: 10000000 }, { kiNurTest: true }]) {
    const s = szene();
    Object.assign(s.bot.config, { kiLaeufe: 10, kiSieg: 100, kiAnzahl: 1, kiLimits: { zerstoerer: 0 }, ...extra });
    await s.lauf();
    s.bericht();
    if (extra.kiNurTest) s.bot.config.kiNurTest = false;
    await s.lauf();
    if (extra.kiNetto || extra.kiNurTest) assert.equal(s.befehle.length, 1);
    else assert.deepEqual(s.befehle[1].schiffe, { grosser_frachter: 1 });
  }
});

test('parallele KI-Hinflüge blockieren neue Scans nur bis zur Umkehr', async () => {
  const s = szene();
  s.bot.config.kiParallel = 1;
  s.ziele[10] = { besitzer: 'ki:ki_2' };
  s.flotten.push({ besitzer: 'ich', zweck: 'angriff', zielSys: 'sys_1_1', zielPos: 10 });
  await s.lauf();
  assert.equal(s.befehle.length, 0);
  s.flotten[0].zweck = 'angriff-rueckflug';
  await s.lauf();
  assert.equal(s.befehle[0].typ, 'spionage');
});

test('Konfiguration unterscheidet leere Limits von Null und weist ungültige Werte ab', () => {
  const { pruefe, standard } = require('../lib/kampf-config');
  const typen = g.angriffsTypen();
  assert.equal(pruefe({ ...standard, kiLimits: { zerstoerer: 0 }, kiVerlust: 0 }, typen), undefined);
  assert.equal(pruefe({kiLaeufe:200,maxFlugzeitSekunden:21600},typen),undefined);
  for (const b of [{ kiSieg: 0 }, { kiLaeufe: 201 }, {maxFlugzeitSekunden:21601}, { kiNetto: null }, { flotteReserve: 0 },
    { kiAbPunkte: 35001 }, { kiLimits: { spionagesonde: 3 } }, { kiLimits: { zerstoerer: -1 } }]) {
    assert.ok(pruefe(b, typen));
  }
});
