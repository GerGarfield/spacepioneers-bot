'use strict';
const {reserve,darf,notiz}=require('./strategie');
const notfall=require('./notfall');
const wirtschaft=require('./wirtschaft');
const taktik=require('./taktik');
const rs=['metall','kristall','tritium'];
const ziel=f=>f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
const recycler=['megarecycler','recycler'];

function grenzen(bot,pk) {
  const c=bot.config, p=c.plus;
  return Object.fromEntries(rs.map(k=>[k,Math.max(p[k],c.transport?.aktiv && c.transport.quellen.includes(pk)?c.transport[k]:0,
    k==='tritium'?c.kiReserve || 0:0)]));
}
function bedarf(bot) {
  const c=bot.config, p=c.plus, t=c.tf, sp=bot._spieler();
  if (!p || !t || !(p.umzug || p.nachbau) || !(bot.client.tfStand>Date.now()-300000)) return [];
  const felder=Object.entries(bot.client.zustand.universum?.truemmerfelder || {}).filter(([,tf])=>tf && (tf.metall || 0)+(tf.kristall || 0)>0);
  const belegt=new Set(bot._eigeneFlotten().filter(f=>f.zweck==='recyclen').map(ziel));
  const ziele=[];
  for (const [pk,pl] of Object.entries(sp.planeten)) {
    if (!t.alle && !t.starts.includes(pk)) continue;
    const nah=[];
    for (const [key,tf] of felder) {
      if (belegt.has(key) || bot.state.tfSperren?.[key]>bot.client.jetzt()) continue;
      const [sys,pos]=key.split(':'), dist=bot.api.dist(pk,sys,+pos);
      if (!Number.isFinite(dist) || dist<0 || (t.radius && dist>t.radius)) continue;
      nah.push({dist,tf});
    }
    nah.sort((a,b)=>a.dist-b.dist);
    for (const typ of recycler) {
      const limit=typ==='megarecycler'?p.mega:p.normal;
      if (!limit || (t.typ!=='auto' && typ!==t.typ) || (typ==='megarecycler' && sp.klasse!=='krieger')) continue;
      const kap=bot.api.ladekapazitaet({[typ]:1});
      if (!(kap>0)) continue;
      let bis=0;
      for (const {dist,tf} of nah) {
        const f=bot.api.flugzeit({[typ]:1},dist,100,true,'recyclen');
        if (f.flugzeit>Math.min(c.recyclerMaxMinuten*60,c.maxFlugzeitSekunden,21600)) break;
        const sum=wirtschaft.summe(bot.api.tfSicht(tf));
        if (sum<t.minimum || sum-f.tritium<t.netto) continue;
        bis=Math.max(bis,Math.min(limit,c.recyclerAnzahl,Math.ceil(sum/kap)));
      }
      if (bis) {
        ziele.push({planet:pk,key:typ,bis});
        break;
      }
    }
  }
  return ziele;
}
function plan(bot,ziele=[],hilfe=false) {
  const c=bot.config, x=c.plus, sp=bot._spieler(), jetzt=bot.client.jetzt();
  if (!x || !sp || bot.gestoppt || bot.pausiert || !bot.client.verbunden || bot._notfallLaeuft ||
      x.orte.length<2 || bot.state.nachtflug?.bis>jetzt || bot.state.einsatzBis>jetzt ||
      bot._freieFlottenplaetze(sp)<=reserve(bot,'Transport')) return;
  const z=bot._ztpStatus(), flotten=bot._eigeneFlotten(), gefahr=notfall.bedrohungen(bot.client,jetzt);
  if (z.aktiv && (!z.angriff || z.saveflug) || flotten.some(f=>f.sammel) ||
      (!hilfe && (Object.keys(gefahr).length || bot.state.ausgleichBis>jetzt))) return;
  const orte=x.orte.filter(k=>Object.hasOwn(sp.planeten,k));
  const soll=[...(c.strategie?.wuensche || []),...ziele];
  const minimum=(pk,key)=>Math.max(0,...soll.filter(e=>e.planet===pk && e.key===key).map(e=>e.bis));
  const wahl=[];
  for (const von of orte) for (const nach of orte) {
    if (von===nach || gefahr[von] || flotten.some(f=>f.startPlanetKey===von && ['transport','stationieren'].includes(f.zweck))) continue;
    const a=sp.planeten[von], b=sp.planeten[nach], r=grenzen(bot,von);
    const [zielSys,pos]=nach.split(':'), zielPos=+pos, dist=bot.api.dist(von,zielSys,zielPos);
    if (!Number.isFinite(dist) || dist<=0) continue;
    const besitzer=bot.client.zustand.universum?.systeme?.[zielSys]?.planeten?.[zielPos]?.besitzer;
    if (besitzer && besitzer!==bot.client.ich.spielerId) continue;
    const eingang=flotten.filter(f=>ziel(f)===nach);
    const abgabe=k=>{
      const n=a.schiffe?.[k] || 0;
      return Math.max(0,Math.min(n-minimum(von,k),Math.floor(n*x.abgabe/100)));
    };
    const pruefen=(art,schiffe,hinfracht)=>{
      if (!Object.values(schiffe).some(n=>n>0)) return;
      const f=hinfracht?bot.api.transportKosten(schiffe,dist):bot.api.flugzeit(schiffe,dist,100,false,'stationieren');
      if (!(f.flugzeit>0 && f.flugzeit<=Math.min(9000,c.maxFlugzeitSekunden) &&
          f.tritium>=0 && f.tritium+r.tritium+(hinfracht?.tritium || 0)<=a.ressourcen.tritium)) return;
      const dauer=f.flugzeit*(hinfracht?2:1)+60;
      if (z.aktiv && (dauer>=z.minBisEnde*60 || (z.sStart!=null && z.sStart!==z.sEnde && dauer>=((z.sStart-z.minuten+1440)%1440)*60))) return;
      if (hilfe && jetzt+1000*(f.flugzeit+Math.max(x.vorlauf,c.saveVorlaufSekunden+15))>=gefahr[nach][0].ankunft) return;
      wahl.push({art,von,nach,zeit:f.flugzeit,kosten:f.tritium,daten:{modus:hinfracht?'transport':'stationieren',
        schiffe,zielSys,zielPos,...(hinfracht?{hinfracht}:{})}});
    };
    if (hilfe) {
      const w=gefahr[nach];
      if (!x.hilfe || !c.savefluege || c.strategie?.schutz!=='simulation' || !darf(bot,'flotte') ||
          !w || w.length!==1 || w[0].zweck!=='angriff' || eingang.some(f=>f.zweck==='stationieren') ||
          bot.state.hilfeBis?.[nach]>=w[0].ankunft || taktik.halten(bot,nach,w)) continue;
      const schiffe=Object.fromEntries(bot.api.angriffsTypen().map(k=>[k,abgabe(k)]).filter(([,n])=>n>0));
      if (Object.keys(schiffe).length && taktik.halten(bot,nach,w,schiffe)) pruefen('Verstärkung',schiffe);
      continue;
    }
    if (darf(bot,'flotte')) {
      const schiffe={};
      for (const e of soll) {
        if (e.planet!==nach || !(recycler.includes(e.key)?x.umzug:x.verlegen) ||
            !(bot.api.schiffDaten()[e.key]?.geschwindigkeit>0)) continue;
        const imFlug=eingang.filter(f=>f.zweck==='stationieren' || f.zweck.endsWith('-rueckflug'))
          .reduce((n,f)=>n+(f.schiffe?.[e.key] || 0),0);
        const n=Math.min(abgabe(e.key),minimum(nach,e.key)-(b.schiffe?.[e.key] || 0)-imFlug);
        if (n>0) schiffe[e.key]=n;
      }
      pruefen('Verlegung',schiffe);
    }
    if (!x.ausgleich || !darf(bot,'transport') || eingang.some(f=>f.zweck==='transport') ||
        (c.transport?.aktiv && (von===c.transport.ziel || c.transport.quellen.includes(von)))) continue;
    const frei=rs.map(k=>Math.floor(Math.max(0,Math.min(a.ressourcen[k]-r[k],(a.ressourcen[k]-b.ressourcen[k])/2))));
    for (const typ of ['riesenfrachter','grosser_frachter','frachtschiff']) {
      const kap=bot.api.ladekapazitaet({[typ]:1});
      const n=Math.min(a.schiffe?.[typ] || 0,c.transport?.frachter || 10,Math.ceil(frei.reduce((s,n)=>s+n,0)/kap));
      if (!n || !kap) continue;
      const schiffe={[typ]:n}, kosten=bot.api.transportKosten(schiffe,dist);
      let rest=kap*n;
      const fracht={};
      for (const i of [0,1,2]) {
        const menge=Math.min(rest,frei[i],i===2?Math.max(0,Math.floor(a.ressourcen.tritium-r.tritium-kosten.tritium)):Infinity);
        fracht[rs[i]]=menge;
        rest-=menge;
      }
      if (wirtschaft.summe(fracht)>=x.mindest && wirtschaft.summe(fracht)>kosten.tritium) pruefen('Ausgleich',schiffe,fracht);
    }
  }
  return wahl.sort((a,b)=>Number(!!a.daten.hinfracht)-Number(!!b.daten.hinfracht) ||
    (wirtschaft.summe(b.daten.hinfracht)-b.kosten)/b.zeit-(wirtschaft.summe(a.daten.hinfracht)-a.kosten)/a.zeit)[0];
}
async function tick(bot,melde,ziele,hilfe=false) {
  const c=bot.config, ich=bot.client.ich?.spielerId, w=plan(bot,ziele,hilfe);
  if (!ich || !w || !await bot._planetWechseln(w.von)) return false;
  if (bot.config!==c || bot.client.ich?.spielerId!==ich || bot._spieler()?.aktiverPlanet!==w.von) return false;
  const neu=plan(bot,ziele,hilfe);
  if (!neu || JSON.stringify(neu)!==JSON.stringify(w)) return false;
  const jetzt=bot.client.jetzt();
  bot.state.einsatzBis=jetzt+60000;
  if (hilfe) (bot.state.hilfeBis ||= {})[w.nach]=notfall.bedrohungen(bot.client,jetzt)[w.nach][0].ankunft;
  else bot.state.ausgleichBis=jetzt+c.plus.pause*60000;
  bot.store.saveBotState(bot.state);
  const r=await bot.client.befehl('transport',w.daten);
  melde(`${w.art} ${w.von} → ${w.nach}: ${r?.ok?'gestartet':r?.grund || 'nicht bestätigt'}`);
  return true;
}
async function routine(bot,melde,geliefert) {
  const c=bot.config, x=c.plus;
  if (!x || !(x.verlegen || x.ausgleich || x.hilfe || x.nachbau || x.umzug)) return false;
  if (x.hilfe && Object.keys(notfall.bedrohungen(bot.client,bot.client.jetzt())).length)
    return tick(bot,melde,[],true);
  const ziele=bedarf(bot);
  const w=bot.state.kiBedarf;
  if (w && c.angreifen && c.kiOperation && c.kiNachschub && !c.kiNurTest &&
      bot._kampfModus()==='ki' && w.ich===bot.client.ich?.spielerId && w.ende>bot.client.jetzt() &&
      x.orte.includes(w.planet) && !bot._aktiveRaids().some(r=>r.startPlanetKey===w.planet))
    ziele.push({planet:w.planet,key:'grosser_frachter',bis:w.bis});
  if (!geliefert && await tick(bot,melde,ziele)) return true;
  if (x.nachbau && ziele.length && bot.config===c) await wirtschaft.flotte(bot,melde,ziele);
  return false;
}
module.exports={bedarf,plan,routine};
