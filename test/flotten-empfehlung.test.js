'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const empfehlung = require('../lib/flotten-empfehlung');

let g;
test.before(async () => {
  // Den mitgelieferten Simulator offline laden, ohne den Cache zu aktualisieren.
  const mock = test.mock.method(https, 'get', () => {
    const req = new EventEmitter();
    queueMicrotask(() => req.emit('error', new Error('offline')));
    return req;
  });
  try { g = (await require('../lib/game-data').init()).api; }
  finally { mock.mock.restore(); }
});

test('kein erfundener Bestand bei Saveflug, keine Sonden, Satelliten oder Kolonieschiffe', async () => {
  const planet = { schiffe: { zerstoerer: 0, spionagesonde: 2, solarsatellit: 8, kolonieschiff: 1 } };
  const r = await empfehlung(g, { planet, verteidiger: {} });
  assert.equal(r.ok, false);
  assert.match(r.grund, /Keine Angriffsschiffe/);
});

test('alle zulässigen Typen werden geprüft und jeder Kandidat bleibt im Bestand', async () => {
  const schiffe = Object.fromEntries(g.angriffsTypen().map(k => [k, 2]));
  const geprueft = new Set();
  const api = Object.create(g);
  api.simulieren = (eingabe, n) => {
    for (const [k, menge] of Object.entries(eingabe.angreifer.schiffe)) {
      assert.ok(menge > 0 && menge <= schiffe[k]);
      geprueft.add(k);
    }
    return g.simulieren(eingabe, n);
  };
  const r = await empfehlung(api, { planet: { schiffe }, verteidiger: { ressourcen: { metall: 50000 } }, durchlaeufe: 10 });
  assert.deepEqual(geprueft, new Set(Object.keys(schiffe)));
  assert.equal(r.ergebnis.durchlaeufe, 10);
  assert.deepEqual({ ...r.ergebnis.start.angreifer }, r.schiffe);
});

test('Mischung mit Kampfschiffen und Frachtraum schlägt reine Flotten; Tritium wird abgezogen', async () => {
  const planet = { schiffe: { zerstoerer: 3, grosser_frachter: 4 }, ressourcen: { tritium: 10000 } };
  const verteidiger = { verteidigung: { flak: 2 }, ressourcen: { metall: 140000 } };
  const r = await empfehlung(g, { planet, verteidiger, dist: 5, krieger: true, durchlaeufe: 50 });
  assert.ok(r.schiffe.zerstoerer > 0 && r.schiffe.grosser_frachter > 0);
  assert.equal(r.netto, r.ergebnis.bilanz - r.flug.tritium);
  planet.ressourcen.tritium = 0;
  assert.equal((await empfehlung(g, { planet, verteidiger, dist: 5 })).ok, false);
});

test('keine künstliche 500er-Grenze und kein Frachterzwang', async () => {
  const r = await empfehlung(g, { planet: { schiffe: { kleiner_jaeger: 510 } },
    verteidiger: { ressourcen: { metall: 1000000 } }, durchlaeufe: 2 });
  assert.deepEqual(r.schiffe, { kleiner_jaeger: 510 });
});
