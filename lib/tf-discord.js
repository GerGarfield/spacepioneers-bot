'use strict';
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
// Lokale Uhrzeiten auch beim Wechsel zwischen Sommer- und Winterzeit.
function termin(zeit,weiter=false) {
  const d=new Date(zeit);
  return d.setHours(d.getHours()-d.getHours()%4+(weiter?4:0),0,0,0);
}
const datei=k=>path.join(k.sStore.pfade.dir,'discord-tf.json');
const gueltig=url=>typeof url==='string' && /^https:\/\/discord\.com\/api\/webhooks\/\d{10,25}\/[A-Za-z0-9_-]{30,200}$/.test(url);
function lade(k,jetzt=Date.now()) {
  if (!k.tfDiscord) {
    k.tfDiscord=fs.existsSync(datei(k))?JSON.parse(fs.readFileSync(datei(k),'utf8')):{aktiv:false};
    const d=k.tfDiscord;
    if (d.aktiv && (!d.naechster || termin(d.naechster)!==d.naechster))
      d.naechster=termin(jetzt,true);
  }
  return k.tfDiscord;
}
function sichern(k,d) {
  const p=datei(k);
  fs.writeFileSync(p+'.tmp',JSON.stringify(d),{mode:0o600});
  fs.renameSync(p+'.tmp',p);
  k.tfDiscord=d;
}
function offen(k) {
  const d=lade(k);
  return {eingerichtet:!!d.url,aktiv:d.aktiv,naechster:d.naechster,letzter:d.letzter,status:d.status};
}
function einstellen(k,b,jetzt=Date.now()) {
  if (!b || typeof b.aktiv!=='boolean' || typeof b.url!=='string') return 'Ungültige Einstellungen.';
  if (b.loeschen===true) { sichern(k,{aktiv:false});return; }
  const alt=lade(k,jetzt),url=b.url.trim() || alt.url;
  if (!gueltig(url)) return 'Bitte eine gültige Discord-Webhook-URL eintragen.';
  if (url===require('./meldungen').webhook(k)) return 'Für die Top 10 einen separaten Webhook verwenden.';
  const d=url===alt.url?{...alt}:{url};
  d.aktiv=b.aktiv;
  if (d.aktiv && (!alt.aktiv || url!==alt.url)) {
    d.naechster=termin(jetzt,true);
    delete d.status;
  }
  sichern(k,d);
}
function rangliste(k,g,jetzt=Date.now(),konten=[k]) {
  const c=k.client, z=c.zustand, ich=c.ich?.spielerId, sp=z?.spieler?.[ich];
  if (!c.verbunden || !ich || !sp?.planeten || !z.universum?.truemmerfelder || !(c.tfStand>jetzt-300000)) return [];
  const eigene=new Set(Object.keys(sp.planeten).map(pk=>pk.split(':')[0]));
  for (const konto of konten) {
    const id=konto.client.ich?.spielerId || konto.info.spielerId;
    const ps=konto.client.zustand?.spieler?.[id]?.planeten || z.spieler?.[id]?.planeten;
    for (const pk of Object.keys(ps || {})) eigene.add(pk.split(':')[0]);
  }
  const liste=[];
  for (const [key,tf] of Object.entries(z.universum.truemmerfelder)) {
    if (!tf || !/^sys_\d+_\d+:(?:[1-9]|1[0-2])$/.test(key)) continue;
    const {metall,kristall}=g.tfSicht(tf);
    if (!(metall>=0 && kristall>=0 && Number.isSafeInteger(metall+kristall) && metall+kristall>0)) continue;
    liste.push({ziel:eigene.has(key.split(':')[0])?'vertraulich':key,metall,kristall,summe:metall+kristall});
  }
  return liste.sort((a,b)=>b.summe-a.summe || b.kristall-a.kristall).slice(0,10);
}
function nachricht(liste,zeit) {
  const fmt=n=>n.toLocaleString('de-DE');
  return {allowed_mentions:{parse:[]},content:`**♻ Top 10 · Trümmerfelder** · <t:${Math.floor(zeit/1000)}:f>\n`+
    liste.slice(0,10).map((x,i)=>`**${i+1}.** \`${x.ziel}\` · ${fmt(x.metall)} M + ${fmt(x.kristall)} K = **${fmt(x.summe)}**`).join('\n')};
}
function sende(url,payload) {
  return new Promise(resolve=>{
    const req=https.request(url,{method:'POST',timeout:10000,headers:{'Content-Type':'application/json'}},res=>{
      res.resume();resolve(res.statusCode>=200 && res.statusCode<300);
    });
    req.on('timeout',()=>req.destroy()).on('error',()=>resolve(false));
    req.end(JSON.stringify(payload));
  });
}
async function tick(k,g,jetzt=Date.now(),konten=[k]) {
  const d=lade(k,jetzt);
  if (!d.aktiv || d.naechster>jetzt || !gueltig(d.url) || d.url===require('./meldungen').webhook(k)) return;
  const puenktlich=jetzt-termin(jetzt)<60000;
  const liste=puenktlich?rangliste(k,g,jetzt,konten):[];
  // Vor dem ersten await reservieren. Keine Wiederholung bei unsicherer Zustellung.
  d.naechster=termin(jetzt,true);
  if (!liste.length) {
    d.status=puenktlich?'Termin übersprungen · keine aktuellen Trümmerfelder':'Termin verpasst';
    sichern(k,d);
    return;
  }
  d.status='Versand angefragt';
  sichern(k,d);
  const ok=await sende(d.url,nachricht(liste,termin(jetzt)));
  if (d!==k.tfDiscord) return;
  if (ok) d.letzter=jetzt;
  d.status=ok?`${liste.length} Felder zugestellt`:'Zustellung fehlgeschlagen · Webhook prüfen';
  sichern(k,d);
}
module.exports={einstellen,offen,rangliste,nachricht,tick};
