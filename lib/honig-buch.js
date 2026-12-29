'use strict';
const fs=require('node:fs');
const path=require('node:path');
const discord=require('./tf-discord');
const {ort,summe,standard,gueltig,schiffe,auswahl,muster}=require('./honig-plan');
const datei=b=>path.join(b.store.pfade.dir,'honig-discord.json');
const speichern=b=>b.store.saveBotState(b.state);
const konto=b=>b.state.honig?.ich===b.client.ich?.spielerId?b.state.honig:null;
const sichtbar=(b,h)=>h.config.modus!=='aus' && b.client.verbunden && b._spieler();
function einstellen(b,x) {
  const ich=b.client.ich?.spielerId, ps=b._spieler()?.planeten;
  if (!ich || !ps || !gueltig(x?.config,ps)) return 'Einstellungen und Lockplaneten prüfen.';
  const alt=konto(b), c=x.config;
  if ((alt?.flug || b.lockArbeit) && c.modus!=='aus') return 'Lockflug oder Befehl läuft. Erst Rückkehr abwarten.';
  if (x.version!==(alt?.version || 0)) return 'Einstellungen wurden geändert. Bitte neu laden.';
  if (['tarnen','falle'].includes(c.modus) && Object.keys(ps).length<2) return 'Ein zweiter eigener Planet ist für Leertransporte nötig.';
  if (c.modus==='falle' && c.liefern && !b.config.transport?.quellen?.length)
    return 'Zuerst Transportquellen freigeben.';
  const p=datei(b);
  if (x.url && !discord.gueltig(x.url)) return 'Ungültiger Discord-Link.';
  if (c.modus!=='aus' && c.discord && (x.loeschen || (!x.url && !fs.existsSync(p)))) return 'Eigenen Discord-Link eintragen.';
  if (x.loeschen) fs.rmSync(p,{force:true});
  else if (x.url) {
    fs.writeFileSync(p+'.tmp',JSON.stringify({ich,url:x.url}),{mode:0o600});
    fs.renameSync(p+'.tmp',p);
  }
  const h=alt || {ich,fluege:[],buch:[]};
  if (c.modus==='aus') {
    for (const f of h.fluege) if (!f.ende) f.ende='pausiert';
    delete h.flug; // Die natürliche Rückkehr eines leeren Transportes bleibt bestehen.
  }
  b.state.honig={...h,config:c,version:x.version+1};
  b.lockStatus=null;
  speichern(b);
}
function notiz(b,text,werte={},melden=false) {
  const h=konto(b);
  if (!h) return;
  h.buch.push({zeit:b.client.jetzt(),text,...werte});
  h.buch=h.buch.slice(-500);
  speichern(b);
  if (melden && h.config.discord) {
    try {
      const {ich,url}=JSON.parse(fs.readFileSync(datei(b),'utf8'));
      if (ich===h.ich && discord.gueltig(url))
        discord.sende(url,{allowed_mentions:{parse:[]},content:`**🪤 Honigtopf** · ${text}`}).catch(()=>{});
    } catch { /* Störungen am Meldekanal dürfen den Rückruf nicht aufhalten. */ }
  }
}
function wert(obj,daten) {
  return Object.entries(obj || {}).reduce((s,[k,n])=>s+n*summe(daten[k]?.kosten),0);
}
// KI-Sonden können zwischen zwei Paketen eintreffen. Für die Zuordnung zählt
// ausschließlich die Zielposition der Systemmeldung, nie ein freier Absendername.
function meldungen(h,sp,jetzt) {
  const neu=[];
  for (const m of sp.nachrichten || []) {
    if (m.typ!=='privat' || !m.id || m.kiSpionage!==true || !/^ki:.+/.test(m.spionVon) ||
        m.vonName!=='Planetare Überwachung' || m.titel!=='🔍 Wir wurden ausspioniert' ||
        !(m.zeit>jetzt-86400000 && m.zeit<=jetzt+1000)) continue;
    const ort=/hat uns auf .*?\((\d+),(\d+) · Pos (\d+)\) ausspioniert\./u.exec(m.text);
    if (!ort) continue;
    const pk=`sys_${ort[1]}_${ort[2]}:${ort[3]}`;
    if (!sp.planeten[pk] || !h.config.planeten.includes(pk) || h.fluege.some(f=>f.meldung===m.id)) continue;
    neu.push({pk,ki:m.spionVon,an:m.zeit,meldung:m.id});
  }
  for (const x of neu.sort((a,b)=>a.an-b.an)) {
    const f=h.fluege.filter(f=>!f.meldung && f.pk===x.pk && f.ki===x.ki && f.art==='spionage' &&
      x.an>=f.an-1000 && x.an<=f.an+5000).sort((a,b)=>Math.abs(a.an-x.an)-Math.abs(b.an-x.an))[0];
    if (f) {f.meldung=x.meldung;f.scan=x.an;f.ende='angekommen';}
    else h.fluege.push({...x,id:'meldung:'+x.meldung,art:'spionage',ende:'angekommen'});
    const s=h.flug;
    if (s?.pk===x.pk && !s.versucht && x.an>=s.start) s.letzte=Math.max(s.letzte,x.an);
  }
  return neu.length>0;
}
function beobachten(b) {
  const h=konto(b);
  if (!h || !sichtbar(b,h)) return;
  const jetzt=b.client.jetzt(), sp=b._spieler(), flotten=b.client.zustand.flotten;
  if (!Array.isArray(flotten)) return;
  const s=h.flug;
  if (s?.abflug && s.landung && jetzt>=s.landung-1000 &&
      !flotten.some(f=>f.id===s.id && f.besitzer===h.ich) &&
      Object.entries(s.schiffe).every(([k,n])=>sp.planeten[s.pk]?.schiffe?.[k]>=n)) {
    delete h.flug;
    notiz(b,'Rückkehr am Lockplaneten bestätigt');
  }
  const ids=new Set(), c=h.config;
  let neu=false;
  for (const f of flotten) {
    const pk=ort(f);
    if (!/^ki:.+/.test(f.besitzer) || !f.id || !['angriff','spionage'].includes(f.zweck) ||
        !c.planeten.includes(pk) || !sp.planeten[pk] || !Number.isFinite(f.abflug) ||
        !Number.isFinite(f.ankunft) || f.abflug>jetzt || f.ankunft<=jetzt) continue;
    const id=`${f.id}:${f.ankunft}`;
    ids.add(id);
    let e=h.fluege.find(x=>x.id===id);
    if (!e) {
      e={id,pk,ki:f.besitzer,art:f.zweck,ab:f.abflug,an:f.ankunft,erst:jetzt};
      h.fluege.push(e);
      if (f.zweck==='angriff') notiz(b,'KI-Angriff erkannt · Einschlag '+new Date(f.ankunft).toLocaleTimeString('de-DE'),{},true);
      neu=true;
    }
    if (e.ende) {delete e.ende;neu=true;}
    e.gesehen=jetzt;
  }
  for (const e of h.fluege) {
    if (!e.ende && !ids.has(e.id)) {
      const p=sp.planeten[e.pk];
      e.ende=jetzt<e.an-1000?'verschwunden':
        !p || jetzt-e.gesehen>10000 || jetzt<e.an?'unklar':'angekommen';
      if (p && e.ende==='angekommen' && e.art==='spionage') {
        e.lager=Math.floor(summe(p.ressourcen));
        e.leer=!summe(schiffe(b,p));
      }
      neu=true;
    }
    if (e.art!=='angriff' || e.bericht || e.an>jetzt || e.an<jetzt-60000) continue;
    const berichte=(sp.nachrichten || []).filter(m=>m.typ==='kampf' && (m.rolle==='verteidiger' || m.eigenerAngriff===false) &&
      ort(m)===e.pk && (m.angreiferBesitzer || m.zielBesitzer)===e.ki && m.zeit>=e.an-1000 && m.zeit<=e.an+10000);
    if (berichte.length!==1 || h.fluege.some(x=>x!==e && x.art==='angriff' && x.ki===e.ki && x.pk===e.pk && Math.abs(e.an-x.an)<11000)) continue;
    const m=berichte[0];
    e.bericht=true;e.sieg=m.sieger==='verteidiger';e.ende='angekommen';
    e.vernichtet=e.sieg && !!m.angreiferUeberlebt && !summe(m.angreiferUeberlebt);
    const verlust=wert(m.verlusteVerteidigerSchiffe,b.api.schiffDaten())+wert(m.verlusteVerteidigerDef,b.api.verteidigungDaten())+summe(m.beute);
    notiz(b,`${e.sieg?'Verteidigung erfolgreich':'Verteidigung ohne Sieg'} · Verlust vor Wiederaufbau ${verlust.toLocaleString('de-DE')}`,
      {verlust,zerstoert:summe(m.verlusteAngreifer)},true);
    neu=true;
  }
  for (const f of b._eigeneFlotten()) {
    if (f.zweck!=='recyclen-rueckflug' || !f.fracht || !f.id) continue;
    const x=h.buch.find(e=>e.bergung && !e.erfasst && e.pk===f.startPlanetKey && e.start===ort(f) &&
      Math.abs(e.an-f.abflug)<5000 && (!e.id || e.id===f.id) && e.menge===summe(f.schiffe));
    if (!x || h.buch.some(e=>e.rueck===f.id)) continue;
    x.erfasst=true;
    const menge=summe(f.fracht);
    notiz(b,`Recycler auf Rückflug · ${menge.toLocaleString('de-DE')} geborgen`,{geborgen:menge,rueck:f.id},true);
  }
  if (meldungen(h,sp,jetzt)) neu=true;
  if (neu) {h.fluege=h.fluege.sort((a,b)=>a.an-b.an).slice(-1500);speichern(b);}
}
function statistik(h,jetzt) {
  const fertig=h.fluege.filter(f=>f.ende==='angekommen');
  const perioden=[1,7,30,0].map(tage=>{
    const ab=tage?jetzt-tage*86400000:0, fluege=fertig.filter(f=>f.an>=ab);
    const total=k=>h.buch.reduce((n,x)=>n+(x.zeit>=ab?x[k]||0:0),0);
    const kosten=total('kosten'),verlust=total('verlust'),geborgen=total('geborgen');
    return {tage,sonden:fluege.filter(f=>f.art==='spionage').length,leer:fluege.filter(f=>f.leer).length,
      angriffe:fluege.filter(f=>f.art==='angriff').length,siege:fluege.filter(f=>f.sieg).length,
      komplett:fluege.filter(f=>f.vernichtet).length,zerstoert:total('zerstoert'),kosten,verlust,geborgen,netto:geborgen-verlust-kosten};
  });
  const gruppen=[0,1e7,25e6,5e7,1e8].map(min=>({min,n:0,folgen:0}));
  const scans=fertig.filter(e=>e.art==='spionage' && Number.isFinite(e.lager));
  const folge=new Set();
  for (const a of fertig.filter(f=>f.art==='angriff')) {
    const s=scans.filter(s=>s.pk===a.pk && s.ki===a.ki && s.an<=a.ab && s.an>a.ab-1800000).sort((a,b)=>b.an-a.an)[0];
    if (s) folge.add(s.id);
  }
  for (const s of scans) {
    if (s.an>jetzt-1800000) continue;
    const g=gruppen.findLast(x=>x.min<=s.lager);
    if (g) {g.n++;if (folge.has(s.id)) g.folgen++;}
  }
  const empfehlung=gruppen.filter(g=>g.n>=10 && g.folgen>0).sort((a,b)=>b.folgen/b.n-a.folgen/a.n || a.min-b.min)[0];
  return {perioden,gruppen,empfehlung};
}
function status(b) {
  const h=konto(b) || {config:standard,fluege:[],buch:[]}, jetzt=b.client.jetzt();
  const ps=b._spieler().planeten, aus=auswahl(b,h.config), pk=h.flug?.pk || aus.pk;
  const profile=new Map();
  for (const f of h.fluege) {
    const key=f.pk+'/'+f.ki;
    if (!profile.has(key)) profile.set(key,muster(h,f.ki,f.pk));
  }
  const f=h.flug;
  const block=h.config.modus==='aus'?'Ausgeschaltet':b.gestoppt || b.pausiert?'Bot inaktiv · nur Beobachtung':
    h.config.modus==='lernen'?'Lernbetrieb · keine Flugbefehle':
    !b.config.savefluege || b.config.kiNurTest?'Flüge gesperrt · Notfallschutz und Testmodus prüfen':'';
  const schiff=ps[pk]?.schiffe || {};
  const kapazitaet=pk?b.api.ladekapazitaet({recycler:schiff.recycler || 0,megarecycler:schiff.megarecycler || 0}):0;
  return {config:h.config,version:h.version || 0,hook:fs.existsSync(datei(b)),jetzt,block,kapazitaet,
    orte:Object.entries(ps).map(([key,p])=>({key,name:p.name})),pk,anteil:aus.anteil,lager:ps[pk]?.ressourcen,
    aktiv:!b.gestoppt && !b.pausiert,stand:b.lockStatus,flug:f?{start:f.start,rueckruf:f.rueckruf,landung:f.landung,phase:f.phase}:null,
    profile:[...profile.values()],fluege:h.fluege.slice(-30).reverse(),
    buch:h.buch.slice(-25).reverse(),...statistik(h,jetzt)};
}
module.exports={einstellen,status,konto,notiz,speichern,beobachten,wert};
