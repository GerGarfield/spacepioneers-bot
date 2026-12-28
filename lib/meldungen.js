'use strict';
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
const push=require('web-push');
const webhook=k=>process.env['NEBULA_DISCORD_'+k.id.toUpperCase()];
const datei=k=>path.join(k.sStore.pfade.dir,'geraete.json');
function speichere(k) {
  const p=datei(k);
  fs.writeFileSync(p+'.tmp',JSON.stringify(k.geraete),{mode:0o600});
  fs.renameSync(p+'.tmp',p);
}
function lade(k) {
  if (!k.geraete) {
    if (fs.existsSync(datei(k))) k.geraete=JSON.parse(fs.readFileSync(datei(k),'utf8'));
    else {
      k.geraete={schluessel:push.generateVAPIDKeys(),liste:[]};
      speichere(k);
    }
  }
  return k.geraete;
}
function registriere(k,b) {
  const endpoint=b?.endpoint;
  if (typeof endpoint!=='string' || endpoint.length>3000 ||
      !/^https:\/\/(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\/[^\s]+$/i.test(endpoint)) return false;
  const g=lade(k);
  const liste=g.liste.filter(x=>x.endpoint!==endpoint);
  if (!b.entfernen) {
    if (liste.length>=10 || !/^[\w-]{87}$/.test(b.keys?.p256dh) || !/^[\w-]{22}$/.test(b.keys?.auth)) return false;
    liste.push({endpoint,keys:{auth:b.keys.auth,p256dh:b.keys.p256dh}});
  }
  g.liste=liste;
  speichere(k);
  return true;
}
function ereignis(k,art,text) {
  const c=k.config.plus;
  if (!c?.[art]) return;
  const zeit=Date.now(), liste=k.meldungen ||= [];
  if (liste.some(x=>x.text===text && zeit-x.zeit<60000)) return;
  liste.unshift({zeit,art,text});
  if (liste.length>60) liste.pop();
  const inhalt=`${k.info.name} · ${text}`.slice(0,1000);
  if (k.config.strategie?.telegram) require('./chronik').sende(k,text);
  const url=webhook(k);
  if (c.discord && /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url || '')) {
    const req=https.request(url,{method:'POST',timeout:8000,headers:{'Content-Type':'application/json'}},res=>{
      res.resume();
      k.discordStatus=res.statusCode<300?'Zugestellt':'Webhook prüfen';
    });
    req.on('timeout',()=>req.destroy()).on('error',()=>{k.discordStatus='Zustellung fehlgeschlagen';});
    req.end(JSON.stringify({embeds:[{title:String(k.info.name).slice(0,200),description:inhalt,
      color:['alarm','fehler','rueckzug'].includes(art)?0xe55368:art==='gewinn'?0x22bb88:0x328cda,
      timestamp:new Date().toISOString()}],allowed_mentions:{parse:[]}}));
  }
  if (c.push) {
    try {
      const g=lade(k);
      for (const sub of g.liste) push.sendNotification(sub,JSON.stringify({text:inhalt,art}),
        {TTL:300,timeout:8000,vapidDetails:{subject:'mailto:admin@localhost.local',...g.schluessel}})
        .then(()=>{k.pushStatus='Zugestellt';}).catch(e=>{
          k.pushStatus='Zustellung fehlgeschlagen';
          if ([404,410].includes(e.statusCode)) {
            g.liste=g.liste.filter(x=>x!==sub);
            try { speichere(k); } catch { k.pushStatus='Geräteliste prüfen'; }
          }
        });
    } catch { k.pushStatus='Push-Konfiguration prüfen'; }
  }
}
function pruefe(k) {
  const c=k.config.plus;
  if (!c) return;
  if (!k.client.verbunden || Date.now()-(k.letztesPaket || 0)>120000) {
    k.offlineSeit ||= k.letztesPaket || Date.now();
    if (!k.gemeldet && Date.now()-k.offlineSeit>=c.offline*60000) {
      k.gemeldet=true;
      ereignis(k,'fehler','Keine aktuellen Spieldaten seit '+c.offline+' Minuten oder länger.');
    }
  } else {
    if (k.gemeldet) ereignis(k,'fehler','Spielverbindung wiederhergestellt.');
    k.offlineSeit=0;
    k.gemeldet=false;
  }
}
module.exports={ereignis,pruefe,lade,registriere,webhook};
