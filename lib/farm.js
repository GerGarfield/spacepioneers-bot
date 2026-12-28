'use strict';
const fs=require('node:fs');
const path=require('node:path');
const spieler=require('./spielerziele');
const chronik=require('./chronik');
const meldungen=require('./meldungen');
const minute=60000;

// Nur vollständige Universumsstände vergleichen. Fehlende Statusangaben sind kein Aktivitätsnachweis.
function beobachten(k,zeit=Date.now()) {
  const c=k.client, ich=c.ich?.spielerId;
  if (!ich || !c.zustand?.spieler?.[ich]?.planeten || !Object.keys(c.zustand.universum?.systeme || {}).length) return;
  const datei=path.join(k.sStore.pfade.dir,'beobachtung.json');
  if (!k.beobachtung && fs.existsSync(datei)) k.beobachtung=JSON.parse(fs.readFileSync(datei,'utf8'));
  const alt=k.beobachtung?.ich===ich?k.beobachtung:null;
  const orte={}, namen={}, ruhend=new Set(), aktiv=new Set();
  for (const p of spieler.liste(c)) {
    const id=p.besitzer, [sys,pos]=p.key.split(':');
    orte[p.key]=id;
    namen[id]=p.name;
    const pl=c.zustand.universum.systeme[sys].planeten[pos], meta=c.spielerMeta?.[id];
    if (p.inaktiv) ruhend.add(id);
    else if (!meta?.urlaub && !pl.urlaub && !pl.urlaubsmodus &&
      (pl.inaktiv===false || meta?.aktivBestaetigt)) aktiv.add(id);
  }
  if (!Object.keys(orte).length) return;
  const seit={}, neu=[], ereignis=(art,id,key,vorher)=>neu.push({zeit,art,name:namen[id] || alt.namen[id],key,vorher});
  for (const id of Object.keys(namen)) {
    const bisher=alt?.seit[id];
    if (ruhend.has(id)) {
      seit[id]=bisher || zeit;
      if (alt && !bisher) ereignis('Inaktiv erkannt',id);
    } else if (bisher && aktiv.has(id)) ereignis('Wieder aktiv',id);
    else if (bisher) seit[id]=bisher;
  }
  if (alt) for (const key of new Set([...Object.keys(alt.orte),...Object.keys(orte)])) {
    const a=alt.orte[key], b=orte[key];
    if (a!==b) ereignis(!a?'Neue Kolonie':!b?'Planet weggefallen':'Besitzerwechsel',b || a,key,a && b?alt.namen[a]:undefined);
  }
  if (alt && !neu.length && JSON.stringify(namen)===JSON.stringify(alt.namen)) return;
  const d={ich,orte,namen,seit,liste:[...neu,...(alt?.liste || [])].slice(0,200)};
  fs.writeFileSync(datei+'.tmp',JSON.stringify(d));
  fs.renameSync(datei+'.tmp',datei);
  k.beobachtung=d;
  const status=neu.filter(e=>!e.key);
  if (status.length) meldungen.ereignis(k,'farmMeldung',status.slice(0,10).map(e=>`${e.name}: ${e.art}`).join(' · '));
}

function analyse(bot,jetzt) {
  const daten=bot.chronik || {ereignisse:[]};
  const ziele=new Map(chronik.auswertung(daten,jetzt).ziele.map(z=>[z.key,z]));
  const raids=new Map();
  for (const e of daten.ereignisse) {
    if (e.typ!=='raid' || ziele.get(e.key)?.besitzer!==e.besitzer) continue;
    if (!raids.has(e.key)) raids.set(e.key,[]);
    raids.get(e.key).push(e);
  }
  const c=bot.config, plus=c.plus;
  return (key,id)=>{
    const z=ziele.get(key)?.besitzer===id?ziele.get(key):null;
    const historie=z?(raids.get(key) || []).sort((a,b)=>b.zeit-a.zeit):[];
    const proStunde=stundenwert(historie);
    const ab=z?.rate>0 && z.lager<c.inaktivMinimum?
      Math.ceil(z.scan+(c.inaktivMinimum-z.lager)/z.rate):0;
    const sperre=bot.state.farmRisiko?.[key], letzter=historie[0];
    const risiko=Math.max(sperre?.id===id?sperre.zeit:0,
      letzter && (!letzter.sieg || letzter.netto<=0)?letzter.zeit:0);
    const bis=risiko && plus.farmPause?risiko+plus.farmPause*minute:0;
    const pause=(bot.state.gespaht[key] || 0)+c.kiScanMin*minute;
    const fruehestens=Math.max(pause,plus.farmAktiv?bis:0,
      plus.farmAktiv && plus.farmWarten && ab?Math.min(ab,z.scan+86400000):0);
    return {historie,proStunde,ab,bis,fruehestens,lager:z?.lager,scan:z?.scan,mittel:z?.score || 0};
  };
}
function stundenwert(historie) {
  const voll=historie.filter(e=>e.dauer>0 && Number.isFinite(e.kosten) && Number.isFinite(e.netto));
  if (!voll.length) return null;
  return Math.round(voll.reduce((n,e)=>n+e.netto,0)*3600000/voll.reduce((n,e)=>n+e.dauer,0));
}

function profil(k,g,start) {
  const bot=k.bot, sp=bot._spieler(), c=bot.config, jetzt=k.client.jetzt();
  const orte=Object.entries(sp.planeten).map(([key,p])=>({key,name:p.name}));
  const von=orte.find(p=>p.key===start)?.key || sp.aktiverPlanet || orte[0]?.key;
  const bewerten=analyse(bot,jetzt), reports=new Map();
  for (const b of k.berichte.hole('spionage',500)) {
    const id=`${b.zielSys}:${b.zielPos}/${b.zielBesitzer}`;
    if (!reports.has(id) || reports.get(id).zeit<b.zeit) reports.set(id,b);
  }
  const freigaben=new Map(c.inaktiveZiele.map(z=>[z.key,z.besitzer]));
  const daten=k.beobachtung?.ich===k.client.ich.spielerId?k.beobachtung:null;
  const ziele=spieler.liste(k.client).map(p=>{
    const [sys,pos]=p.key.split(':'), dist=g.dist(von,sys,+pos);
    const b=reports.get(`${p.key}/${p.besitzer}`);
    const r=bewerten(p.key,p.besitzer);
    return {...p,...r,seit:p.inaktiv?daten?.seit[p.besitzer]:null,freigabe:freigaben.get(p.key)===p.besitzer,
      dist,sek:g.sondenKosten(c.sondenProZiel,dist).flugzeit,
      bericht:b?{zeit:b.zeit,lager:b.bericht?.sichtbar?.ressourcen===false?null:b.bericht?.ressourcen,
        flotte:b.bericht?.sichtbar?.flotte===false?null:b.bericht?.flotte,
        abwehr:b.bericht?.sichtbar?.verteidigung===false?null:b.bericht?.verteidigung}:null};
  });
  const gruppen=new Map();
  for (const p of ziele) {
    if (!p.historie.length) continue;
    if (!gruppen.has(p.besitzer)) gruppen.set(p.besitzer,{name:p.name,kaempfe:[]});
    gruppen.get(p.besitzer).kaempfe.push(...p.historie);
  }
  const ranking=[...gruppen.values()].map(({name,kaempfe})=>({name,anzahl:kaempfe.length,
    siege:kaempfe.filter(e=>e.sieg).length,proStunde:stundenwert(kaempfe)}))
    .sort((a,b)=>(b.proStunde??-Infinity)-(a.proStunde??-Infinity));
  for (const p of ziele) if (p.freigabe) freigaben.delete(p.key);
  for (const [key,besitzer] of freigaben) ziele.push({key,besitzer,name:'Besitzer nicht mehr bestätigt',
    inaktiv:false,freigabe:true,historie:[],veraltet:true});
  return {orte,von,ziele,wechsel:daten?.liste || [],minimum:c.inaktivMinimum,modus:bot._kampfModus(),
    ranking,test:c.kiNurTest,angriffe:c.angreifen,bergung:!!c.strategie?.recycling,
    auftrag:bot.farmSonde?.bis>jetzt?bot.farmSonde.key:null};
}
module.exports={beobachten,analyse,profil};
