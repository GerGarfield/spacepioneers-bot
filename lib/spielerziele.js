'use strict';

function mensch(id) {
  return typeof id === 'string' && /^(spieler|sp_[a-z0-9]+)$/i.test(id);
}

function erlaubt(client, key, besitzer) {
  const ich = client.ich?.spielerId, z = client.zustand;
  if (!ich || !mensch(besitzer) || besitzer === ich || !z?.spieler?.[ich]?.planeten ||
      Object.hasOwn(z.spieler[ich].planeten, key) || !/^sys_\d+_\d+:\d{1,2}$/.test(key)) return false;
  const [sys, pos] = key.split(':');
  return z.universum?.systeme?.[sys]?.planeten?.[pos]?.besitzer === besitzer;
}

function inaktiv(client,key,id) {
  if (!erlaubt(client,key,id)) return false;
  const [sys,pos]=key.split(':');
  const pl=client.zustand.universum.systeme[sys].planeten[pos];
  const meta=client.spielerMeta?.[id];
  if (meta?.urlaub || pl.urlaub || pl.urlaubsmodus) return false;
  if (typeof pl.inaktiv==='boolean' && client.tfStand>Date.now()-300000) return pl.inaktiv;
  return !!(meta?.inaktiv && meta.stand>Date.now()-300000);
}

function liste(client) {
  const z = client.zustand;
  const result = [];
  for (const [sys, daten] of Object.entries(z?.universum?.systeme || {})) {
    for (const [pos, planet] of Object.entries(daten.planeten || {})) {
      const key = `${sys}:${pos}`, besitzer = planet?.besitzer;
      if (!erlaubt(client, key, besitzer)) continue;
      const name = z.spieler[besitzer]?.spielerName || client.spielerNamen?.[besitzer] || besitzer;
      result.push({ key, besitzer, name, planet: planet.name || '', inaktiv:inaktiv(client,key,besitzer) });
    }
  }
  return result.sort((a,b) => a.name.localeCompare(b.name, 'de') || a.key.localeCompare(b.key));
}

function gueltig(client, ziele) {
  return Array.isArray(ziele) && ziele.length <= 500 && new Set(ziele.map(z => z?.key)).size === ziele.length &&
    ziele.every(z => typeof z?.key === 'string' && erlaubt(client, z.key, z.besitzer));
}

module.exports = { mensch, erlaubt, liste, gueltig, inaktiv };
