'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const flugbuch = require('../lib/flugbuch');

test('Flugbuch trennt Konten, erkennt doppelte Snapshots nach Neustart und behält die Umkehr', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flugbuch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const hin = { id: 'flug', besitzer: 'ich', abflug: 10, ankunft: 40, zweck: 'angriff', schiffe: { zerstoerer: 3 } };
  flugbuch(dir).erfasse('ich', [hin, { ...hin, id: 'fremd', besitzer: 'anderer' }]);
  const neu = flugbuch(dir);
  neu.erfasse('ich', [hin]);
  neu.erfasse('ich', [{ ...hin, abflug: 40, ankunft: 70, zweck: 'angriff-rueckflug' }]);
  assert.deepEqual(flugbuch(dir).hole().map(f => f.zweck), ['angriff-rueckflug', 'angriff']);
});
