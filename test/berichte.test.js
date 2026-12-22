'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const erzeuge = require('../lib/berichte');

test('Löschen bleibt beim Abgleich und Neustart erhalten, getrennt nach Konto und Typ', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nebula-berichte-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const datei = path.join(dir, 'berichte.json');
  const alt = [{ id: 'a', typ: 'kampf' }, { id: 'b', typ: 'spionage' }, { id: 'c', typ: 'spionage' }];
  fs.writeFileSync(datei, JSON.stringify(alt));
  const konto = erzeuge(datei);
  assert.equal(konto.loesche('kampf', ['a', 'b']).geloescht, 1);
  const ids = konto.hole('spionage', Infinity).map(b => b.id);
  const neu = { id: 'd', typ: 'spionage' };
  konto.addNeu([neu]);
  assert.deepEqual(konto.loesche('spionage', ids, b => b.id === 'c'), { geloescht: 1, belegt: 1 });
  const nachNeustart = erzeuge(datei);
  assert.deepEqual(nachNeustart.addNeu([...alt, neu]), []);
  assert.deepEqual(nachNeustart.hole().map(b => b.id), ['d', 'c']);
  assert.equal(erzeuge(path.join(dir, 'zweites.json')).addNeu(alt).length, 3);
});
