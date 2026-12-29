'use strict';
const ort=f=>f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
const summe=obj=>Object.values(obj || {}).reduce((s,n)=>s+(Number(n)||0),0);
const rohstoffe=['metall','kristall','tritium'];
const standard={
  modus:'aus',planeten:[],wahl:'fest',anteil:90,tempo:'adaptiv',vorlauf:10,nachlauf:3,
  reserve:5,treibstoff:5000,verlust:0,vernichtung:95,schwach:0,
  bergung:false,extra:15,tfNachlauf:3,hilfe:false,aufklaerung:false,
  liefern:false,schuetzen:false,metall:0,kristall:0,tritium:0,discord:false
};
const grenzen={anteil:[1,100],vorlauf:[5,60],nachlauf:[2,30],reserve:[5,60],
  treibstoff:[0,1e12],verlust:[0,10],vernichtung:[0,100],schwach:[0,1000],
  extra:[0,100],tfNachlauf:[3,60],metall:[0,1e12],kristall:[0,1e12],tritium:[0,1e12]};
function gueltig(c,ps) {
  return c && Object.keys(c).length===Object.keys(standard).length &&
    Object.entries(standard).every(([k,v])=>typeof c[k]===typeof v) &&
    ['aus','lernen','tarnen','falle'].includes(c.modus) &&
    ['fest','auto','hybrid'].includes(c.wahl) && ['adaptiv','sicher','praezise','extrem'].includes(c.tempo) &&
    Array.isArray(c.planeten) && (c.modus==='aus' || c.planeten.length>0) &&
    new Set(c.planeten).size===c.planeten.length &&
    c.planeten.every(p=>typeof p==='string' && Object.hasOwn(ps,p)) &&
    Object.entries(grenzen).every(([k,[min,max]])=>Number.isSafeInteger(c[k]) && c[k]>=min && c[k]<=max);
}
function schiffe(bot,p) {
  const daten=bot.api.schiffDaten();
  return Object.fromEntries(Object.entries(p.schiffe || {}).filter(([k,n])=>n>0 && daten[k]?.geschwindigkeit>0));
}
function auswahl(bot,c) {
  const ps=bot._spieler().planeten, typen=bot.api.angriffsTypen(), daten=bot.api.schiffDaten();
  const wert=s=>typen.reduce((w,k)=>w+(s?.[k]||0)*(summe(daten[k]?.kosten)||1),0);
  const werte=Object.entries(ps).map(([pk,p])=>({pk,wert:wert(p.schiffe)})).sort((a,b)=>b.wert-a.wert);
  const gesamt=werte.reduce((s,p)=>s+p.wert,0)+bot._eigeneFlotten().reduce((s,f)=>s+wert(f.schiffe),0);
  const ziel=c.wahl==='fest'?werte.find(p=>p.pk===c.planeten[0]):werte.find(p=>c.planeten.includes(p.pk));
  const anteil=gesamt?100*(ziel?.wert || 0)/gesamt:0;
  return {pk:ziel?.pk,anteil,bereit:!!ziel?.wert && (c.wahl==='auto' || anteil>=c.anteil)};
}
function quantil(liste,q) {
  return [...liste].sort((a,b)=>a-b)[Math.max(0,Math.ceil(q*liste.length)-1)];
}
// Nur abgeschlossene Angriffe mit während des Anflugs beobachteten Sonden.
function muster(h,ki,pk) {
  const daten=h.fluege.filter(f=>f.ki===ki && f.pk===pk && f.ende==='angekommen');
  const sonden=daten.filter(f=>f.art==='spionage');
  const abstand=[], takt=[];
  let siege=0,angriffe=0;
  for (const a of daten.filter(f=>f.art==='angriff')) {
    angriffe++;
    if (a.sieg) siege++;
    const zeiten=sonden.map(s=>s.scan || s.an).filter(t=>t>=a.ab && t<=a.an).sort((a,b)=>a-b);
    if (zeiten.length) abstand.push(a.an-zeiten.at(-1));
    for (let i=1;i<zeiten.length;i++) if (zeiten[i]>zeiten[i-1]) takt.push(zeiten[i]-zeiten[i-1]);
  }
  return {ki,pk,angriffe,siege,sonden:sonden.length,n:abstand.length,spaet:quantil(abstand,.1),takt:quantil(takt,.5)};
}
function fenster(c,jetzt,abflug,sonden,angriff,profil={},verzug=500) {
  const puffer=Math.max(1000,Math.ceil(verzug)+500);
  const letzte=Math.max(0,...sonden.map(f=>f.ankunft));
  if (!angriff) {
    const rueckruf=Math.max(jetzt,letzte+c.nachlauf*1000);
    return {rueckruf,landung:2*rueckruf-abflug,letzte};
  }
  const an=angriff.ankunft;
  const min=c.reserve*1000+2*puffer;
  let ziel={sicher:30000,praezise:10000,extrem:3000,adaptiv:15000}[c.tempo];
  if (c.tempo==='adaptiv' && profil.n>=3) {
    ziel=Math.min(15000,profil.spaet-c.nachlauf*1000);
    // Eine vermutete weitere Sonde darf nur die Tarnung verlängern.
    if (profil.takt && letzte && letzte<an) {
      const rest=(an-letzte)%profil.takt;
      ziel=Math.min(ziel,rest-c.nachlauf*1000);
    }
  }
  const nachScan=letzte+c.nachlauf*1000;
  const landung=Math.max(nachScan,an-Math.max(min,ziel));
  const rueckruf=Math.floor((abflug+landung)/2);
  if (landung>an-min || 2*Math.max(jetzt,rueckruf)-abflug+2*verzug>an-c.reserve*1000)
    return {fehler:'Kein sicheres Zeitfenster nach der letzten Sonde',letzte};
  return {rueckruf,landung,letzte,reserve:an-landung};
}
function route(bot,pk,flotte,bis) {
  const c=bot.state.honig.config, ps=bot._spieler().planeten;
  const jetzt=bot.client.jetzt(), zeit=bot._ztpStatus();
  const reserve=Math.max(c.treibstoff,bot.config.kiReserve || 0);
  let beste;
  for (const ziel of Object.keys(ps)) {
    if (pk===ziel || bot.client.zustand.flotten.some(f=>ort(f)===ziel && f.zweck==='angriff' && f.ankunft>jetzt)) continue;
    const [zielSys,pos]=ziel.split(':'),zielPos=+pos;
    const besitzer=bot.client.zustand.universum?.systeme?.[zielSys]?.planeten?.[zielPos]?.besitzer;
    if (besitzer && besitzer!==bot.client.ich.spielerId) continue;
    const dist=bot.api.dist(pk,zielSys,zielPos);
    if (!(dist>0)) continue;
    for (let tempo=10;tempo<=100;tempo+=10) {
      const f=bot.api.transportKosten(flotte,dist,tempo);
      if (!(f.flugzeit>0 && f.flugzeit<=Math.min(9000,bot.config.maxFlugzeitSekunden) &&
        f.tritium>=0 && f.tritium+reserve<=ps[pk].ressourcen.tritium &&
        jetzt+f.flugzeit*1000>bis+5000)) continue;
      if (zeit.aktiv && 2*f.flugzeit+60>=Math.min(zeit.minBisEnde,
        zeit.sStart===zeit.sEnde?Infinity:(zeit.sStart-zeit.minuten+1440)%1440)*60) continue;
      if (!beste || f.tritium<beste.tritium || (f.tritium===beste.tritium && f.flugzeit<beste.flugzeit))
        beste={ziel,zielSys,zielPos,tempo,...f};
    }
  }
  return beste;
}
// Ausschließlich der quittierte, neue, leere Hintransport darf umkehren.
function passt(s,f) {
  return !!(s?.bestaetigt && f?.id && f.besitzer===s.ich && f.zweck==='transport' &&
    !f.istWurmloch && !f.sammel && !f.rueckfrachtMax && !summe(f.fracht) && !summe(f.rueckfracht) &&
    f.startPlanetKey===s.pk && ort(f)===s.ziel && f.geschwindigkeitsProzent===s.tempo &&
    f.abflug>=s.start-1000 && f.abflug<=s.bestaetigt+1000 &&
    Math.abs(f.ankunft-f.abflug-s.dauer)<2 && !s.vorher.includes(f.id) &&
    (!s.id || f.id===s.id) && Object.entries(s.schiffe).every(([k,n])=>f.schiffe?.[k]===n) &&
    Object.keys(f.schiffe || {}).every(k=>!f.schiffe[k] || s.schiffe[k]===f.schiffe[k]));
}
module.exports={ort,summe,rohstoffe,standard,gueltig,schiffe,auswahl,muster,fenster,route,passt,quantil};
