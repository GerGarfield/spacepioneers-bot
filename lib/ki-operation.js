'use strict';
const strategie=require('./strategie');
const notfall=require('./notfall');
const {frachter,simulation}=require('./flotten-empfehlung');
const {ort,summe}=require('./honig-plan');
const anzahl=s=>frachter.reduce((n,k)=>n+(s?.[k]||0),0);
const kosten=(s,g)=>Object.entries(s||{}).reduce((n,[k,v])=>n+v*summe(g.schiffDaten()[k]?.kosten),0);
const speichern=b=>b.store.saveBotState(b.state);
const gleich=(a,b)=>Object.keys({...a,...b}).every(k=>(a?.[k]||0)===(b?.[k]||0));
function abschlag(b) {
  const werte=b.state.kiAusbeute||[];
  return Math.max(b.config.kiTfAbzug,werte.length<3?0:Math.ceil(100-werte.reduce((a,v)=>a+v,0)/werte.length));
}
function frei(b,m) {
  const c=b.config,t=c.tf,sp=b._spieler(),f=b._eigeneFlotten(),z=b._ztpStatus();
  return c.kiOperation && c.kiTf && c.autoRecyceln && t && strategie.darf(b,'recycling') &&
    (!z.aktiv || z.angriff && !z.saveflug) && !b._notfallLaeuft && !b.lockArbeit &&
    !Object.keys(notfall.bedrohungen(b.client,b.client.jetzt())).length &&
    !f.some(x=>x.sammel || x.zweck==='recyclen' && ort(x)===m.key) &&
    !b._aktiveRaids().some(x=>ort(x)===m.key) &&
    f.filter(x=>/^recyclen(-rueckflug)?$/.test(x.zweck)).length<t.parallel &&
    b._freieFlottenplaetze(sp)>1+Math.max(strategie.reserve(b,'Kampf'),strategie.reserve(b,'Recycling'));
}
// Vorflug und Angriff müssen mit demselben frischen Bericht möglich sein.
// Ohne passende Kombination fließt kein einziger TF-Rohstoff in die Bilanz ein.
function planer(b,m,bericht,max,zeitgebunden) {
  const c=b.config,g=b.api,sp=b._spieler(),t=c.tf,abzug=abschlag(b);
  const verfuegbar=anzahl(sp.planeten[m.start]?.schiffe);
  const optionen=[];
  if (!zeitgebunden && frei(b,m)) for (const [pk,p] of Object.entries(sp.planeten)) {
    if ((!c.kiTfAndere && pk!==m.start) || (!t.alle && !t.starts.includes(pk)) ||
        b._aktiveRaids().some(x=>x.startPlanetKey===pk)) continue;
    const dist=g.dist(pk,m.zielSys,m.zielPos);
    if (!(dist>=0 && Number.isFinite(dist)) || t.radius && dist>t.radius) continue;
    const typen=['megarecycler','recycler'].filter(k=>(t.typ==='auto'||t.typ===k) &&
      (k!=='megarecycler'||sp.klasse==='krieger') && p.schiffe[k]>0);
    for (const mix of [...typen.map(k=>[k]),...(typen.length===2?[typen]:[])]) {
      const kap=mix.map(k=>g.ladekapazitaet({[k]:1}));
      if (kap.every(n=>n>0)) optionen.push({pk,p,dist,mix,kap});
    }
  }
  const cache=new Map();
  function plan(tf,r) {
    if (!optionen.length || tf<t.minimum || abzug>=100) return;
    const bis=Math.min(max,c.recyclerMaxMinuten*60);
    const rest=(bericht.zeit+c.kiBerichtMin*60000-b.client.jetzt())/1000;
    const tempoFluege=[r.flug];
    let best;
    for (const {pk,p,dist,mix,kap} of optionen) {
      const schiffe={};
      let platz=0,n=0;
      for (const [i,k] of mix.entries()) {
        const menge=Math.min(p.schiffe[k],c.recyclerAnzahl-n,Math.ceil((tf-platz)/kap[i]));
        if (menge>0) {schiffe[k]=menge;platz+=menge*kap[i];n+=menge;}
      }
      if (platz*100<tf*c.kiTfDeckung) continue;
      const id=pk+JSON.stringify(schiffe);
      if (!cache.has(id)) {
        const fluege=[];
        for(let tempo=100;tempo>=10;tempo-=10) {
          const f=g.flugzeit(schiffe,dist,tempo,true,'recyclen');
          if (!(f.flugzeit>0 && f.flugzeit<=bis)) break;
          fluege.push({...f,tempo});
        }
        cache.set(id,fluege);
      }
      for (const f of cache.get(id)) {
        if (best && f.flugzeit>best.flugzeit) break;
        for (let prozent=100;prozent>=10;prozent-=10) {
          const angriff=tempoFluege[(100-prozent)/10]??={...g.flugzeit(r.schiffe,m.dist,prozent,true),prozent};
          const vorlauf=f.flugzeit-angriff.flugzeit-c.kiTfNachlauf;
          if (vorlauf<5) break;
          if (vorlauf+5>rest || !(f.tritium+Math.max(t.reserve,c.kiReserve)+
              (pk===m.start?angriff.tritium:0)<=p.ressourcen.tritium)) continue;
          const ertrag=Math.floor(Math.min(tf,platz)*(100-abzug)/100)-f.tritium;
          if (ertrag<t.netto || best && f.flugzeit===best.flugzeit && ertrag<=best.ertrag) continue;
          best={pk,schiffe,platz,tf,abzug,ertrag,vorlauf,angriff,...f};
          break;
        }
      }
    }
    return best;
  }
  return {verfuegbar,plan,sondenKosten:m.flug?.tritium||0};
}
function passt(f,v,typ) {
  return f.id && f.besitzer===v.ich && f.zweck===typ && f.startPlanetKey===v.start &&
    ort(f)===v.key && Math.abs(f.abflug-v.zeit)<5000 && gleich(f.schiffe,v.schiffe) &&
    (!v.id || v.id===f.id) && !v.vorher.includes(f.id);
}
function finden(b,v,typ) {
  const fl=b._eigeneFlotten().filter(f=>passt(f,v,typ));
  if (fl.length===1) return fl[0];
}
async function voraus(b,m,r,gueltig) {
  const q=r.bergung,c=b.config;
  if (!frei(b,m) || !await b._planetWechseln(q.pk) || !gueltig() || !frei(b,m) ||
      b.lockPaket && b.client.jetzt()-b.lockPaket>4000 ||
      b._spieler().aktiverPlanet!==q.pk || c!==b.config || b._aktiveRaids().some(x=>x.startPlanetKey===q.pk)) return false;
  const p=b._spieler().planeten[q.pk],f=b.api.flugzeit(q.schiffe,b.api.dist(q.pk,m.zielSys,m.zielPos),q.tempo,true,'recyclen');
  if (f.flugzeit!==q.flugzeit || f.tritium!==q.tritium ||
      !Object.entries(q.schiffe).every(([k,n])=>p.schiffe[k]>=n) ||
      !(p.ressourcen.tritium>=f.tritium+Math.max(c.tf.reserve,c.kiReserve)+(q.pk===m.start?r.flug.tritium:0))) return false;
  const sender=b.kiStartClient?b.kiStartClient({...m,start:q.pk},'recyclen',f.tritium+(q.pk===m.start?r.flug.tritium:0)):b.client;
  if (!sender) return false;
  const v=m.vorhut={ich:m.spielerId,key:m.key,start:q.pk,zeit:b.client.jetzt(),schiffe:q.schiffe,
    vorher:b._eigeneFlotten().map(x=>x.id),r,konfig:signatur(c)};
  speichern(b);
  const res=await sender.befehl('recyclen',{schiffe:q.schiffe,zielSys:m.zielSys,zielPos:m.zielPos,geschwindigkeit:q.tempo});
  if (!res?.ok) return false;
  v.id=res.flotteId||res.flugId;
  v.ok=true;
  speichern(b);
  return true;
}
function signatur(c) {
  return JSON.stringify(Object.fromEntries(Object.entries(c).filter(([k])=>k.startsWith('ki') ||
    ['tf','autoRecyceln','recyclerAnzahl','recyclerMaxMinuten','maxFlugzeitSekunden'].includes(k))));
}
function termin(b,m) {
  const v=m.vorhut,jetzt=b.client.jetzt();
  if (!v.ok || signatur(b.config)!==v.konfig || v.ich!==b.client.ich.spielerId ||
      !strategie.darf(b,'recycling') || b._aktiveRaids().some(r=>r.startPlanetKey===m.start || ort(r)===m.key)) return null;
  const f=finden(b,v,'recyclen');
  if (!f || b.lockPaket && jetzt-b.lockPaket>4000) return jetzt-v.zeit<4000?Infinity:null;
  if (Math.abs(f.ankunft-f.abflug-v.r.bergung.flugzeit*1000)>2000) return null;
  const ab=f.ankunft-(v.r.flug.flugzeit+b.config.kiTfNachlauf)*1000;
  return Number.isFinite(ab) && jetzt<=ab+1500?ab:null;
}
function eintragen(b,m,r,res,zeit,vorher) {
  const x={ich:m.spielerId,key:m.key,start:m.start,zeit,vorher,schiffe:r.schiffe,besitzer:m.besitzer,
    id:res.flotteId||res.flugId,ankunft:res.ankunft||zeit+(res.flugzeit||r.flug.flugzeit)*1000,
    kosten:r.flug.tritium+(r.bergung?.tritium||0)+(m.flug?.tritium||0),netto:r.netto,verlust:r.verlust,quote:r.quote,
    tf:r.bergung?.tf,platz:r.bergung?.platz,wert:r.wert};
  x.bestaetigteId=x.id;
  if (m.vorhut) {
    const {r:plan,konfig,...v}=m.vorhut;
    x.recycler=v;
  }
  (b.state.kiFluege ||= []).push(x);
}
function eindeutig(b,x) {
  const f=finden(b,x,'angriff');
  return f && x.id===f.id && x.abflug===f.abflug && f.ankunft===x.ankunft;
}
async function kontrolle(b,x) {
  const c=b.config,g=b.api,jetzt=b.client.jetzt(),sp=b._spieler(),p=sp.planeten[x.start];
  if (!c.kiOperation || !c.kiKontrolle || !c.angreifen || c.kiNurTest || !p ||
      !eindeutig(b,x) || x.geprueft || x.ankunft<=jetzt+5000 || b._kampfModus()!=='ki') return;
  const [zielSys,pos]=x.key.split(':'),zielPos=+pos;
  if (b.client.zustand.universum?.systeme?.[zielSys]?.planeten?.[zielPos]?.besitzer!==x.besitzer) return;
  if (!x.versucht) {
    const sonden=c.sondenProZiel,f=g.sondenKosten(sonden,g.dist(x.start,zielSys,zielPos));
    const rest=x.ankunft-jetzt-f.flugzeit*1000;
    if (!(rest>20000 && rest<=60000) || !b._sondenplatz(sp) || !strategie.darf(b,'kampf') ||
        b._aktiveRaids().some(r=>r.startPlanetKey===x.start || ort(r)===x.key) ||
        b._eigeneFlotten().some(y=>y.zweck==='spionage' && ort(y)===x.key) ||
        Object.keys(notfall.bedrohungen(b.client,jetzt)).length || !await b._planetWechseln(x.start)) return;
    const aktuell=b._spieler(),a=aktuell.planeten[x.start],z=b._ztpStatus();
    if (b.config!==c || b.gestoppt || b.pausiert || b._notfallLaeuft || !eindeutig(b,x) ||
        z.aktiv && (!z.angriff || z.saveflug) || aktuell.aktiverPlanet!==x.start || !b._sondenplatz(aktuell) ||
        b.client.zustand.universum?.systeme?.[zielSys]?.planeten?.[zielPos]?.besitzer!==x.besitzer ||
        Object.keys(notfall.bedrohungen(b.client,b.client.jetzt())).length ||
        !(a.schiffe.spionagesonde>=sonden && a.ressourcen.tritium>=c.kiReserve+f.tritium)) return;
    const sender=b.kiStartClient?b.kiStartClient(x,'spionage',f.tritium):b.client;
    if (!sender) return;
    x.versucht=b.client.jetzt();speichern(b);
    const res=await sender.befehl('spionage',{startPlanet:x.start,zielSys,zielPos,sonden});
    if (res?.ok) {x.scan=res.flugId;x.kosten+=f.tritium;speichern(b);}
    return;
  }
  if (!x.scan) return;
  const m=b.berichte.hole('spionage',200).find(v=>v.flugId===x.scan && v.zielBesitzer===x.besitzer &&
    ort(v)===x.key && v.zeit>=x.versucht && v.zeit<=jetzt && jetzt-v.zeit<=c.kiBerichtMin*60000);
  if (!m || !['flotte','forschung','verteidigung','ressourcen'].every(k=>m.bericht?.[k] && m.bericht.sichtbar?.[k]!==false)) return;
  const verteidiger=g.ausSpionage(m),f=sp.forschung;
  if (Object.values(verteidiger.fehlt||{}).some(Boolean)) return;
  if (!b.client.zustand.ki?.[x.besitzer.slice(3)]?.klasse) verteidiger.krieger=true;
  const r=await simulation(g,{angreifer:{schiffe:x.schiffe,krieger:sp.klasse==='krieger',
    tech:{waffen:f.waffensystem||0,schild:f.schildsysteme||0,panzerung:f.materialforschung||0}},verteidiger},c.kiLaeufe);
  if (!r.ok || r.durchlaeufe!==c.kiLaeufe || c!==b.config || b.pausiert || b.gestoppt || !eindeutig(b,x)) return;
  x.geprueft=true;speichern(b);
  const rec=x.recycler && finden(b,x.recycler,'recyclen');
  const bonus=rec?Math.floor(Math.min(x.platz,summe(r.truemmerfeld))*(100-abschlag(b))/100):0;
  if (r.quoten.angreifer*100>=Math.max(c.kiSieg,x.recycler?c.kiTfSieg:0) && r.bilanz+bonus-x.kosten>=0 &&
      summe(r.wertVerlustAngreifer)<=Math.min(c.kiVerlust??Infinity,x.wert*c.kiWertverlust/100)) return;
  const res=await b.client.kiRueckruf(x);
  x.rueckruf=!!res?.ok;
  strategie.notiz(b,`Kontrollsonde ${x.key}: Rückruf ${x.rueckruf?'bestätigt':'nicht bestätigt'}`);
  speichern(b);
}
async function tick(b) {
  const jetzt=b.client.jetzt();
  for (const x of b.state.kiFluege||[]) {
    if (x.ich!==b.client.ich.spielerId || x.fertig) continue;
    const f=finden(b,x,'angriff'),v=x.recycler;
    if (f && !x.abflug) {
      x.abflug=f.abflug;x.ankunft=f.ankunft;x.id=f.id;speichern(b);
    }
    if (v && !v.abflug) {
      const rec=finden(b,v,'recyclen');
      if (rec) {v.id=rec.id;v.abflug=rec.abflug;v.ankunft=rec.ankunft;speichern(b);}
    }
    if (f && !x.rueckruf) await kontrolle(b,x);
    if (jetzt<x.ankunft || x.rueckruf) continue;
    if (v?.id && x.geborgen==null) {
      const rueck=b._eigeneFlotten().filter(y=>y.zweck==='recyclen-rueckflug' &&
        y.startPlanetKey===v.key && ort(y)===v.start && gleich(y.schiffe,v.schiffe) &&
        Math.abs(y.abflug-v.ankunft)<5000 && y.fracht);
      if (rueck.length===1) {x.geborgen=summe(rueck[0].fracht);speichern(b);}
    }
    if ((v && x.geborgen==null) || !x.id) continue;
    const berichte=b.berichte.hole('kampf',200).filter(y=>y.eigenerAngriff && ort(y)===x.key &&
      (y.flugId?y.flugId===x.id:gleich(y.angreiferStart,x.schiffe)) && Math.abs(y.zeit-x.ankunft)<5000);
    const m=berichte.length===1 && berichte[0];
    if (!m?.verlusteAngreifer) continue;
    const beute=summe(m.beute)+summe(m.kriegerBonus),verlust=kosten(m.verlusteAngreifer,b.api);
    const netto=beute+(x.geborgen||0)-verlust-x.kosten;
    if (v && x.tf>0) b.state.kiAusbeute=[...(b.state.kiAusbeute||[]),Math.min(100,100*x.geborgen/Math.min(x.platz,x.tf))].slice(-20);
    x.fertig=true;
    const text=`KI · Beute ${beute}, Verluste ${verlust} (Plan ${Math.round(x.verlust)}), TF ${x.geborgen||0}/${Math.round(x.tf||0)}, Tritium ${x.kosten}, Netto ${netto} (Plan ${Math.round(x.netto)})`;
    b.state.kiBilanz={zeit:jetzt,text};
    b.state.kiErgebnisse=[...(b.state.kiErgebnisse||[]),{zeit:jetzt,beute,verlust,verlustPlan:x.verlust,
      netto,nettoPlan:x.netto,tfPlan:x.tf,tfIst:summe(m.truemmerfeld),geborgen:x.geborgen,kosten:x.kosten}].slice(-100);
    strategie.notiz(b,text);speichern(b);b.ereignis?.('gewinn',text);
  }
  const alt=b.state.kiFluege;
  b.state.kiFluege=alt.filter(x=>!x.fertig && !x.rueckruf && x.ankunft+900000>jetzt);
  if (alt.length!==b.state.kiFluege.length) speichern(b);
}
module.exports={planer,voraus,termin,eintragen,tick,passt,anzahl,abschlag};
