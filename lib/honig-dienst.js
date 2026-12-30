'use strict';
const {ort,summe,rohstoffe}=require('./honig-plan');
const {notiz,speichern}=require('./honig-buch');
const {reserve,darf}=require('./strategie');
const {bedrohungen}=require('./notfall');
const plan=require('./angriffsplan');
const transport=require('./transport');
const recycling=require('./recycling');

function ziel(key) {
  const [zielSys,pos]=key.split(':');
  return {zielSys,zielPos:+pos};
}
function dauer(b,sek) {
  const z=b._ztpStatus();
  return sek>0 && sek<=Math.min(9000,b.config.maxFlugzeitSekunden) &&
    (!z.aktiv || 2*sek+60<Math.min(z.minBisEnde,z.sStart===z.sEnde?Infinity:(z.sStart-z.minuten+1440)%1440)*60);
}
function hilfe(b,h,pk,a,sim,kampf) {
  const c=b.config,x=c.plus, sp=b._spieler(), jetzt=b.client.jetzt();
  if (!a || sim?.ok || a.ankunft-jetzt<30000 || h.hilfe===a.id) return;
  const gefahren=bedrohungen(b.client,jetzt), eigen=b._eigeneFlotten();
  if (h.config.aufklaerung && !sim?.siege && c.spionage && a.startPlanetKey &&
      b._sondenplatz(sp) && jetzt-(b.state.gespaht[a.startPlanetKey] || 0)>=c.kiScanMin*60000 &&
      !eigen.some(f=>f.zweck==='spionage' && ort(f)===a.startPlanetKey)) {
    const z=ziel(a.startPlanetKey), sonden=c.sondenProZiel;
    const pl=b.client.zustand.universum?.systeme?.[z.zielSys]?.planeten?.[z.zielPos];
    if (pl?.besitzer===a.besitzer && !pl.urlaub && !pl.urlaubsmodus && Number.isSafeInteger(sonden) && sonden>0) {
      for (const q of plan.reifeEintraege(b.kontoId)) {
        const p=sp.planeten[q.planetKey], dist=b.api.dist(q.planetKey,z.zielSys,z.zielPos);
        if (!p || gefahren[q.planetKey] || !(p.schiffe?.spionagesonde>=sonden && dist>0 && dist<=q.umkreis)) continue;
        const f=b.api.sondenKosten(sonden,dist);
        if (dauer(b,f.flugzeit) && f.tritium+c.kiReserve<=p.ressourcen.tritium && jetzt+f.flugzeit*1000+10000<a.ankunft)
          return {start:q.planetKey,typ:'spionage',daten:{...z,sonden},kosten:f.tritium,key:a.startPlanetKey,text:'Defensive Aufklärung'};
      }
    }
  }
  if (!h.config.hilfe || !x?.hilfe || !darf(b,'flotte') || !x.orte.includes(pk) ||
      eigen.some(f=>f.zweck==='stationieren' && ort(f)===pk)) return;
  for (const start of x.orte) {
    const p=sp.planeten[start], z=ziel(pk);
    if (!p || gefahren[start] || h.config.planeten.includes(start)) continue;
    const schiffe={};
    for (const k of b.api.angriffsTypen()) {
      const n=p.schiffe?.[k] || 0;
      const min=Math.max(0,...c.strategie.wuensche.filter(e=>e.planet===start && e.key===k).map(e=>e.bis));
      const frei=Math.min(n-min,Math.floor(n*x.abgabe/100));
      if (frei>0) schiffe[k]=frei;
    }
    if (!summe(schiffe)) continue;
    const f=b.api.flugzeit(schiffe,b.api.dist(start,z.zielSys,z.zielPos),100,false,'stationieren');
    if (dauer(b,f.flugzeit) && f.tritium+Math.max(c.kiReserve,x.tritium)<=p.ressourcen.tritium &&
        jetzt+(f.flugzeit+Math.max(x.vorlauf,c.saveVorlaufSekunden+15))*1000<a.ankunft && kampf(b,pk,a,schiffe).ok)
      return {start,typ:'transport',daten:{...z,modus:'stationieren',schiffe},kosten:f.tritium,hilfe:a.id,text:'Verstärkung'};
  }
}
function bergung(b,h,pk,a,sim) {
  const c=b.config,t=c.tf,jetzt=b.client.jetzt(), eigen=b._eigeneFlotten();
  if (!h.config.bergung || !t || !recycling.gueltig(c,b._spieler().planeten) ||
      !darf(b,'recycling') || b.state.tfWarteBis>jetzt || b.state.tfSperren?.[pk]>jetzt ||
      eigen.some(f=>f.zweck==='recyclen' && ort(f)===pk) ||
      eigen.filter(f=>f.zweck.startsWith('recyclen')).length>=t.parallel ||
      b._aktiveRaids().some(r=>ort(r)===pk)) return;
  let menge,zeit;
  if (a) {
    if (!sim?.ok || !sim.tf || h.vorab===a.id) return;
    menge=sim.tf;zeit=a.ankunft+h.config.tfNachlauf*1000;
  } else {
    const e=h.fluege.findLast(e=>e.pk===pk && e.sieg && e.an>jetzt-3600000);
    const tf=b.client.zustand.universum?.truemmerfelder?.[pk];
    if (!e || !tf || !(b.client.tfStand>Date.now()-300000 && b.client.tfStand+b.client.zeitversatz>=e.an)) return;
    const {metall,kristall}=b.api.tfSicht(tf);
    menge=metall+kristall;
  }
  if (!(menge>=t.minimum)) return;
  const z=ziel(pk), optionen=[];
  for (const [start,p] of Object.entries(b._spieler().planeten)) {
    if ((!t.alle && !t.starts.includes(start)) || (a && start===pk)) continue;
    const dist=b.api.dist(start,z.zielSys,z.zielPos);
    if (!(dist>=0) || (t.radius && dist>t.radius)) continue;
    for (const typ of ['megarecycler','recycler']) {
      if (t.typ!=='auto' && t.typ!==typ) continue;
      const kap=b.api.ladekapazitaet({[typ]:1});
      const n=Math.min(p.schiffe?.[typ] || 0,c.recyclerAnzahl,Math.ceil(menge*(1+h.config.extra/100)/kap));
      if (!n || !(kap>0)) continue;
      const schiffe={[typ]:n},f=b.api.flugzeit(schiffe,dist,100,true,'recyclen');
      if (!dauer(b,f.flugzeit) || f.flugzeit>c.recyclerMaxMinuten*60 ||
          !(f.tritium+Math.max(t.reserve,h.config.treibstoff)<=p.ressourcen.tritium) ||
          Math.min(menge,n*kap)-f.tritium<t.netto) continue;
      const an=jetzt+f.flugzeit*1000;
      if (zeit && (an<zeit || an>zeit+3000)) continue;
      optionen.push({start,typ:'recyclen',daten:{...z,schiffe},kosten:f.tritium,kap:n*kap,
        sek:f.flugzeit,vorab:a?.id,text:'TF-Bergung'});
    }
  }
  return optionen.sort((a,b)=>Math.min(menge,b.kap)-Math.min(menge,a.kap) || a.sek-b.sek)[0];
}
function koeder(b,h,pk) {
  const c=b.config.transport, ps=b._spieler().planeten;
  if (!h.config.liefern || !c?.aktiv || !darf(b,'transport') ||
      b._eigeneFlotten().some(f=>ort(f)===pk && f.zweck==='transport')) return;
  const fehlt=Object.fromEntries(rohstoffe.map(k=>[k,Math.max(0,Math.floor(h.config[k]-ps[pk].ressourcen[k]))]));
  if (!summe(fehlt)) return;
  const cfg={...c,ziel:pk,quellen:c.quellen.filter(q=>q!==pk && !h.config.planeten.includes(q))};
  for (const start of cfg.quellen) {
    const daten=transport.plan(b,cfg,start,{}, {config:b.config,projekt:b.state.projekt,auftrag:{key:'koeder',fehlt}});
    if (!daten) continue;
    const f=b.api.transportKosten(daten.schiffe,b.api.dist(start,daten.zielSys,daten.zielPos));
    if (dauer(b,f.flugzeit)) return {start,typ:'transport',daten,kosten:f.tritium,text:'Köderlieferung'};
  }
}
async function tick(b,h,pk,l,sim,aktiv,kampf) {
  const jetzt=b.client.jetzt();
  if (l.unsicher || l.sonden.some(f=>f.ankunft-jetzt<(h.config.vorlauf+20)*1000) ||
      h.dienstBis>jetzt || b._aktiveRaids().length) return;
  function wahl() {
    const gefahr=bedrohungen(b.client,b.client.jetzt());
    if (Object.keys(gefahr).some(key=>key!==pk) || (gefahr[pk] || []).some(f=>f.id!==l.angriff?.id) ||
        (l.angriff && !gefahr[pk]?.some(f=>f.id===l.angriff.id))) return;
    const slots=b._freieFlottenplaetze(b._spieler());
    if (slots>reserve(b,'Recycling')) {
      const r=bergung(b,h,pk,l.angriff,sim);
      if (r) return r;
    }
    if (slots<=reserve(b,'Transport')) return;
    if (l.angriff) return hilfe(b,h,pk,l.angriff,sim,kampf);
    return koeder(b,h,pk);
  }
  const w=wahl();
  if (!w || !await b._planetWechseln(w.start) || !aktiv() || b._spieler().aktiverPlanet!==w.start ||
      JSON.stringify(w)!==JSON.stringify(wahl())) return;
  const zeit=b.client.jetzt();
  h.dienstBis=zeit+15000;
  if (w.typ==='recyclen') {
    h.vorab=w.vorab;
    b.state.tfWarteBis=h.dienstBis;
    (b.state.tfSperren ||= {})[pk]=zeit+w.sek*1000+b.config.tf.pause*60000;
  } else if (w.typ==='spionage') b.state.gespaht[w.key]=zeit;
  else if (w.hilfe) h.hilfe=w.hilfe;
  else (b.state.transporte ||= {})[w.start]=zeit;
  speichern(b);
  const r=await b.spielClient.befehl(w.typ,w.daten);
  const e=r?.ok?{kosten:w.kosten}:{};
  if (r?.ok && w.typ==='recyclen') Object.assign(e,{bergung:true,pk,start:w.start,an:zeit+w.sek*1000,
    menge:summe(w.daten.schiffe),id:r.flotteId});
  notiz(b,w.text+(r?.ok?' gestartet':' nicht bestätigt'),e,true);
}
module.exports={tick};
