'use strict';
const { darf, notiz } = require('./strategie');
const rohstoffe = ['metall','kristall','tritium'];
const summe = r => rohstoffe.reduce((n,k) => n + (r?.[k] || 0),0);

function erlaubt(sp,p,d) {
  return d && (!d.klassenLimit || d.klassenLimit.includes(sp.klasse)) &&
    (d.voraussetzungen || []).every(v =>
      ((v.typ === 'forschung' || v.forschung ? sp.forschung : p.gebaeude)?.[v.key || v.gebaeude || v.forschung] || 0) >= v.level);
}
function energiePlan(bot,pk,key,alternativen=[]) {
  if (!key || !/^(metall|kristall|tritium)mine(?:_\d+)?$/.test(key)) return {key};
  let e;
  try { e=bot.api.energieNachBau(pk,key); } catch { /* ohne Prognose keine Mine */ }
  if (!Number.isFinite(e?.erzeugung) || !Number.isFinite(e?.verbrauch))
    return {key:null,grund:'Energieprognose fehlt'};
  const fehlt=e.verbrauch-e.erzeugung;
  if (fehlt<=0) return {key};
  const kraft=alternativen.find(x=>/^(windkraftwerk|geothermiekraftwerk|kraftwerk)(?:_\d+)?$/.test(x.key));
  const ersatz=kraft?.key || (bot.config.autoKraftwerke?'kraftwerk':null);
  return {key:ersatz,grund:`${key}: ${fehlt} Energie fehlen bei Volllast · ${ersatz || 'warte auf Energie'}`};
}
function ausbau(bot,pk) {
  const c = bot.config, s = c.strategie, sp = bot._spieler(), p = sp.planeten[pk];
  const plan = c.bauPlan?.[pk];
  const liste = Array.isArray(plan) ? plan : plan?.key ? [plan] : [];
  const offen = liste.filter(x => x?.key && (p.gebaeude?.[x.key] || 0) < (Number(x.bis) || 1));
  const individuell = s?.entwicklung ? s.kolonien.filter(x=>x.planet===pk) : [];
  const vorlage = s?.entwicklung && !individuell.length && !liste.length && Array.isArray(c.kolonieBasis) &&
    !c.kolonieBasis.includes(pk) ? s.kolonien.filter(x=>x.planet==='neu') : [];
  offen.push(...[...individuell,...vorlage].filter(x=>(p.gebaeude?.[x.key] || 0)<x.bis));
  if (!liste.length && !individuell.length && !vorlage.length && c.plus?.minenOrte?.includes(pk)) {
    const optionen=rohstoffe.map(r=>r+'mine').filter(key=>(p.gebaeude[key] || 0)<c.plus[key.slice(0,-4)+'Ziel'])
      .map(key=>({key,stunden:summe(bot.api.gebaeudeKosten(key,pk))/Math.max(.001,bot.api.mehrProduktion(pk,key))}))
      .sort((a,b)=>a.stunden-b.stunden);
    return {...energiePlan(bot,pk,optionen[0]?.key),geplant:true,stunden:optionen[0]?.stunden};
  }
  if (!s?.optimieren && !s?.entwicklung) {
    const kraft=offen.filter(x=>x.key.includes('kraftwerk') && erlaubt(sp,p,bot.api.gebaeudeDaten?.()[x.key]));
    return { ...energiePlan(bot,pk,offen[0]?.key,kraft), geplant: !!liste.length };
  }
  const daten = bot.api.gebaeudeDaten();
  const xAmortisation = new Map();
  const moeglich = offen.filter(x => erlaubt(sp,p,daten[x.key]));
  if (s.optimieren) {
    for (const x of moeglich) {
      const gewinn = bot.api.mehrProduktion(pk,x.key);
      xAmortisation.set(x,gewinn > 0 ? summe(bot.api.gebaeudeKosten(x.key,pk))/gewinn : Infinity);
    }
    moeglich.sort((a,b) => xAmortisation.get(a) - xAmortisation.get(b));
  }
  const x = moeglich[0];
  const wahl=energiePlan(bot,pk,x?.key,moeglich);
  return { ...wahl, geplant: !!(liste.length || individuell.length || vorlage.length),
    stunden: s.optimieren && x && x.key===wahl.key ? xAmortisation.get(x) : null };
}

function forschung(bot) {
  const sp = bot._spieler(), c = bot.config;
  const queue = bot.state.warteschlange.forschung;
  if (queue.length) return queue[0];
  if (!c.forschung) return;
  const daten = bot.api.forschungDaten(), lvl = k => sp.forschung?.[k] || 0;
  return c.forschungsReihenfolge.filter(k => Object.hasOwn(daten,k) &&
    lvl(k) < Math.min(c.forschungsZiele[k] ?? Infinity,daten[k].maxLevel || Infinity))
    .sort((a,b) => lvl(a)-lvl(b))[0];
}
function bedarf(bot) {
  const c = bot.config, art = c.strategie?.bedarf;
  if (!art || art === 'aus') return null;
  const sp = bot._spieler(), pk = c.transport.ziel, p = sp.planeten[pk];
  if (!p || !darf(bot,'bau')) return {};
  const ws = bot.state.warteschlange;
  const bau = !p.bauauftrag && (ws.gebaeude[pk]?.length ? energiePlan(bot,pk,ws.gebaeude[pk][0]).key : c.bauen && ausbau(bot,pk).key);
  const tech = !sp.forschungsauftrag && forschung(bot);
  const forsche = art === 'forschung' || (art === 'auto' && !bau);
  const key = forsche ? tech : bau;
  if (!key) return {};
  const kosten = forsche ? bot.api.forschungKosten(key,pk) : bot.api.gebaeudeKosten(key,pk);
  const eingang = bot._eigeneFlotten().filter(f => f.zielPlanetKey === pk && f.fracht &&
    ['transport','stationieren','lieferung','transport-rueckflug'].includes(f.zweck));
  const fehlt = Object.fromEntries(rohstoffe.map(k => [k,Math.max(0, Math.ceil((kosten[k] || 0) -
    p.ressourcen[k] - eingang.reduce((n,f) => n + (f.fracht[k] || 0),0)))]));
  return { key, fehlt, forsche };
}

function schiff(bot,x) {
  const sp = bot._spieler(), pk = x.planet, p = sp.planeten[pk], k = x.key;
  const w = bot.state.warteschlange.schiffe;
  if (!p || p.schiffAuftrag || [p.schiffQueue].flat().some(Boolean) || w[pk]?.length ||
      !p.gebaeude?.raumschiffswerft || !erlaubt(sp,p,bot.api.schiffDaten()[k]) ||
      (k === 'spionagesonde' && bot.config.autoSonden)) return 0;
  const unterwegs = bot._eigeneFlotten().filter(f =>
    (/rueckflug|stationieren/.test(f.zweck) ? f.zielPlanetKey : f.startPlanetKey) === pk);
  const vorhanden = (p.schiffe?.[k] || 0) + unterwegs.reduce((n,f) => n + (f.schiffe?.[k] || 0),0);
  let n = Math.min(x.bis - vorhanden, bot.api.schiffMaxBaubar(k,pk));
  const reicht = n => rohstoffe.every(r => p.ressourcen[r] >= (bot.api.schiffKosten(k,n)[r] || 0));
  if (n > 0 && !reicht(n)) n--;
  return n > 0 && reicht(n) ? n : 0;
}

async function flotte(bot,melde,bedarf) {
  const c = bot.config;
  const aktiv = () => c === bot.config && (bedarf?c.plus?.nachbau:c.strategie?.flotte) && darf(bot,'flotte') && !bot.gestoppt &&
    !bot.pausiert && bot.client.verbunden && !bot._notfallLaeuft && !(bot._werftWartenBis > bot.client.jetzt()) &&
    !(bot.state.wunschWarten > bot.client.jetzt()) && !bot._eigeneFlotten().some(f => f.sammel);
  if (!aktiv()) return;
  for (const x of bedarf || c.strategie.wuensche) {
    if (!schiff(bot,x) || !await bot._planetWechseln(x.planet)) continue;
    if (!aktiv() || bot._spieler()?.aktiverPlanet !== x.planet) return;
    const menge = schiff(bot,x);
    if (!menge) return;
    if (bedarf) {
      const kosten=bot.api.schiffKosten(x.key,menge), p=bot._spieler().planeten[x.planet];
      if (!rohstoffe.every(k=>p.ressourcen[k] >= (kosten[k] || 0)+c.plus[k])) continue;
    }
    bot.state.wunschWarten = bot.client.jetzt()+120000;
    bot.store.saveBotState(bot.state);
    const r = await bot.client.befehl('schiffeBauen',{ key:x.key, menge });
    melde(`Wunschflotte ${x.planet}: ${r?.ok ? menge+' × '+x.key : r?.grund || 'Keine Bestätigung'}`);
    return;
  }
  notiz(bot,'Wunschflotte: Ziel gedeckt, Werft belegt oder Voraussetzungen bzw. Rohstoffe fehlen.');
}
module.exports = { ausbau, bedarf, flotte, schiff, summe, energiePlan };
