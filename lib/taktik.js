'use strict';
const { darf, reserve, notiz } = require('./strategie');
const notfall = require('./notfall');
const plan = require('./angriffsplan');
const raid = require('./raid');
const ort = f => f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
const tech = f => ({ waffen:f?.waffensystem || 0, schild:f?.schildsysteme || 0, panzerung:f?.materialforschung || 0 });

function halten(bot,pk,wellen,extra={}) {
  if (bot.config.strategie?.schutz !== 'simulation' || wellen.length !== 1) return false;
  const r=verteidigung(bot,pk,wellen[0],extra);
  return r?.ok && r.durchlaeufe===100 && r.quoten.verteidiger===1 &&
    !Object.values(r.wertVerlustVerteidiger).some(n=>n>0);
}
function verteidigung(bot,pk,welle,extra={}) {
  const f = bot.client.zustand.flotten.find(x=>x.id && x.id===welle.id && x.zweck==='angriff');
  if (!f?.schiffe || !Object.keys(f.schiffe).length ||
      Object.entries(f.schiffe).some(([k,n])=>!bot.api.angriffsTypen().includes(k) || !Number.isSafeInteger(n) || n<0)) return false;
  const b = bot.berichte.hole('spionage',200).find(x=>x.zielBesitzer===f.besitzer &&
    `${x.zielSys}:${x.zielPos}`===f.startPlanetKey && x.zeit<=bot.client.jetzt() &&
    bot.client.jetzt()-x.zeit<=bot.config.kiBerichtMin*60000 && x.bericht?.forschung && x.bericht.sichtbar?.forschung!==false);
  if (!b) return false;
  const sp = bot._spieler(), p = sp.planeten[pk];
  const schiffe={...p.schiffe};
  for (const [key,n] of Object.entries(extra)) schiffe[key]=(schiffe[key] || 0)+n;
  return bot.api.simulieren({ angreifer:{ schiffe:f.schiffe, tech:tech(b.bericht.forschung), krieger:true },
    verteidiger:{ schiffe, verteidigung:p.verteidigung, ressourcen:p.ressourcen,
      krieger:sp.klasse==='krieger', tech:tech(sp.forschung) } },100);
}
async function stationieren(bot,pk,schiffe,bedroht) {
  const c = bot.config.strategie, ziel = c?.station;
  if (!ziel || ziel===pk || !bot._spieler().planeten[ziel] || bedroht[ziel]?.length ||
      !['station','simulation'].includes(c.schutz)) return false;
  const [zielSys,pos] = ziel.split(':'), zielPos = +pos;
  const flug = bot.api.flugzeit(schiffe,bot.api.dist(pk,zielSys,zielPos),100,false,'stationieren');
  if (!(flug.flugzeit>0 && flug.flugzeit<=Math.min(9000,bot.config.maxFlugzeitSekunden) &&
      flug.tritium<=bot._spieler().planeten[pk].ressourcen.tritium)) return false;
  const r = await (bot.spielClient || bot.client).befehl('transport',{ modus:'stationieren', schiffe, zielSys, zielPos });
  if (!r?.ok) return false;
  notiz(bot,`Notfall: ${pk} → ${ziel} stationiert (kein automatischer Rückflug).`);
  return true;
}

function vormerken(bot,start,key,zeit,dauer,schiffe,abfang) {
  if (!bot.config.strategie?.recycling && !(abfang && bot.config.strategie?.synchron) && !bot.config.plus?.verband) return;
  const eintrag = { start,key,zeit,schiffe,ankunft:zeit+dauer*1000,ich:bot.client.ich.spielerId };
  if (bot.config.strategie?.recycling) {
    const liste = bot.state.bergung ||= [];
    if (!liste.some(x=>x.key===key && !x.erledigt)) liste.push({ ...eintrag });
  }
  return eintrag;
}
function treffer(bot,x) {
  const fluege = bot._eigeneFlotten().filter(f=>f.zweck==='angriff' && ort(f)===x.key);
  if (fluege.length !== 1) return;
  const f = fluege[0];
  if (f.startPlanetKey===x.start && Math.abs(f.abflug-x.zeit)<5000 &&
      Object.entries(x.schiffe).every(([k,n])=>f.schiffe?.[k]===n)) return f;
}
function frei(bot,art) {
  const z = bot._ztpStatus();
  return !bot.gestoppt && !bot.pausiert && bot.client.verbunden && !bot._notfallLaeuft &&
    !bot.config.kiNurTest && (!z.aktiv || (z.angriff && !z.saveflug)) &&
    !Object.keys(notfall.bedrohungen(bot.client,bot.client.jetzt())).length &&
    !bot._eigeneFlotten().some(f=>f.sammel) && bot._freieFlottenplaetze(bot._spieler()) > reserve(bot,art);
}
async function bergung(bot) {
  const c = bot.config, s = c.strategie, jetzt = bot.client.jetzt();
  if (!bot.state.bergung?.length) return;
  bot.state.bergung = bot.state.bergung.filter(x=>!x.erledigt && x.ankunft+600000>jetzt && x.ich===bot.client.ich.spielerId);
  if (!s?.recycling || !darf(bot,'recycling') || !frei(bot,'Recycling')) return;
  for (const x of bot.state.bergung) {
    const f = treffer(bot,x);
    if (!f || f.ankunft<=jetzt || bot._eigeneFlotten().some(y=>y.zweck==='recyclen' && ort(y)===x.key)) continue;
    const [zielSys,pos] = x.key.split(':'), zielPos = +pos;
    const an = f.ankunft+s.nachlauf*1000, z = bot._ztpStatus();
    const starts = plan.liste(bot.kontoId);
    const optionen = [];
    for (const [pk,p] of Object.entries(bot._spieler().planeten)) {
      const dist = bot.api.dist(pk,zielSys,zielPos);
      if (starts.length ? !starts.some(e=>e.aktiv && e.planetKey===pk && e.umkreis>=dist) : pk!==x.start) continue;
      for (const typ of ['megarecycler','recycler']) {
        const n = Math.min(p.schiffe?.[typ] || 0,c.recyclerAnzahl || 1);
        if (!n) continue;
        const schiffe = { [typ]:n }, flug = bot.api.flugzeit(schiffe,dist,100,true,'recyclen');
        const ab = an-flug.flugzeit*1000;
        if (ab<jetzt-3000 || flug.flugzeit>Math.min(21600,c.maxFlugzeitSekunden,c.recyclerMaxMinuten*60) ||
            (z.aktiv && 2*flug.flugzeit+60>=z.minBisEnde*60) || flug.tritium+c.kiReserve>p.ressourcen.tritium) continue;
        optionen.push({ pk,schiffe,ab,flug,typ,n });
      }
    }
    const w = optionen.sort((a,b)=>a.ab-b.ab)[0];
    if (!w) { notiz(bot,`Kampf-Recycling ${x.key}: kein passender Start im Zeitfenster.`); continue; }
    if (w.ab>jetzt) continue;
    if (!await bot._planetWechseln(w.pk)) return;
    const p = bot._spieler().planeten[w.pk];
    if (!frei(bot,'Recycling') || c!==bot.config || !darf(bot,'recycling') || !treffer(bot,x) ||
        bot.client.jetzt()>w.ab+3000 || bot._spieler().aktiverPlanet!==w.pk || !(p.schiffe?.[w.typ]>=w.n) ||
        w.flug.tritium+c.kiReserve>p.ressourcen.tritium || bot._eigeneFlotten().some(y=>y.zweck==='recyclen' && ort(y)===x.key) ||
        raid.lade().some(r=>r.konto===bot.kontoId && r.status==='aktiv' && ort(r)===x.key)) return;
    x.erledigt = true;
    bot.store.saveBotState(bot.state);
    const r = await bot.client.befehl('recyclen',{ schiffe:w.schiffe, zielSys,zielPos });
    notiz(bot,`Kampf-Recycling ${x.key}: ${r?.ok?'gestartet':r?.grund || 'nicht bestätigt'}`);
    return;
  }
}
module.exports = { halten, verteidigung, stationieren, vormerken, treffer, bergung };
