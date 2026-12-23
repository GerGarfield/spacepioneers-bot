'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Pro Konto nur tatsächlich beobachtete eigene Flugabschnitte. Eine Umkehr kann die ID behalten.
module.exports = function flugbuch(dir) {
  const datei = path.join(dir, 'flugbuch.json');
  let liste = [];
  try {
    const alt = JSON.parse(fs.readFileSync(datei, 'utf8'));
    if (Array.isArray(alt)) liste = alt.slice(-2000);
  } catch { /* erstes Laden */ }
  const key = f => `${f.id}:${f.zweck}:${f.abflug}`;
  let bekannt = new Set(liste.map(key));
  return {
    erfasse(id, flotten) {
      if (!id) return;
      const neu = [];
      for (const f of flotten || []) {
        if (f.besitzer !== id || !f.id || !Number.isFinite(f.abflug) || bekannt.has(key(f))) continue;
        const { id: flugId, zweck, startPlanetKey, zielSys, zielPos, zielPlanetKey, abflug, ankunft, schiffe } = f;
        neu.push({ id: flugId, zweck, startPlanetKey, zielSys, zielPos, zielPlanetKey, abflug, ankunft, schiffe: { ...schiffe } });
      }
      if (!neu.length) return;
      const stand = liste.concat(neu).sort((a, b) => a.abflug - b.abflug).slice(-2000);
      fs.writeFileSync(datei + '.tmp', JSON.stringify(stand));
      fs.renameSync(datei + '.tmp', datei);
      liste = stand;
      bekannt = new Set(stand.map(key));
    },
    hole: () => liste.slice().reverse()
  };
};
