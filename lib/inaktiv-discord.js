'use strict';
const fs=require('node:fs');
const path=require('node:path');
const discord=require('./tf-discord');
const spielerziele=require('./spielerziele');
const datei=k=>path.join(k.sStore.pfade.dir,'discord-inaktiv.json');
const laufend=new WeakSet();

function link(k) {
  const p=datei(k);
  if (!fs.existsSync(p)) return '';
  const {url}=JSON.parse(fs.readFileSync(p,'utf8'));
  return discord.gueltig(url)?url:'';
}
function status(k) {
  return {eingerichtet:!!link(k),sendet:laufend.has(k)};
}
function speichern(k,url) {
  if (laufend.has(k)) return 'Versand läuft bereits.';
  const p=datei(k);
  if (url===null) { fs.rmSync(p,{force:true});return; }
  if (!discord.gueltig(url)) return 'Bitte eine gültige Discord-Webhook-URL eintragen.';
  if (discord.belegt(k,url)) return 'Bitte einen anderen Webhook als für die TF-Rangliste verwenden.';
  fs.writeFileSync(p+'.tmp',JSON.stringify({url}),{mode:0o600});
  fs.renameSync(p+'.tmp',p);
}

function bericht(k,konten) {
  const eigene=new Set(), systeme=new Set(), spieler=new Set(), zeilen=[];
  for (const konto of konten) {
    const id=konto.client.ich?.spielerId || konto.info?.spielerId;
    if (!id) continue;
    eigene.add(id);
    const ps=konto.client.zustand?.spieler?.[id]?.planeten || k.client.zustand?.spieler?.[id]?.planeten;
    for (const key of Object.keys(ps || {})) systeme.add(key.split(':')[0]);
  }
  for (const p of spielerziele.liste(k.client)) {
    if (!p.inaktiv || eigene.has(p.besitzer)) continue;
    spieler.add(p.besitzer);
    const name=String(p.name).replace(/[\s`]/gu,' ').slice(0,80);
    const ziel=systeme.has(p.key.split(':')[0])?'vertraulich':p.key;
    zeilen.push(`\`${name}\` · \`${ziel}\``);
  }
  const teile=[];
  for (const zeile of zeilen) {
    if (!teile.length || teile.at(-1).length+zeile.length+1>1800) teile.push('');
    teile[teile.length-1]+='\n'+zeile;
  }
  const titel=`**Inaktive Spieler · ${spieler.size} Spieler · ${zeilen.length} Planeten**`;
  return {anzahl:spieler.size,teile:teile.map((text,i)=>({
    allowed_mentions:{parse:[]},content:titel+(teile.length>1?` · ${i+1}/${teile.length}`:'')+text
  }))};
}

async function senden(k,konten) {
  const url=link(k);
  if (!url || discord.belegt(k,url)) return {fehler:'Zuerst einen eigenen Discord-Webhook speichern.'};
  if (laufend.has(k)) return {fehler:'Versand läuft bereits.'};
  if (!k.client.verbunden) return {fehler:'Keine Spielverbindung.'};
  const {anzahl,teile}=bericht(k,konten);
  if (!anzahl) return {fehler:'Keine aktuell bestätigten inaktiven Spieler. Nichts gesendet.'};
  laufend.add(k);
  try {
    for (const [i,teil] of teile.entries()) {
      if (!await discord.sende(url,teil))
        return {fehler:`Discord hat ${i} von ${teile.length} Nachrichten bestätigt. Bitte Kanal prüfen.`};
    }
    return {anzahl};
  } finally {laufend.delete(k);}
}
module.exports={status,speichern,senden};
