'use strict';
const { bedrohungen } = require('./notfall');
const standard = { aktiv: false, ziel: '', quellen: [], minuten: 60, minimum: 5000,
  metall: 10000, kristall: 10000, tritium: 5000, frachter: 10 };
const rohstoffe = ['metall', 'kristall', 'tritium'];

function gueltig(c, planeten) {
  if (!c || typeof c.aktiv !== 'boolean' || !Array.isArray(c.quellen) || typeof c.ziel !== 'string' ||
      Object.keys(c).some(k => !Object.hasOwn(standard, k))) return false;
  const bereich = (k, min, max) => Number.isSafeInteger(c[k]) && c[k] >= min && c[k] <= max;
  const eigen = k => typeof k === 'string' && /^sys_\d+_\d+:\d+$/.test(k) && Object.hasOwn(planeten || {}, k);
  return bereich('minuten', 5, 10080) && bereich('frachter', 1, 100000) &&
    bereich('minimum', 1, 1e12) && rohstoffe.every(k => bereich(k, 0, 1e12)) &&
    (!c.aktiv || (c.ziel && c.quellen.length > 0)) && (!c.ziel || eigen(c.ziel)) &&
    new Set(c.quellen).size === c.quellen.length && c.quellen.every(k => k !== c.ziel && eigen(k));
}

function plan(bot, c, quelle) {
  const sp = bot._spieler(), jetzt = bot.client.jetzt(), zeit = bot._ztpStatus();
  if (!c.aktiv || bot.config.transport !== c || !bot.client.verbunden || bot.gestoppt || bot.pausiert ||
      !gueltig(c, sp?.planeten) || !c.quellen.includes(quelle) ||
      (zeit.aktiv && (!zeit.angriff || zeit.saveflug)) || bot.state.nachtflug?.bis > jetzt ||
      Object.keys(bedrohungen(bot.client, jetzt)).length ||
      bot._freieFlottenplaetze(sp) <= Math.max(1, bot.config.flotteReserve || 0)) return;
  const letzte = bot.state.transporte?.[quelle];
  if (letzte && jetzt < letzte + c.minuten * 60000) return;
  if (bot._eigeneFlotten().some(f => f.sammel || (f.zweck === 'transport' && f.startPlanetKey === quelle) ||
      (f.zweck === 'transport-rueckflug' && f.zielPlanetKey === quelle))) return;
  const p = sp.planeten[quelle], [zielSys, pos] = c.ziel.split(':'), zielPos = Number(pos);
  const besitzer = bot.client.zustand.universum?.systeme?.[zielSys]?.planeten?.[zielPos]?.besitzer;
  if (besitzer && besitzer !== bot.client.ich.spielerId) return;
  const dist = bot.api.dist(quelle, zielSys, zielPos);
  if (!Number.isFinite(dist) || dist <= 0) return;
  const frei = rohstoffe.map(k => Math.max(0, Math.floor(p.ressourcen?.[k]) - c[k]));
  const summe = frei.reduce((a,b) => a+b, 0);
  if (!(summe >= c.minimum)) return;
  for (const typ of ['riesenfrachter', 'grosser_frachter', 'frachtschiff']) {
    const kap = bot.api.ladekapazitaet({ [typ]: 1 });
    if (!(kap > 0)) continue;
    let n = Math.min(c.frachter, p.schiffe?.[typ] || 0, Math.ceil(summe / kap));
    if (!n) continue;
    const kosten = anzahl => bot.api.transportKosten({ [typ]: anzahl }, dist);
    let flug = kosten(n);
    if (flug.tritium > frei[2] && flug.tritium > 0) {
      n = Math.floor(n * frei[2] / flug.tritium);
      if (!n) continue;
      flug = kosten(n);
    }
    if (!(flug.tritium >= 0 && flug.tritium <= frei[2] && flug.flugzeit > 0 &&
        flug.flugzeit <= Math.min(9000, bot.config.maxFlugzeitSekunden || 9000)) ||
        (zeit.aktiv && 2 * flug.flugzeit + 60 >= zeit.minBisEnde * 60)) continue;
    const schiffe = { [typ]: n };
    let rest = Math.min(summe - flug.tritium, Math.floor(bot.api.ladekapazitaet(schiffe)));
    if (!(rest >= c.minimum)) continue;
    let verfuegbar = summe - flug.tritium;
    const hinfracht = {};
    for (const [i,k] of rohstoffe.entries()) {
      const teil = frei[i] - (i === 2 ? flug.tritium : 0);
      hinfracht[k] = verfuegbar ? Math.floor(rest * (teil / verfuegbar)) : 0;
      rest -= hinfracht[k];
      verfuegbar -= teil;
    }
    return { modus: 'transport', schiffe, zielSys, zielPos, hinfracht };
  }
}

async function tick(bot, melde) {
  const c = bot.config.transport;
  const zeiten = bot.state.transporte ||= {};
  const quellen = [...c.quellen].sort((a,b) => (zeiten[a] || 0) - (zeiten[b] || 0));
  for (const q of quellen) {
    if (!plan(bot, c, q) || !await bot._planetWechseln(q)) continue;
    const daten = plan(bot, c, q);
    if (!daten || bot._spieler().aktiverPlanet !== q) return;
    // Auch bei verlorener Bestätigung oder Neustart keinen zweiten Start auslösen.
    zeiten[q] = bot.client.jetzt();
    bot.store.saveBotState(bot.state);
    const r = await bot.client.befehl('transport', daten);
    const ps = bot._spieler().planeten;
    const text = `${ps[q]?.name || q} → ${ps[c.ziel]?.name || c.ziel}: ` +
      (r?.ok ? `${Object.values(daten.hinfracht).reduce((a,b) => a+b)} Rohstoffe gestartet` : r?.grund || 'Keine Bestätigung');
    bot.transportStatus = text;
    melde('🚚 ' + text);
    return;
  }
}
module.exports = { standard, gueltig, tick, plan };
