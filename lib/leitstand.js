'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const chronik=require('./chronik');
const strategie=require('./strategie');
const regeln=require('./module');
const notfall=require('./notfall');
const projekt=require('./projekt');
const fremd=require('./fremdfluege');
const {summe}=require('./wirtschaft');
const roh=['metall','kristall','tritium'];
const tag=86400000;
const datum=t=>new Date(t).setHours(0,0,0,0);
const sicherungen=k=>path.join(k.sStore.pfade.dir,'sicherungen');
function dateien(k) {
  const dir=sicherungen(k);
  return fs.existsSync(dir)?fs.readdirSync(dir).filter(x=>/^\d{4}-\d\d-\d\d\.json$/.test(x)).sort().reverse():[];
}
function wiederherstellen(k,datei,gruppe) {
  if (!dateien(k).includes(datei) || !Object.hasOwn(regeln.gruppen,gruppe)) return 'Sicherung oder Gruppe ungültig.';
  const alt=JSON.parse(fs.readFileSync(path.join(sicherungen(k),datei),'utf8')).config?.plus;
  if (!alt) return 'Keine Moduleinstellungen in der Sicherung.';
  const werte=Object.fromEntries(Object.keys(regeln.gruppen[gruppe]).map(key=>[key,alt[key]??regeln.standard[key]]));
  const fehler=regeln.pruefe(gruppe,werte,k.bot?._spieler()?.planeten);
  if (fehler) return fehler;
  const config={...k.config,plus:{...k.config.plus,...werte}};
  k.sStore.saveConfig(config);
  k.config=config;
  if (k.bot) k.bot.config={...k.bot.config,plus:config.plus};
}
let cpu=process.cpuUsage(),zeit=process.hrtime.bigint(),last=0;
function diagnose(k) {
  const jetzt=process.hrtime.bigint(), delta=Number(jetzt-zeit)/1000;
  if (delta>500000) {
    const d=process.cpuUsage(cpu);
    last=Math.round((d.user+d.system)*1000/delta/os.cpus().length)/10;
    cpu=process.cpuUsage();zeit=jetzt;
  }
  const hinweise=[], b=k.bot;
  if (!k.client.verbunden) hinweise.push('Spielverbindung fehlt – Sitzung prüfen.');
  else if (Date.now()-(k.letztesPaket || 0)>120000) hinweise.push('Seit zwei Minuten keine Spieldaten.');
  if (b && !b.gestoppt && !b.pausiert && Date.now()-(b.state.letzterLauf || Date.now())>Math.max(180000,b.config.intervallSekunden*3000))
    hinweise.push('Bot-Lauf überfällig – Wächter prüfen.');
  if (os.freemem()<536870912) hinweise.push('Weniger als 512 MB Arbeitsspeicher frei.');
  if (last>85) hinweise.push('Hohe CPU-Auslastung durch Nebula.');
  if (k.config.plus.discord && !require('./meldungen').webhook(k)) hinweise.push('Allgemeiner Discord-Webhook fehlt.');
  return {cpu:last,ram:Math.round(process.memoryUsage().rss/1048576),frei:Math.round(os.freemem()/1048576),
    laufzeit:Math.floor(process.uptime()),hinweise,dateien:dateien(k),gruppen:Object.keys(regeln.gruppen)};
}
function bilanz(k,g) {
  const jetzt=k.client.jetzt(), d=chronik.lade(k), heute=datum(jetzt);
  const v=chronik.vergleich(k,g);
  if (v.offline) return v;
  const gestern=new Date(heute);gestern.setDate(gestern.getDate()-1);
  const netto=(von,bis)=>d.ereignisse.reduce((n,e)=>e.zeit<von || e.zeit>=bis?n:
    n+(e.typ==='raid'?e.beute-e.verlust:e.typ==='start'?-(e.kosten || 0):e.typ==='bergung'?e.metall+e.kristall:0),0);
  return {...v,heute:netto(heute,jetzt+1),gestern:netto(+gestern,heute)};
}
function live(k,g) {
  const b=k.bot, sp=b._spieler(), d=chronik.lade(k), jetzt=k.client.jetzt(), werte=bilanz(k,g);
  const alt=d.punkte.filter(x=>x.zeit<=jetzt-tag).at(-1);
  const prognose=alt?.rang && werte.rang?Math.max(1,Math.round(werte.rang+(werte.rang-alt.rang)*tag/(jetzt-alt.zeit))):null;
  const tipps=[], orte=[], lager={metall:0,kristall:0,tritium:0};
  let wert=werte.wert || 0;
  for (const [pk,p] of Object.entries(sp.planeten)) {
    const e=g.energie(pk), rate=g.stundenProduktion(pk);
    if (e.verbrauch>e.erzeugung) tipps.push(`${p.name}: Energie fehlt, Kraftwerk prüfen.`);
    if (!p.bauauftrag && !p.schiffAuftrag) tipps.push(`${p.name}: Bauplatz und Werft frei.`);
    for (const key of roh) lager[key]+=p.ressourcen[key] || 0;
    for (const [key,l] of Object.entries(p.gebaeude || {})) {
      if (!Object.hasOwn(g.gebaeudeDaten(),key)) continue;
      for (let i=0;i<Math.min(l,100);i++) wert+=summe(g.gebaeudeKostenBei(key,pk,i));
    }
    wert+=chronik.wert(p.verteidigung,g.verteidigungDaten());
    orte.push({pk,name:p.name,rate,bau:p.bauauftrag?.key,werft:p.schiffAuftrag?.key,
      energie:e.erzeugung-e.verbrauch,schiffe:Object.values(p.schiffe || {}).reduce((a,n)=>a+n,0)});
  }
  for (const [key,l] of Object.entries(sp.forschung || {})) if (Object.hasOwn(g.forschungDaten(),key))
    for (let i=0;i<Math.min(l,100);i++) wert+=summe(g.projektForschung(key,sp.aktiverPlanet,i).kosten);
  if (werte.limit>werte.slots+strategie.reserve(b,'Kampf')) tipps.push(`${werte.limit-werte.slots} Flottenplätze frei, einschließlich Reserve.`);
  const fluege=b._eigeneFlotten().map(f=>({start:f.startPlanetKey,ziel:f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`,zweck:f.zweck,abflug:f.abflug,ankunft:f.ankunft}));
  const feinde=fremd(k.client), beobachtet=new Map();
  if (k.config.plus.rache) for (const e of d.ereignisse) if (e.typ==='alarm' && e.besitzer) {
    const x=beobachtet.get(e.besitzer) || {name:k.client.spielerNamen?.[e.besitzer] || e.besitzer,n:0,zeit:0};
    x.n++;x.zeit=Math.max(x.zeit,e.zeit);beobachtet.set(e.besitzer,x);
  }
  const jaeger=new Map();
  if (k.config.plus.jaeger) for (const f of k.jagd || []) {
    const x=jaeger.get(f.name) || {name:f.name,n:0,angriffe:0,heim:0,ankunft:0};
    x.n++;x.angriffe+=Number(f.zweck==='angriff');x.heim+=Number(f.rueckflug);x.ankunft=Math.max(x.ankunft,f.ankunft);
    jaeger.set(f.name,x);
  }
  const lage=strategie.lage(b), m=b.state.kiMission;
  const naechste=[m && `Spionagebericht / Simulation ${m.key}`,b.projektBedarf && `Material für ${b.projektBedarf.key}`,
    b.state.folge && `Welle ${b.state.folge.nummer}`,b.state.bergung?.length && 'Kampfbergung prüfen',
    `Nächster Lauf: ${b.gestoppt?'gestoppt':b.pausiert?'pausiert':new Date((b.state.letzterLauf || jetzt)+b.config.intervallSekunden*1000).toLocaleTimeString('de-DE')}`].filter(Boolean);
  return {werte,lager,wert:wert+summe(lager),prognose,orte,tipps,fluege,feinde,jaeger:[...jaeger.values()],beobachtet:[...beobachtet.values()],
    lage:lage?.text || strategie.profil(b.config.strategie),naechste,angriffe:Object.values(notfall.bedrohungen(k.client,jetzt)).flat(),
    entscheidungen:(b.state.entscheidungen || []).slice(-12).reverse()};
}
function wirtschaft(k,g) {
  const sp=k.bot._spieler(), plus=k.config.plus;
  const plan=Object.entries(sp.planeten).map(([pk,p])=>{
    const geb={...p.gebaeude}, reihe=[];
    for (let i=0;i<10;i++) {
      const optionen=roh.map(r=>{
        const key=r+'mine', l=geb[key] || 0, kosten=g.gebaeudeKostenBei(key,pk,l);
        const mehr=g.projektMehr(pk,geb,key);
        return {key,l,kosten,stunden:mehr>0?summe(kosten)/mehr:Infinity};
      }).sort((a,b)=>a.stunden-b.stunden);
      const x=optionen[0];geb[x.key]=x.l+1;
      let e=g.projektEnergie(pk,geb);
      while (e.verbrauch>e.erzeugung && (geb.kraftwerk || 0)<60) {
        geb.kraftwerk=(geb.kraftwerk || 0)+1;
        e=g.projektEnergie(pk,geb);
      }
      reihe.push({...x,kraft:geb.kraftwerk || 0,energie:e.erzeugung-e.verbrauch});
    }
    return {name:p.name,reihe};
  });
  return {plan,ziele:[plus.tagMetall,plus.tagKristall,plus.tagTritium],produktion:chronik.lade(k).produktion};
}
function kolonien(k,g,von) {
  const sp=k.bot._spieler(), start=Object.hasOwn(sp.planeten,von)?von:sp.aktiverPlanet;
  const frei=[];
  for (const [sys,s] of Object.entries(k.client.zustand.universum.systeme)) {
    if (!s.planeten) continue;
    for (let pos=1;pos<=12;pos++) {
      const p=s.planeten[pos];
      if (pos===4 || p?.besitzer || p?.bewohnbar===false) continue;
      const dist=g.dist(start,sys,pos);
      if (!(dist>0)) continue;
      const felder=p?.baufelder || Math.round(191.5+50*(1-Math.abs(6-pos)/6));
      frei.push({key:sys+':'+pos,dist,felder,geschaetzt:!p?.baufelder,energie:(6-pos)*2,tritium:(pos-6)*2,
        score:felder-dist*3});
    }
  }
  return {start,frei:frei.sort((a,b)=>b.score-a.score).slice(0,25),rollen:projekt.rollen};
}
module.exports={live,bilanz,diagnose,wiederherstellen,wirtschaft,kolonien};
