'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Bot } = require('../lib/bot');

test('Auto-Forschung wartet auf Ressourcen, überspringt erreichte Ziele und stoppt am Maximum', async () => {
  const befehle = [];
  const bot = new Bot({
    config: { forschungsReihenfolge: ['a', 'b', 'c'], forschungsZiele: { a: 2, b: 5 } },
    store: { loadBotState: d => d, saveBotState() {} },
    client: { async befehl(typ, daten) { befehle.push([typ, daten.key]); return { ok: true }; } },
    api: {
      forschungDaten: () => ({ a: { maxLevel: 10 }, b: { maxLevel: 10 }, c: { maxLevel: 7 } }),
      forschungKosten: k => ({ metall: k === 'b' ? 100 : 0, kristall: 0, tritium: 0 })
    }
  });
  const sp = { aktiverPlanet: 'x', planeten: { x: { ressourcen: {} }, y: { ressourcen: { metall: 500 } } },
    forschung: { a: 2, b: 4, c: 6 } };
  const lauf = () => bot._forschungAuto(sp, () => {});
  await lauf();
  sp.planeten.x.ressourcen.metall = 100;
  sp.forschungsauftrag = { key: 'a' };
  await lauf();
  assert.deepEqual(befehle, []);
  sp.forschungsauftrag = null;
  await lauf();
  sp.forschung.b++;
  await lauf();
  sp.forschung.c++;
  await lauf();
  assert.deepEqual(befehle, [['forschen', 'b'], ['forschen', 'c']]);
});
