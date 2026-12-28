'use strict';
const { bedrohungen } = require('./notfall');
const wirtschaft = require('./wirtschaft');
const strategie = require('./strategie');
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

const fmt = n => n.toLocaleString('de-DE');
const uhr = ms => new Date(ms).toLocaleTimeString('de-DE');

function plan(bot, c, quelle, status = {}, lieferung=null) {
  const warte = text => { status.text = text; };
  const sp = bot._spieler(), jetzt = bot.client.jetzt(), zeit = bot._ztpStatus();
  if (!c.aktiv || (lieferung?lieferung.config!==bot.config || lieferung.projekt!==bot.state.projekt:bot.config.transport !== c) || !strategie.darf(bot,'transport') || !bot.client.verbunden || bot.gestoppt || bot.pausiert ||
      !gueltig(c, sp?.planeten) || !c.quellen.includes(quelle)) return warte('Konto oder Planetenwahl prüfen');
  if ((zeit.aktiv && (!zeit.angriff || zeit.saveflug)) || bot.state.nachtflug?.bis > jetzt)
    return warte('Außerhalb des Flugfensters');
  if (Object.keys(bedrohungen(bot.client, jetzt)).length) return warte('Eingehender Angriff oder Spionage');
  const flotten = bot._eigeneFlotten();
  if (flotten.some(f => f.sammel)) return warte('Sammel-Saveflug aktiv');
  const unterwegs = flotten.find(f => (f.zweck === 'transport' && f.startPlanetKey === quelle) ||
      (f.zweck === 'transport-rueckflug' && f.zielPlanetKey === quelle));
  if (unterwegs) return warte(`${unterwegs.zweck === 'transport' ? 'Transport' : 'Rückflug'} bis ${uhr(unterwegs.ankunft)}`);
  const letzte = bot.state.transporte?.[quelle];
  const ab = letzte + c.minuten * 60000;
  if (letzte && jetzt < ab) return warte(`Intervall bis ${uhr(ab)}`);
  const fehler = bot.state.transportFehler?.[quelle];
  if (fehler?.bis > jetzt) return warte(`${fehler.text} · erneute Prüfung ab ${uhr(fehler.bis)}`);
  const p = sp.planeten[quelle], [zielSys, pos] = c.ziel.split(':'), zielPos = Number(pos);
  const besitzer = bot.client.zustand.universum?.systeme?.[zielSys]?.planeten?.[zielPos]?.besitzer;
  if (besitzer && besitzer !== bot.client.ich.spielerId) return warte('Ziel gehört nicht zum Konto');
  const dist = bot.api.dist(quelle, zielSys, zielPos);
  if (!Number.isFinite(dist) || dist <= 0) return warte('Entfernung unbekannt');
  const auftrag = lieferung?.auftrag || wirtschaft.bedarf(bot);
  if (auftrag && !auftrag.key) return warte('Kein offener Ausbau- oder Forschungsbedarf');
  const bestand = rohstoffe.map(k => Math.max(0, Math.floor(p.ressourcen?.[k]) - Math.max(c[k],lieferung?.grenze || 0)));
  const frei = bestand.map((n,i) => Math.min(n,auftrag?.fehlt[rohstoffe[i]] ?? Infinity));
  const summe = frei.reduce((a,b) => a+b, 0);
  const minimum = auftrag ? Math.max(1,Math.min(c.minimum,wirtschaft.summe(auftrag.fehlt))) : c.minimum;
  if (auftrag && !wirtschaft.summe(auftrag.fehlt)) return warte(`${auftrag.key}: Bedarf vor Ort oder im Anflug gedeckt`);
  if (!(summe >= minimum)) return warte(`Überschuss ${fmt(summe)} von ${fmt(minimum)} Mindestladung`);
  if (!bestand[2]) return warte(`Tritium ${fmt(Math.floor(p.ressourcen.tritium))} · Reserve ${fmt(c.tritium)} plus Flugkosten nötig`);
  let grund = 'Keine Frachter vor Ort';
  for (const typ of ['riesenfrachter', 'grosser_frachter', 'frachtschiff']) {
    const kap = bot.api.ladekapazitaet({ [typ]: 1 });
    if (!(kap > 0)) continue;
    let n = Math.min(c.frachter, p.schiffe?.[typ] || 0, Math.ceil(summe / kap));
    if (!n) continue;
    const kosten = anzahl => bot.api.transportKosten({ [typ]: anzahl }, dist);
    let flug = kosten(n);
    if (flug.tritium > bestand[2] && flug.tritium > 0) {
      n = Math.floor(n * bestand[2] / flug.tritium);
      if (!n) { grund = 'Tritium über Reserve reicht nicht für den Flug'; continue; }
      flug = kosten(n);
    }
    if (!(flug.tritium >= 0 && flug.tritium <= bestand[2] && flug.flugzeit > 0 &&
        flug.flugzeit <= Math.min(9000, bot.config.maxFlugzeitSekunden || 9000)) ||
        (zeit.aktiv && 2 * flug.flugzeit + 60 >= zeit.minBisEnde * 60)) {
      grund = 'Flugzeit zu lang oder Rückkehr außerhalb des Zeitfensters';
      continue;
    }
    const schiffe = { [typ]: n };
    const abzug = Math.max(0,frei[2] + flug.tritium - bestand[2]);
    let rest = Math.min(summe - abzug, Math.floor(bot.api.ladekapazitaet(schiffe)));
    if (!(rest >= minimum)) { grund = `Ladung ${fmt(rest)} von ${fmt(minimum)} · Frachterlimit oder Flugkosten`; continue; }
    // Spionage nutzt ein separates Kontingent (zaehleAktiveFluege im Spiel).
    const belegt = flotten.filter(f => !['spionage','spionage-rueckflug'].includes(f.zweck)).length;
    const limit = sp.forschung?.navigationstechnik || 0;
    const reserve = strategie.reserve(bot,'Transport');
    if (limit - belegt <= reserve) {
      const ende = flotten.filter(f => f.zweck?.endsWith('-rueckflug') && f.zweck !== 'spionage-rueckflug' && f.ankunft > jetzt)
        .sort((a,b) => a.ankunft - b.ankunft)[0];
      return warte(`${belegt}/${limit} Flottenplätze belegt · Reserve ${reserve}${ende ? ' · nächste Rückkehr ' + uhr(ende.ankunft) : ''}`);
    }
    status.text = `Bereit · ${n} Frachter · ${fmt(rest)} Rohstoffe`;
    status.preis = flug.tritium / rest;
    let verfuegbar = summe - abzug;
    const hinfracht = {};
    for (const [i,k] of rohstoffe.entries()) {
      const teil = frei[i] - (i === 2 ? abzug : 0);
      hinfracht[k] = verfuegbar ? Math.floor(rest * (teil / verfuegbar)) : 0;
      rest -= hinfracht[k];
      verfuegbar -= teil;
    }
    return { modus: 'transport', schiffe, zielSys, zielPos, hinfracht };
  }
  return warte(grund);
}

function auswahl(bot) {
  let c = bot.config.transport, lieferung=null;
  const x=bot.config.plus, bedarf=bot.projektBedarf;
  if (x?.versorgen && bedarf && bot.state.projekt?.aktiv) {
    c={...c,ziel:bedarf.ziel,quellen:c.quellen.filter(q=>q!==bedarf.ziel)};
    if (bot._eigeneFlotten().some(f=>f.zweck==='transport' && f.zielPlanetKey===bedarf.ziel)) c.quellen=[];
    lieferung={config:bot.config,projekt:bot.state.projekt,auftrag:bedarf};
  } else if (x?.lagerGrenze && !wirtschaft.bedarf(bot)) {
    lieferung={config:bot.config,projekt:bot.state.projekt,grenze:x.lagerGrenze};
  }
  return {c,lieferung};
}
function faellig(bot) {
  const {c,lieferung}=auswahl(bot);
  return c.quellen.some(q=>plan(bot,c,q,{},lieferung));
}
async function tick(bot, melde) {
  const {c,lieferung}=auswahl(bot);
  const zeiten = bot.state.transporte ||= {};
  const quellen = [...c.quellen].sort((a,b) => (zeiten[a] || 0) - (zeiten[b] || 0));
  const ps = bot._spieler().planeten;
  const stand = bot.transportStand = quellen.map(q => ({ q, name: ps[q]?.name || q }));
  const bereit = stand.filter(e => plan(bot, c, e.q, e,lieferung));
  if (wirtschaft.bedarf(bot)) bereit.sort((a,b) => a.preis-b.preis);
  for (const e of bereit) {
    const q = e.q;
    if (!await bot._planetWechseln(q)) { e.text = 'Planetwechsel fehlgeschlagen'; continue; }
    if (lieferung?.auftrag) {
      if (bot._eigeneFlotten().some(f=>f.zweck==='transport' && f.zielPlanetKey===c.ziel)) return false;
      require('./projekt').vorbereiten(bot);
      if (bot.projektBedarf?.ziel!==c.ziel) return false;
      lieferung.auftrag=bot.projektBedarf;
    }
    const daten = plan(bot, c, q, e,lieferung);
    if (!daten || bot._spieler().aktiverPlanet !== q) return false;
    // Auch bei verlorener Bestätigung oder Neustart keinen zweiten Start auslösen.
    zeiten[q] = bot.client.jetzt();
    bot.store.saveBotState(bot.state);
    const r = await bot.client.befehl('transport', daten);
    if (r?.ok === false && r.grund && !/Timeout|Verbindung/i.test(r.grund)) {
      delete zeiten[q];
      (bot.state.transportFehler ||= {})[q] = { bis: bot.client.jetzt() + 120000, text: r.grund };
      bot.store.saveBotState(bot.state);
    }
    e.text = r?.ok ? `${fmt(Object.values(daten.hinfracht).reduce((a,b) => a+b))} Rohstoffe gestartet` : r?.grund || 'Keine Bestätigung';
    const text = `${uhr(zeiten[q] || bot.client.jetzt())} · ${e.name} → ${ps[c.ziel]?.name || c.ziel}: ${e.text}`;
    bot.transportStatus = text;
    melde('🚚 ' + text);
    return true;
  }
  return false;
}
module.exports = { standard, gueltig, tick, plan, faellig };
