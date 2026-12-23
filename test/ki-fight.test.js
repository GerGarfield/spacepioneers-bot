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
    async lauf(b = bot) {
      const r = await b.einmal('auto');
      assert.equal(r.ok, true, r.fehler);
      return r.zeilen;
    },
    bericht() {
      zeit += 60000;
      const b = { id: 'm', typ: 'spionage', flugId: 'sonde1', zeit, zielSys: 'sys_1_1', zielPos: 9,
        zielBesitzer: 'ki:ki_1', bericht: { flotte: {}, verteidigung: {}, forschung: {},
          ressourcen: { metall: 100000, kristall: 100000, tritium: 100000 } } };
      berichte.push(b);
      return b;
    } };
}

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
  for (const b of [{ kiSieg: 0 }, { kiLaeufe: 101 }, { kiNetto: null }, { flotteReserve: 0 },
    { kiAbPunkte: 35001 }, { kiLimits: { spionagesonde: 3 } }, { kiLimits: { zerstoerer: -1 } }]) {
    assert.ok(pruefe(b, typen));
  }
});
