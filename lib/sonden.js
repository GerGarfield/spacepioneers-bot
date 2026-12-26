'use strict';

const TYP = 'spionagesonde';
const anzahl = schiffe => schiffe?.[TYP] || 0;
const auftraege = p => [p.schiffAuftrag, p.schiffQueue].flat().filter(Boolean);

function plan(bot, bevorzugt) {
  if (!bot.config.sondenJeStartplanet) return berechne(bot, bevorzugt);
  const planeten = bot._spieler().planeten;
  const stand = bevorzugt.filter(pk => planeten[pk]).map(pk => berechne(bot, bevorzugt, pk));
  if (!stand.length) return { ziel: bot.config.sondenZiel, amBoden: 0, unterwegs: 0, bestellt: 0, werften: [], text: 'Kein Startplanet freigegeben' };
  stand.sort((a,b) => Number(!!b.menge) - Number(!!a.menge) || a.amBoden - b.amBoden);
  return stand[0];
}

function berechne(bot, bevorzugt, start) {
  const sp = bot._spieler();
  const ziel = bot.config.sondenZiel;
  const planeten = start ? [[start, sp.planeten[start]]] : Object.entries(sp.planeten);
  const amBoden = planeten.reduce((n, [,p]) => n + anzahl(p.schiffe), 0);
  const unterwegs = bot._eigeneFlotten().reduce((n,f) => {
    const heim = /rueckflug|stationieren/.test(f.zweck)
      ? f.zielPlanetKey || `${f.zielSys}:${f.zielPos}` : f.startPlanetKey;
    return n + (!start || heim === start ? anzahl(f.schiffe) : 0);
  }, 0);
  const info = { ziel, amBoden, unterwegs, bestellt: 0, werften: [], bereich: start ? sp.planeten[start].name || start : 'Gesamt' };
  const warte = text => ({ ...info, text });
  if (!Number.isSafeInteger(ziel) || ziel < 1) return warte('Ungültiger Zielbestand');
  const ws = bot.state.warteschlange.schiffe;
  for (const [pk, p] of planeten) {
    let bestellt = 0;
    for (const a of [...auftraege(p), ...(ws[pk] || [])]) {
      if (![a, a.key, a.schiff, a.schiffKey, a.typ].includes(TYP)) continue;
      const n = a.restMenge ?? a.verbleibend ?? a.menge ?? a.anzahl;
      if (!Number.isSafeInteger(n) || n < 1) return warte(`${p.name}: Sondenauftrag ohne eindeutige Menge – warte`);
      bestellt += n;
    }
    if (bestellt) info.werften.push(`${p.name || pk}: ${bestellt}`);
    info.bestellt += bestellt;
  }
  const fehlen = ziel - amBoden - unterwegs - info.bestellt;
  if (fehlen <= 0) return warte(info.bestellt ? 'Zielbestand inklusive Aufträgen gedeckt' : 'Zielbestand erreicht');
  const def = bot.api.schiffDaten()[TYP];
  if (!def) return warte('Schiffsdaten fehlen');
  const kandidaten = [];
  for (const [pk, p] of planeten) {
    if (!(p.gebaeude?.raumschiffswerft >= 1) || auftraege(p).length || ws[pk]?.length) continue;
    if ((def.voraussetzungen || []).some(v =>
      !((v.typ === 'gebaeude' ? p.gebaeude : sp.forschung)?.[v.key] >= v.level))) continue;
    let menge = Math.min(fehlen, bot.api.schiffMaxBaubar(TYP, pk) || 0);
    if (!Number.isSafeInteger(menge) || menge < 1) continue;
    // Das Spiel rundet die Gesamtkosten auf, nicht die Einzelpreise.
    const reicht = n => Object.entries(bot.api.schiffKosten(TYP, n)).every(([k, wert]) => (p.ressourcen?.[k] || 0) >= wert);
    if (!reicht(menge)) menge--;
    if (menge < 1 || !reicht(menge)) continue;
    kandidaten.push({ pk, menge, name: p.name || pk, bevorzugt: bevorzugt.includes(pk), bestand: anzahl(p.schiffe) });
  }
  kandidaten.sort((a,b) => b.bevorzugt - a.bevorzugt || a.bestand - b.bestand || b.menge - a.menge);
  const wahl = kandidaten[0];
  return wahl ? { ...info, ...wahl, text: `${wahl.name}: ${wahl.menge} baubar` } :
    warte('Warte auf freie Werft, Voraussetzungen oder Rohstoffe');
}

module.exports = { plan, TYP };
