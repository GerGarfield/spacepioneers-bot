'use strict';

const profile = {
  standard: ['bau','handel','kampf','recycling','transport','kolonie','flotte'],
  wirtschaft: ['bau','handel','transport','kolonie','flotte','recycling'],
  krieg: ['kampf','flotte','recycling','transport'],
  farming: ['kampf','transport','recycling'],
  nacht: ['bau','flotte'],
  urlaub: []
};
const tage = ['so','mo','di','mi','do','fr','sa'];
const standard = {
  profil: 'standard', woche: [], bedarf: 'aus', optimieren: false, farmer: false,
  flotte: false, wuensche: [], entwicklung: false, kolonien: [],
  schutz: 'save', station: '', recycling: false, nachlauf: 20, synchron: false,
  reserveKampf: 0, reserveTransport: 0, reserveRecycling: 0,
  backup: false, watchdog: false, telegram: false, chat: ''
};
const zahl = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const uhr = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const istProfil = p => typeof p === 'string' && Object.hasOwn(profile,p);

function pruefe(c, sp, g) {
  if (!c || Object.keys(c).length !== Object.keys(standard).length ||
      Object.entries(standard).some(([k,v]) => Array.isArray(v) ? !Array.isArray(c[k]) : typeof v !== typeof c[k]) ||
      !istProfil(c.profil) || !['aus','bau','forschung','auto'].includes(c.bedarf) ||
      !['save','simulation','station'].includes(c.schutz) || !zahl(c.nachlauf,3,600) ||
      !['reserveKampf','reserveTransport','reserveRecycling'].every(k => zahl(c[k],0,100)) ||
      (c.chat && !/^-?\d{1,20}$/.test(c.chat)) || (c.telegram && !c.chat)) return 'Strategie-Einstellungen prüfen.';
  const eigen = k => typeof k === 'string' && /^sys_\d+_\d+:\d+$/.test(k) && Object.hasOwn(sp?.planeten || {},k);
  if ((c.station || c.schutz === 'station') && !eigen(c.station)) return 'Eigenen Ausweichplaneten wählen.';
  if (c.woche.length > 7 || new Set(c.woche.map(x => x?.tag)).size !== c.woche.length ||
      c.woche.some(x => !tage.includes(x?.tag) || !istProfil(x.profil) || !uhr(x.von) || !uhr(x.bis) ||
        Object.keys(x).length !== 4)) return 'Wochenplan prüfen.';
  for (const [liste, daten] of [[c.wuensche,g.schiffDaten()],[c.kolonien,g.gebaeudeDaten()]]) {
    const keys = new Set();
    for (const x of liste) {
      if ((!eigen(x?.planet) && !(liste===c.kolonien && x?.planet==='neu' && sp?.planeten)) ||
          typeof x?.key !== 'string' || !Object.hasOwn(daten,x.key) ||
          Object.keys(x).length !== 3 || !zahl(x.bis,1,liste === c.wuensche ? 100000 : daten[x.key].maxLevel || 100) ||
          keys.has(x.planet + '/' + x.key)) return 'Planeten, Zielmengen und doppelte Einträge prüfen.';
      keys.add(x.planet + '/' + x.key);
    }
  }
}

function profil(c = standard, d = new Date()) {
  const zeit = String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
  for (const i of [0,1]) {
    const x = c.woche?.find(x => x.tag === tage[(d.getDay()+7-i)%7]);
    if (!x) continue;
    if (i ? x.von > x.bis && zeit < x.bis : x.von === x.bis ||
        (zeit >= x.von && (x.von > x.bis || zeit < x.bis))) return x.profil;
  }
  return c.profil || 'standard';
}
function lage(bot) {
  const c=bot.config.plus, sp=bot._spieler?.();
  if (!c?.dynamik || !sp || profil(bot.config.strategie)!=='standard') return null;
  const ps=Object.values(sp.planeten);
  if (Object.keys(require('./notfall').bedrohungen(bot.client,bot.client.jetzt())).length)
    return {profil:'nacht',text:'Verteidigung · Bedrohung, Routineflüge warten'};
  if (ps.reduce((n,p)=>n+(p.ressourcen.tritium || 0),0)<c.notReserve || bot.projektBedarf)
    return {profil:'wirtschaft',text:'Wirtschaft · Tritium oder Missionsbedarf'};
  const typen=bot.api.angriffsTypen();
  const n=ps.reduce((n,p)=>n+typen.reduce((s,k)=>s+(p.schiffe?.[k] || 0),0),0);
  return n<c.flotteAb?{profil:'wirtschaft',text:`Aufbau · ${n} Angriffsschiffe verfügbar`}:
    {profil:'standard',text:`Farming und Ausbau · ${n} Angriffsschiffe verfügbar`};
}
function darf(bot,art) {
  const aktiv=(bot.config.plus?.dynamik && lage(bot)?.profil) || profil(bot.config.strategie);
  if (aktiv==='urlaub' && bot.config.plus)
    return (art==='bau' && bot.config.plus.urlaubBau) || (art==='handel' && bot.config.plus.urlaubHandel);
  return profile[aktiv]?.includes(art);
}
function belegtPlatz(bot,f) {
  return bot.api?.belegtPlatz?.(f.zweck) ?? !['spionage','spionage-rueckflug'].includes(f.zweck);
}
function reserve(bot, art, lockflug=false) {
  const c = bot.config.strategie || standard;
  const frei = Math.max(1, bot.config.flotteReserve || 0) + (lockflug ? 0 : (bot.lockReserve?.() || 0));
  const f = bot._eigeneFlotten();
  const gruppen = { Kampf: /^(angriff|kolonie)/, Transport: /^(transport|lieferung|stationieren)/, Recycling: /^recyclen/ };
  return Object.entries(gruppen).reduce((n,[k,re]) => n + (art === k ? 0 :
    Math.max(0,(c['reserve'+k] || 0) - f.filter(x => re.test(x.zweck)).length)),frei);
}
function notiz(bot,text) {
  const liste = bot.state.entscheidungen ||= [];
  const zeit = bot.client.jetzt();
  if (liste.slice(-15).some(e => e.text === text && zeit - e.zeit < 300000)) return;
  liste.push({ zeit, text });
  if (liste.length > 150) liste.splice(0,liste.length-150);
}
module.exports = { standard, pruefe, profil, darf, reserve, belegtPlatz, notiz, lage };
