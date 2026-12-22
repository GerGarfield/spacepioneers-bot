'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Bot } = require('../lib/bot');

function nacht() {
  const befehle = [], meldungen = [];
  let gespeichert;
  const client = {
    verbunden: true, ich: { spielerId: 'ich' },
    zustand: { spieler: { ich: { planeten: { b: { name: 'Beta' } } } }, flotten: [] },
    async befehl(typ, daten) {
      befehle.push([typ, daten]);
      return { ok: true, planeten: 1, schiffe: 20, tritiumGesamt: 180, uebersprungen: ['b'] };
    }
  };
  const config = { zeitplaner: { aktiv: true, saveflug: { start: '21:00', ende: '04:30' } } };
  const store = {
    loadBotState: defaults => gespeichert || defaults,
    saveBotState: state => { gespeichert = structuredClone(state); }
  };
  const neu = () => new Bot({ config, store, client, berichte: {} });
  let bot = neu();
  const tick = (h, m, tag = 22) => bot._pruefeSaveflugGeplant(
    text => meldungen.push(text), new Date(2026, 11, tag, h, m, 1));
  return { bot, client, tick, befehle, meldungen, neustart() { bot = neu(); } };
}

test('ein Sammelbefehl trotz paralleler Läufe, Neustart und Mitternacht', async () => {
  const n = nacht();
  await n.tick(20, 59);
  assert.equal(n.befehle.length, 0);
  await Promise.all([n.tick(21, 0), n.tick(21, 0)]);
  n.neustart();
  await n.tick(0, 15, 23);
  await n.tick(4, 30, 23);
  assert.deepEqual(n.befehle, [['sammelsaveflug', { minuten: 450 }]]);
  assert.match(n.meldungen[0], /04:30.*Beta/);
  assert.deepEqual(n.bot.state.savefluege, []);
  await n.tick(21, 0, 23);
  assert.equal(n.befehle.length, 2);
});

test('Restzeit abrunden, Mindestdauer und deaktivierte Automatik beachten', async () => {
  for (const [h, m, minuten] of [[21, 6, 440], [1, 21, 180], [3, 30, 60], [3, 31, 0], [4, 30, 0]]) {
    const n = nacht();
    n.bot.config.savefluege = false;
    await n.tick(h, m);
    assert.equal(n.befehle.length, 0);
    n.bot.config.savefluege = true;
    await n.tick(h, m);
    assert.deepEqual(n.befehle, minuten ? [['sammelsaveflug', { minuten }]] : []);
  }
});

test('eigener manueller Sammelflug und alter Nachtflug: kein weiterer Start oder Transport', async () => {
  const n = nacht();
  n.client.zustand.flotten.push({ besitzer: 'ich', zweck: 'saveflug', sammel: true });
  n.bot.state.savefluege.push({ geplant: true, planetKey: 'a', zielKey: 'b', schiffe: { j: 1 }, rueckAbTs: 1 });
  n.bot._spieler().planeten.b.schiffe = { j: 5 };
  await n.bot._pruefeRueckfluege(assert.fail);
  await n.tick(21, 6);
  n.client.zustand.flotten = [];
  n.neustart();
  await n.tick(2, 0, 23);
  assert.deepEqual(n.befehle, []);
});

test('offline warten, Ablehnung nicht im Sekundentakt wiederholen', async () => {
  const n = nacht();
  n.client.verbunden = false;
  await n.tick(21, 0);
  n.client.verbunden = true;
  const senden = n.client.befehl;
  n.client.befehl = async (...args) => {
    await senden(...args);
    return { ok: false, grund: 'Tritium fehlt' };
  };
  await n.tick(21, 1);
  n.neustart();
  await n.tick(21, 2);
  assert.equal(n.befehle.length, 1);
  n.client.befehl = senden;
  await n.tick(21, 11);
  assert.deepEqual(n.befehle[1], ['sammelsaveflug', { minuten: 430 }]);
});
