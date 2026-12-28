'use strict';
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { summe } = require('./wirtschaft');
const { notiz } = require('./strategie');
const meldungen = require('./meldungen');
const melden=(k,art,text)=>k.config.plus?meldungen.ereignis(k,art,text):sende(k,text);
const tag = 86400000;
const ort = f => f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
const token = id => process.env['NEBULA_TELEGRAM_' + id.toUpperCase()];
const datei = k => path.join(k.sStore.pfade.dir,'chronik.json');
function schreiben(p,daten) {
  fs.writeFileSync(p + '.tmp',JSON.stringify(daten));
  fs.renameSync(p + '.tmp',p);
}
function lade(k) {
  if (!k.chronik) {
    const p = datei(k);
    k.chronik = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p,'utf8')) : { ereignisse:[], punkte:[], versuche:[] };
  }
  return k.chronik;
}
function sende(k,text) {
  const c = k.config.strategie, t = token(k.id);
  if (!c?.telegram || !/^\d+:[\w-]+$/.test(t || '') || !c.chat) return;
  const fehler = () => { k.telegramStatus = 'Telegram nicht zugestellt – Token und Chat prüfen'; };
  const req = https.request({ hostname:'api.telegram.org', path:`/bot${t}/sendMessage`, method:'POST',
    headers:{ 'Content-Type':'application/json' }, timeout:8000 }, res => {
    res.resume();
    if (res.statusCode === 200) k.telegramStatus = 'Letzte Nachricht zugestellt';
    else fehler();
  });
  req.on('timeout',()=>req.destroy()).on('error',fehler);
  req.end(JSON.stringify({ chat_id:c.chat, text:`${k.info.name} · ${text}` }));
}
function wert(bestand,daten) {
  return Object.entries(bestand || {}).reduce((n,[k,m]) => n + m * summe(daten[k]?.kosten),0);
}
function erfasse(k,g,m,sp,typ) {
  const d = lade(k), jetzt = k.client.jetzt(), ich = k.client.ich.spielerId;
  if (typ === 'voll') {
    const alle = Object.values(m.spieler || {}).filter(s => Number.isFinite(s.punkte?.gesamt));
    if (alle.length > 1 && Number.isFinite(sp.punkte?.gesamt))
      k.rang = 1 + alle.filter(s => s.punkte.gesamt > sp.punkte.gesamt).length;
  }
  if (jetzt - (k.erfasst || 0) < 4000) return;
  k.erfasst = jetzt;
  let neu = false;
  const ids = k.chronikIds ||= new Set(d.ereignisse.map(e => e.id));
  const add = e => { d.ereignisse.push(e); ids.add(e.id); neu = true; };
  const heute=new Date(jetzt).setHours(0,0,0,0);
  if (!d.produktion || d.produktion.tag!==heute) {
    d.produktion={tag:heute,seit:jetzt,zeit:jetzt,metall:0,kristall:0,tritium:0};
    neu=true;
  }
  const dauer=jetzt-d.produktion.zeit;
  if (dauer>=60000 && g.stundenProduktion) {
    if (dauer<180000) for (const pk of Object.keys(sp.planeten)) {
      const rate=g.stundenProduktion(pk);
      for (const r of ['metall','kristall','tritium']) d.produktion[r]+=(rate[r] || 0)*dauer/3600000;
    }
    d.produktion.zeit=jetzt;neu=true;
  }
  if (!d.punkte.length || jetzt - d.punkte.at(-1).zeit >= 3600000) {
    const produktion=Object.keys(sp.planeten).reduce((n,pk)=>n+summe(g.stundenProduktion?.(pk)),0);
    d.punkte.push({ zeit:jetzt, punkte:sp.punkte?.gesamt, rang:k.rang, produktion });
    d.punkte = d.punkte.slice(-744);
    neu = true;
  }
  for (const f of m.flotten || []) {
    if (f.zweck==='recyclen-rueckflug' && f.besitzer===ich && f.id && f.fracht &&
        !ids.has('tf:'+f.id) && summe(f.fracht)>0) {
      add({id:'tf:'+f.id,typ:'bergung',zeit:f.abflug,key:f.startPlanetKey,
        metall:f.fracht.metall || 0,kristall:f.fracht.kristall || 0});
      if (jetzt-f.abflug<90000) meldungen.ereignis(k,'tf',`Recycler auf Rückflug: ${summe(f.fracht)} Rohstoffe geladen.`);
    }
    if (f.zweck !== 'angriff' || !f.id || ids.has('f:'+f.id)) continue;
    const eigen = f.besitzer === ich;
    if (!eigen && !Object.hasOwn(sp.planeten,ort(f))) continue;
    add({ id:'f:'+f.id, typ:eigen?'start':'alarm', zeit:f.abflug, key:ort(f), ankunft:f.ankunft,
      besitzer:f.besitzer, kosten:eigen ? f.tritiumGesamt : undefined });
    if (!eigen) melden(k,'alarm',`Angriff auf ${sp.planeten[ort(f)].name} · ${new Date(f.ankunft).toLocaleString('de-DE')}`);
  }
  for (const b of [...(sp.nachrichten || [])].reverse()) {
    if (!b.id || ids.has('b:'+b.id) || !['kampf','spionage'].includes(b.typ) || !(b.zeit > jetzt-31*tag)) continue;
    const e = { id:'b:'+b.id, zeit:b.zeit, key:ort(b), besitzer:b.zielBesitzer };
    if (b.typ === 'spionage') {
      if (b.bericht?.ressourcen) add({ ...e, typ:'scan', lager:summe(b.bericht.ressourcen) });
      continue;
    }
    if (!b.eigenerAngriff) {
      add({ ...e, typ:'abwehr', besitzer:b.angreiferBesitzer || b.zielBesitzer,
        verlust:wert(b.verlusteVerteidigerSchiffe,g.schiffDaten()) + wert(b.verlusteVerteidigerDef,g.verteidigungDaten()) });
      if (jetzt-b.zeit < 90000) melden(k,'alarm',`Verteidigung · Verlustwert ${d.ereignisse.at(-1).verlust} vor Wiederaufbau`);
      continue;
    }
    const treffer = d.ereignisse.filter(x => x.typ === 'start' && x.key === e.key && Math.abs(x.ankunft-b.zeit) < 10000);
    const beute = summe(b.beute)+summe(b.kriegerBonus), verlust = wert(b.verlusteAngreifer,g.schiffDaten());
    const kosten = treffer.length === 1 ? treffer[0].kosten : undefined;
    const dauer=treffer.length===1?2*(treffer[0].ankunft-treffer[0].zeit):undefined;
    add({ ...e, typ:'raid', beute, verlust, kosten, dauer, netto:beute-verlust-(kosten || 0), sieg:b.sieger === 'angreifer' });
    if (jetzt-b.zeit < 90000) melden(k,'gewinn',`${b.sieger === 'angreifer'?'Sieg':'Kampf'} · Beute ${beute} · Verlustwert ${verlust}`);
    if (jetzt-b.zeit<90000 && k.config.plus?.jackpot && beute>=k.config.plus.jackpot)
      melden(k,'jackpot',`Großbeute: ${beute.toLocaleString('de-DE')} Rohstoffe · Verlustwert ${verlust}`);
  }
  if (k.config.plus?.fertig) {
    const neuStand={};
    for (const [pk,p] of Object.entries(sp.planeten)) neuStand[pk]={name:p.name,werte:{...p.gebaeude}};
    neuStand.labor={name:'Labor',werte:{...sp.forschung}};
    for (const [pk,x] of Object.entries(neuStand)) {
      const alt=k.bauStand?.[pk];
      if (alt) for (const [key,n] of Object.entries(x.werte))
        if (n>(alt.werte[key] || 0)) meldungen.ereignis(k,'fertig',`${x.name}: ${key} Stufe ${n} fertig.`);
    }
    k.bauStand=neuStand;
  }
  if (neu) {
    d.ereignisse = d.ereignisse.filter(x => x.zeit >= jetzt-31*tag).slice(-6000);
    k.chronikIds = new Set(d.ereignisse.map(e=>e.id));
    schreiben(datei(k),d);
  }
  if (k.bot) k.bot.chronik = d;
}
function auswertung(d,jetzt) {
  const zeiten = [3600000,tag,7*tag].map(ms => {
    const liste = d.ereignisse.filter(e => e.zeit >= jetzt-ms);
    const raids = liste.filter(e => e.typ === 'raid');
    const total = (a,k) => a.reduce((n,e)=>n+(e[k] || 0),0);
    const starts = liste.filter(e => e.typ === 'start');
    const beute = total(raids,'beute'), verlust = total(raids,'verlust'), kosten = total(starts,'kosten');
    return { ms, anzahl:raids.length, beute, verlust, kosten, netto:beute-verlust-kosten,
      offen:raids.filter(e => e.kosten == null).length, abwehr:total(liste.filter(e=>e.typ==='abwehr'),'verlust') };
  });
  const muster = new Map(), ziele = new Map();
  for (const e of [...d.ereignisse].sort((a,b)=>a.zeit-b.zeit)) {
    if (String(e.besitzer).startsWith('ki:') && ['alarm','scan','abwehr'].includes(e.typ)) {
      const m = muster.get(e.besitzer) || { name:e.besitzer, scans:0, angriffe:0, stunden:{} };
      if (e.typ === 'scan') m.scans++;
      else if (e.typ === 'alarm') {
        m.angriffe++;
        const h = new Date(e.zeit).getHours();
        m.stunden[h] = (m.stunden[h] || 0)+1;
      }
      m.zuletzt = e.zeit;
      muster.set(e.besitzer,m);
    }
    if (!['scan','raid'].includes(e.typ)) continue;
    const z = ziele.has(e.key) && ziele.get(e.key).besitzer === e.besitzer ? ziele.get(e.key) :
      { key:e.key, besitzer:e.besitzer, anzahl:0, ertrag:0 };
    if (e.typ === 'raid') {
      z.anzahl++; z.ertrag += e.netto; z.letzter = e.zeit;
      z.trend=z.anzahl===1?e.netto:z.trend*0.65+e.netto*0.35;
      z.siege=(z.siege || 0)+Number(!!e.sieg);
      if (z.scan) { z.lager = Math.max(0,z.lager-e.beute); z.scan = e.zeit; }
    } else {
      if (z.scan && e.zeit-z.scan >= 60000 && e.lager > z.lager)
        z.rate = (e.lager-z.lager)/(e.zeit-z.scan);
      z.lager = e.lager; z.scan = e.zeit; z.peak = Math.max(z.peak || 0,e.lager);
    }
    z.ab = z.rate ? z.scan + Math.min(tag,(z.peak-z.lager)/z.rate) : 0;
    z.score = z.ertrag / Math.max(1,z.anzahl);
    ziele.set(e.key,z);
  }
  return { zeiten, muster:[...muster.values()], ziele:[...ziele.values()].sort((a,b)=>b.score-a.score) };
}
function rangfolge(bot) {
  if ((!bot.config.strategie?.farmer && !bot.config.plus?.lernen && !bot.config.plus?.dynamik) || !bot.chronik) return () => 0;
  const jetzt = bot.client.jetzt();
  const z = new Map(auswertung(bot.chronik,jetzt).ziele.map(e=>[e.key,e]));
  return (key,id) => {
    const x = z.get(key);
    if (x?.besitzer!==id) return 0;
    if (Math.max(x.ab,(x.letzter || 0)+bot.config.kiScanMin*60000)>jetzt) return -Infinity;
    if ((!bot.config.plus?.lernen && !bot.config.plus?.dynamik) || !x.anzahl) return x.score;
    return x.trend<=0?x.trend:x.trend*(x.siege+1)/(x.anzahl+2);
  };
}
function backup(k) {
  if (!k.config.strategie?.backup) return;
  const dir = path.join(k.sStore.pfade.dir,'sicherungen');
  const datum = new Date().toISOString().slice(0,10);
  const p = path.join(dir,datum+'.json');
  if (!fs.existsSync(p)) {
    fs.mkdirSync(dir,{recursive:true});
    const { zugang, ...config } = k.config;
    schreiben(p,{ config, chronik:lade(k), fluege:k.flugbuch.hole(), entscheidungen:k.bot?.state.entscheidungen,
      abfangHistorie:k.bot?.state.abfangHistorie, plan:require('./angriffsplan').liste(k.id),
      raids:require('./raid').lade().filter(x => x.konto === k.id) });
    for (const f of fs.readdirSync(dir).filter(f=>/^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(0,-14))
      fs.unlinkSync(path.join(dir,f));
  }
  k.sicherung = datum;
}
function wartung(k) {
  backup(k);
  const b = k.bot;
  if (!k.config.strategie?.watchdog || !b || b.gestoppt || b.pausiert || !k.client.verbunden) return;
  const jetzt = Date.now();
  if (jetzt - (k.repariert || 0) < 300000) return;
  if (k.letztesPaket && jetzt-k.letztesPaket > 120000) {
    k.repariert = jetzt;
    notiz(b,'Wächter: Ohne aktuelle Spieldaten · Verbindung wird erneuert.');
    k.client.ws?.terminate();
  } else if (!b.laeuft && !b._abfangLaeuft && jetzt - (b.state.letzterLauf || jetzt) > Math.max(180000, b.config.intervallSekunden*3000)) {
    k.repariert = jetzt;
    notiz(b,'Wächter: Ausgebliebene Bot-Läufe · Timer erneuert.');
    b.starte();
  }
}
function vergleich(k,g) {
  const sp = k.client.zustand?.spieler?.[k.client.ich?.spielerId];
  if (!sp || !k.client.verbunden) return { name:k.info.name, offline:true };
  const produktion = { metall:0,kristall:0,tritium:0 };
  const best = {};
  const fluege = (k.client.zustand.flotten || []).filter(f=>f.besitzer===k.client.ich.spielerId);
  for (const [pk,p] of Object.entries(sp.planeten)) {
    const r = g.stundenProduktion(pk);
    for (const k in produktion) produktion[k]+=r[k] || 0;
    for (const [typ,n] of Object.entries(p.schiffe || {})) best[typ]=(best[typ] || 0)+n;
  }
  for (const f of fluege) for (const [typ,n] of Object.entries(f.schiffe || {})) best[typ]=(best[typ] || 0)+n;
  const slots = fluege.filter(f=>!f.zweck.startsWith('spionage')).length;
  const daten = g.schiffDaten();
  const feuer = Object.entries(best).reduce((n,[key,menge]) => n+menge*(daten[key]?.angriff || 0)*(daten[key]?.anzahlWaffen || 1),0);
  const d = lade(k), alt = d.punkte.filter(x=>x.zeit<=k.client.jetzt()-tag).at(-1);
  const rang = k.rang || d.punkte.at(-1)?.rang;
  return { name:k.info.name, produktion, slots, limit:sp.forschung?.navigationstechnik || 0,
    wert:wert(best,daten), feuer, punkte:sp.punkte?.gesamt, rang, differenz:alt?.rang && rang ? alt.rang-rang : null,
    netto:auswertung(d,k.client.jetzt()).zeiten[1].netto };
}
module.exports = { lade, erfasse, auswertung, rangfolge, wert, sende, wartung, token, vergleich };
