'use strict';

// Nur laufende, vom Spiel an dieses Konto gemeldete Flüge. Kein Hochrechnen aus Hinflügen.
module.exports = function fremdfluege(client) {
  const ich = client.ich?.spielerId, z = client.zustand;
  if (!ich || !client.verbunden || !z?.spieler?.[ich]) return [];
  const jetzt = client.jetzt();
  const liste = [];
  for (const f of z.flotten || []) {
    const id = f.besitzer;
    if (!id || id === ich || !Number.isFinite(f.ankunft) || f.ankunft <= jetzt || !f.zweck) continue;
    const ziel = f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
    if (!/^sys_\d+_\d+:\d+$/.test(ziel)) continue;
    const ki = String(id).startsWith('ki:');
    const name = client.spielerNamen?.[id] || z.spieler[id]?.spielerName || id;
    liste.push({ name, ki, rueckflug: /rueckflug$/.test(f.zweck), zweck: f.zweck,
      start: f.startPlanetKey || (f.startSys ? `${f.startSys}:${f.startPos}` : '–'), ziel, ankunft: f.ankunft });
  }
  return liste.sort((a,b) => a.ankunft - b.ankunft);
};
