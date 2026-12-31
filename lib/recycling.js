'use strict';
const strategie = require('./strategie');
const { bedrohungen } = require('./notfall');

const standard = {
  alle: true, starts: [], typ: 'auto', prioritaet: 'stunde',
  minimum: 5000, netto: 1, reserve: 5000, radius: 0, parallel: 1, pause: 10
};
const grenzen = { minimum:[1,1e12], netto:[1,1e12], reserve:[0,1e12],
  radius:[0,1000], parallel:[1,100], pause:[1,1440] };
const zahl = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
const ort = f => f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;

function gueltig(c, planeten) {
  const t = c.tf;
  return typeof c.autoRecyceln==='boolean' && zahl(c.recyclerAnzahl,1,100000) &&
    zahl(c.recyclerMaxMinuten,1,360) && !!t && typeof t.alle==='boolean' &&
    Object.keys(t).every(k=>Object.hasOwn(standard,k)) &&
    Object.entries(grenzen).every(([k,g])=>zahl(t[k],...g)) &&
    ['auto','recycler','megarecycler'].includes(t.typ) &&
    ['stunde','netto','zeit'].includes(t.prioritaet) &&
    Array.isArray(t.starts) && (t.alle ? !t.starts.length : t.starts.length>0) &&
    new Set(t.starts).size===t.starts.length &&
    t.starts.every(k=>typeof k==='string' && Object.hasOwn(planeten || {},k));
}

function sperre(bot, sp, zeit, jetzt, flotten) {
  if (!bot.config.autoRecyceln) return 'Automatik aus · nur Vorschau';
  if (bot.gestoppt || bot.pausiert) return 'Bot inaktiv';
  if (!strategie.darf(bot,'recycling')) return 'Strategieprofil pausiert Recycling';
  if (Object.keys(bedrohungen(bot.client,jetzt)).length) return 'Angriff oder Spionage im Anflug';
  if (bot.state.nachtflug?.bis>jetzt || flotten.some(f=>f.sammel)) return 'Sammel-Saveflug aktiv';
  if (zeit.aktiv && (!zeit.angriff || zeit.saveflug)) return 'Außerhalb des Flugfensters';
  if (bot._freieFlottenplaetze(sp)<=strategie.reserve(bot,'Recycling')) return 'Flottenplätze reserviert';
  if (flotten.filter(f=>/^recyclen(?:-rueckflug)?$/.test(f.zweck)).length>=bot.config.tf.parallel)
    return 'Parallelgrenze erreicht (inklusive Rückflüge)';
  if (bot.state.tfWarteBis>jetzt) return 'Warte auf Flugbestätigung';
  return '';
}

// Pro Schiffstyp die kleinste ausreichende Flotte, bei wenig Treibstoff
// per binärer Suche die größte noch bezahlbare Teilladung.
function angebot(bot, start, feld, typ, dist, zeit, ablehnen, grenze, mega=0) {
  // Die Flugzeit steigt mit der Entfernung, unabhängig von der Anzahl.
  // Gemischte Flotten sind höchstens so schnell wie ihr langsamstes Schiff.
  if (dist>=grenze[typ] || (mega && dist>=grenze.megarecycler)) return ablehnen('Hinflug zu lang');
  const c = bot.config, kap = bot.api.ladekapazitaet({[typ]:1});
  if (!(kap>0)) return ablehnen('Laderaum unbekannt');
  const rest=feld.summe-(mega?bot.api.ladekapazitaet({megarecycler:mega}):0);
  let max = Math.min(start[typ],c.recyclerAnzahl-mega,Math.ceil(rest/kap));
  if (max<=0) return;
  const budget = start.tritium-c.tf.reserve;
  const flotte = n => mega?{megarecycler:mega,recycler:n}:{[typ]:n};
  const flug = n => bot.api.flugzeit(flotte(n),dist,100,true,'recyclen');
  let f = flug(max);
  if (!(f.flugzeit>0 && f.flugzeit<=Math.min(c.recyclerMaxMinuten*60,c.maxFlugzeitSekunden || 9000,21600))) {
    if (!mega && Number.isFinite(f.flugzeit) && f.flugzeit>0) grenze[typ]=dist;
    return ablehnen('Hinflug zu lang');
  }
  if (f.tritium>budget) {
    let min=0;
    while (min<max) {
      const m = Math.ceil((min+max)/2);
      if (flug(m).tritium<=budget) min=m;
      else max=m-1;
    }
    if (!max) return ablehnen('Tritiumreserve');
    f=flug(max);
  }
  if (!(f.tritium>=0 && f.tritium<=budget)) return ablehnen('Tritiumreserve');
  if (zeit.aktiv && zeit.angriff) {
    const bisNacht = zeit.sStart==null || zeit.sStart===zeit.sEnde ? Infinity : (zeit.sStart-zeit.minuten+1440)%1440;
    if (2*f.flugzeit+60>=Math.min(zeit.minBisEnde,bisNacht)*60) return ablehnen('Rückkehr zu spät');
  }
  const schiffe=flotte(max);
  const ladung = Math.min(feld.summe,Math.floor(bot.api.ladekapazitaet(schiffe)));
  const netto = ladung-f.tritium;
  if (!(netto>=c.tf.netto)) return ablehnen('Netto unter Grenze');
  return { ...feld, start:start.key, name:start.name, schiffe, anzahl:max+mega, sekunden:f.flugzeit,
    tritium:f.tritium, ladung, netto, stunde:Math.round(netto*1800/f.flugzeit) };
}

function plan(bot, auswahl) {
  const sp=bot._spieler(), c=bot.config, jetzt=bot.client.jetzt();
  const starts=Object.entries(sp?.planeten || {}).map(([key,p])=>({key,name:p.name,
    recycler:p.schiffe?.recycler || 0, megarecycler:p.schiffe?.megarecycler || 0,
    tritium:Math.floor(p.ressourcen?.tritium || 0)}));
  const tfs=bot.client.zustand?.universum?.truemmerfelder;
  const ergebnis={ starts, felder:0, ziele:[], gruende:{}, letzter:bot.state.tfLetzter, stand:bot.client.tfStand };
  const stop = text => ({...ergebnis,text});
  if (!bot.client.verbunden || !sp) return stop('Keine Spielverbindung');
  if (!gueltig(c,sp.planeten)) return stop('Einstellungen oder Startplaneten prüfen');
  if (!tfs || !bot.client.tfStand || Date.now()-bot.client.tfStand>300000)
    return stop('Warte auf aktuelle Trümmerfelddaten (höchstens 5 Minuten alt)');
  const t=c.tf, zeit=bot._ztpStatus(), flotten=bot._eigeneFlotten();
  const block=sperre(bot,sp,zeit,jetzt,flotten);
  const belegt=flotten.filter(f=>f.zweck==='recyclen');
  const besetzt=new Set(belegt.map(ort));
  const koordiniert=new Map();
  if (c.plus?.gemeinsam) {
    for (const key of besetzt) {
      const eigene=belegt.filter(f=>ort(f)===key);
      const gruppe=bot.state.tfGruppe?.[key];
      if (!gruppe?.length || gruppe.length!==eigene.length ||
          !gruppe.every(g=>g.ok && eigene.filter(f=>f.startPlanetKey===g.start && Math.abs(f.abflug-g.zeit)<5000 &&
            f.ankunft>jetzt && bot.api.ladekapazitaet(f.schiffe)===g.kap).length===1)) continue;
      koordiniert.set(key,gruppe);
      besetzt.delete(key);
    }
  }
  for (const r of bot._aktiveRaids()) besetzt.add(ort(r));
  if (c.strategie?.recycling) for (const x of bot.state.bergung || [])
    if (!x.erledigt && x.ankunft+600000>jetzt) besetzt.add(x.key);
  const quellen=starts.filter(p=>(!auswahl || p.key===auswahl.start) && (t.alle || t.starts.includes(p.key)));
  const grenze={recycler:Infinity,megarecycler:Infinity};
  const typen=t.typ==='auto'?['megarecycler','recycler']:[t.typ];
  const score=x=>t.prioritaet==='zeit'?-x.sekunden:x[t.prioritaet];
  const sort=(a,b)=>score(b)-score(a) || b.netto-a.netto || a.sekunden-b.sekunden || a.anzahl-b.anzahl;
  const grund=text=>{ ergebnis.gruende[text]=(ergebnis.gruende[text] || 0)+1; };
  const felder=auswahl?[[auswahl.key,tfs[auswahl.key]]]:Object.entries(tfs);
  for (const [key,tf] of felder) {
    if (!tf || !/^sys_\d+_\d+:(?:[1-9]|1[0-2])$/.test(key)) continue;
    const gruppe=koordiniert.get(key);
    const {metall,kristall}=bot.api.tfSicht(tf), summe=metall+kristall-(gruppe || []).reduce((s,g)=>s+g.kap,0);
    if (!(summe>0 && Number.isSafeInteger(summe) && metall>=0 && kristall>=0)) continue;
    ergebnis.felder++;
    if (summe<t.minimum) { grund('Feld zu klein'); continue; }
    if (besetzt.has(key) || (!gruppe && bot.state.tfSperren?.[key]>jetzt)) { grund('Belegt oder Wartezeit'); continue; }
    const [zielSys,pos]=key.split(':'), zielPos=+pos;
    const feld={key,zielSys,zielPos,metall,kristall,summe};
    let best;
    for (const p of quellen) {
      if (gruppe?.some(g=>g.start===p.key)) continue;
      const dist=bot.api.dist(p.key,zielSys,zielPos);
      if (!Number.isFinite(dist) || dist<0 || (t.radius && dist>t.radius)) { grund('Außer Reichweite'); continue; }
      if (!typen.some(typ=>p[typ]>0)) { grund('Keine Recycler vor Ort'); continue; }
      for (const typ of typen) if (p[typ]>0) {
        const x=angebot(bot,p,feld,typ,dist,zeit,grund,grenze);
        if (x && (!best || sort(x,best)<0)) best=x;
      }
      if (t.typ==='auto' && p.megarecycler && p.recycler) {
        const mix=angebot(bot,p,feld,'recycler',dist,zeit,grund,grenze,p.megarecycler);
        if (mix && (!best || sort(mix,best)<0)) best=mix;
      }
    }
    if (best) ergebnis.ziele.push(best);
  }
  ergebnis.ziele.sort(sort);
  ergebnis.bereit=!block && ergebnis.ziele.length>0;
  return stop(block || (ergebnis.bereit?'Bereit':'Kein passendes Trümmerfeld'));
}

async function start(bot, melde) {
  const c=bot.config, ich=bot.client.ich?.spielerId;
  const neu=auswahl=>{
    const p=plan(bot,auswahl);
    if (!p.bereit) { strategie.notiz(bot,'Recycling: '+p.text); return; }
    return p.ziele[0];
  };
  const w=neu();
  if (!w || !ich || !await bot._planetWechseln(w.start)) return;
  if (c!==bot.config || ich!==bot.client.ich?.spielerId || bot._spieler()?.aktiverPlanet!==w.start) return;
  const x=neu(w);
  if (!x || x.start!==w.start || x.key!==w.key) return;
  const jetzt=bot.client.jetzt(), state=bot.state;
  const sperren=state.tfSperren ||= {};
  for (const k in sperren) if (sperren[k]<=jetzt) delete sperren[k];
  // Vor dem Senden sichern: auch bei Verbindungsabbruch nicht blind erneut starten.
  const gruppen=state.tfGruppe ||= {};
  for (const k in gruppen) if (!sperren[k]) delete gruppen[k];
  if (!sperren[x.key]) gruppen[x.key]=[];
  sperren[x.key]=Math.max(sperren[x.key] || 0,jetzt+x.sekunden*1000+c.tf.pause*60000);
  const gruppe=gruppen[x.key] ||= [];
  gruppe.push({start:x.start,zeit:jetzt,kap:bot.api.ladekapazitaet(x.schiffe)});
  state.tfWarteBis=jetzt+15000;
  state.tfLetzter={zeit:jetzt,key:x.key,text:'Bestätigung ausstehend'};
  bot.store.saveBotState(state);
  const r=await bot.client.befehl('recyclen',{schiffe:x.schiffe,zielSys:x.zielSys,zielPos:x.zielPos});
  if (r?.ok===true) {
    gruppe.at(-1).ok=true;
    const flotte=Object.entries(x.schiffe).map(([k,n])=>`${n} × ${k}`).join(' + ');
    state.tfLetzter.text=`${x.name} → ${x.key}: ${flotte}, geschätzt ${x.netto} netto`;
  } else {
    state.tfLetzter.text=`${x.key}: ${r?.grund || 'nicht bestätigt'}`;
  }
  bot.store.saveBotState(state);
  melde('♻ Recycling: '+state.tfLetzter.text);
  if (!r?.ok) delete gruppen[x.key];
  return r?.ok && x;
}
async function tick(bot,melde) {
  const c=bot.config;
  for (let i=0;i<(c.plus?.staffel || 1) && bot.config===c;i++) {
    const x=await start(bot,melde);
    if (!x || i+1>=(c.plus?.staffel || 1)) break;
    // Erst nach sichtbarer Bestätigung zählen Plätze, Vorräte und Restmenge zuverlässig.
    const sichtbar=()=>bot._eigeneFlotten().some(f=>f.zweck==='recyclen' && ort(f)===x.key &&
      f.startPlanetKey===x.start && Math.abs(f.abflug-bot.state.tfLetzter.zeit)<5000);
    if (!sichtbar()) await new Promise(resolve=>setTimeout(resolve,450));
    if (!sichtbar()) break;
    bot.state.tfWarteBis=0;
  }
}
function alarm(bot) {
  const c=bot.config.plus;
  if (!c?.tf || !c.alarmwert || !bot.ereignis || !bot.client.verbunden ||
      bot.gestoppt || bot.pausiert || bot.laeuft || bot._notfallLaeuft) return;
  const x=plan(bot).ziele[0];
  if (!x || x.netto<c.alarmwert) return;
  if (bot.tfAlarm?.key===x.key && bot.tfAlarm.bis>Date.now()) return;
  bot.tfAlarm={key:x.key,bis:Date.now()+3600000};
  bot.ereignis('tf',`Trümmerfeld ab ${x.name}: geschätzt ${x.netto} netto, ${Math.ceil(x.sekunden/60)} Min. Hinflug.`);
}
module.exports={standard,gueltig,plan,tick,alarm};
