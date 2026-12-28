'use strict';
const WebSocket=require('ws');
const fs=require('node:fs');
const path=require('node:path');
const {ereignis}=require('./meldungen');
const {bilanz}=require('./leitstand');
const {bedrohungen}=require('./notfall');
const fremd=require('./fremdfluege');
const fmt=n=>Math.round(n || 0).toLocaleString('de-DE');
const env=(k,key)=>process.env[`NEBULA_${key}_${k.id.toUpperCase()}`];
const id=s=>typeof s==='string' && /^\d{15,22}$/.test(s);
const eingerichtet=k=>['GUILD','CHANNEL','USER','APP'].every(x=>id(env(k,x))) && !!env(k,'BOT');
function beobachten(k,g,zeit=Date.now()) {
  const c=k.config.plus,b=k.bot;
  if (!c || !b || !k.client.verbunden || !b._spieler() || !(c.morgens || c.abends || c.grossTF || c.jaeger || c.rueckzug)) return;
  const d=new Date(zeit), h=d.getHours(), art=h===8?'morgens':h===22?'abends':null;
  if (art && c[art] && !d.getMinutes()) {
    const tag=d.toDateString()+art;
    const datei=path.join(k.sStore.pfade.dir,'funk-termin.json');
    if (k.funkTag===undefined) k.funkTag=fs.existsSync(datei)?fs.readFileSync(datei,'utf8'):'';
    if (k.funkTag!==tag) {
      const v=bilanz(k,g);
      fs.writeFileSync(datei,tag);k.funkTag=tag;
      ereignis(k,art,`**${h===8?'Morgenbericht':'Abendbilanz'}**\nPunkte ${fmt(v.punkte)} · Rang ${v.rang || '–'}\nNetto heute ${fmt(v.heute)} · gestern ${fmt(v.gestern)}\nProduktion/h ${Object.values(v.produktion).map(fmt).join(' / ')} · Plätze ${v.slots}/${v.limit}`);
    }
  }
  if (c.grossTF && k.client.tfStand>zeit-300000) {
    const gross=new Map();
    for (const [key,x] of Object.entries(k.client.zustand.universum?.truemmerfelder || {})) {
      if (!x) continue;
      const tf=g.tfSicht(x), sum=tf.metall+tf.kristall;
      if (sum>=c.grossTF) gross.set(key,sum);
    }
    const neu=[...gross].filter(([key])=>k.grosseTF && !k.grosseTF.has(key)).sort((a,b)=>b[1]-a[1]);
    if (neu.length) ereignis(k,'grossTF',`${neu.length} neue große Trümmerfelder · größtes ${fmt(neu[0][1])} Rohstoffe · siehe Recycler-Manager`);
    k.grosseTF=gross;
  } else if (!c.grossTF) delete k.grosseTF;
  if (c.jaeger || c.rueckzug) {
    const fluege=fremd(k.client), eigen=b._eigeneFlotten().filter(f=>f.zweck==='angriff');
    const id=f=>[f.name,f.start,f.ziel,f.ankunft,f.zweck].join('/');
    const neu=fluege.filter(f=>!k.bewegungen?.has(id(f)));
    if (c.jaeger) {
      k.jagd=[...neu,...(k.jagd || [])].filter(f=>f.ankunft>=zeit-86400000).slice(0,1000);
    }
    if (k.bewegungen && neu.length && c.jaeger) ereignis(k,'jaeger',`${neu.length} neue fremde Bewegungen · ${neu.filter(f=>f.rueckflug).length} Rückflüge`);
    if (c.rueckzug && eigen.some(f=>neu.some(x=>x.ziel===(f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`) && x.ankunft<=f.ankunft)))
      ereignis(k,'rueckzug','Neue Flotte erreicht ein Angriffsziel vor dir. Flug und Rückzug im Spiel prüfen.');
    k.bewegungen=new Set(fluege.map(id));
  }
}
async function kommando(k,g,x) {
  const c=k.config.plus, b=k.bot, name=x.data?.name;
  if (!c.befehle || !eingerichtet(k) || x.application_id!==env(k,'APP') || x.guild_id!==env(k,'GUILD') ||
      x.channel_id!==env(k,'CHANNEL') || x.member?.user?.id!==env(k,'USER')) return 'Nicht freigegeben.';
  if (!k.client.verbunden || !b?._spieler()) return 'Konto offline.';
  const sp=b._spieler(), f=b._eigeneFlotten();
  if (name==='status') return `${k.info.name} · ${b.gestoppt?'gestoppt':b.pausiert?'pausiert':'aktiv'} · ${fmt(sp.punkte?.gesamt)} Punkte`;
  if (name==='flotten') return `${f.length} eigene Flüge · ${b._freieFlottenplaetze(sp)} freie Plätze`;
  if (name==='rohstoffe') return ['metall','kristall','tritium'].map(r=>r+': '+fmt(Object.values(sp.planeten).reduce((n,p)=>n+p.ressourcen[r],0))).join(' · ');
  if (name==='angriffe') return Object.values(bedrohungen(k.client,k.client.jetzt())).flat().map(x=>`${x.zweck} · ${x.planet} · <t:${Math.floor(x.ankunft/1000)}:R>`).join('\n') || 'Keine Bedrohungen.';
  if (!c.fernsteuerung) return 'Fernsteuerung deaktiviert.';
  if (name==='pause') {b.pausiere();return 'Routine pausiert.';}
  if (name==='save') {
    if (k.sammelt || b._notfallLaeuft || f.some(x=>x.sammel) || k.client.sammelBis>Date.now() || k.client.nachtAnfrage>Date.now())
      return 'Saveflug aktiv oder angefordert.';
    k.client.sammelBis=Date.now()+30000;
    const r=await k.client.befehl('sammelsaveflug',{minuten:c.panik});
    return r?.ok?'Sammel-Saveflug bestätigt.':'Saveflug nicht bestätigt.';
  }
  return 'Unbekannter Befehl.';
}
async function rest(p,body,token,method='POST') {
  const r=await fetch('https://discord.com/api/v10/'+p,{method,signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bot '+token}:{})},body:JSON.stringify(body)});
  if (!r.ok) throw Error('Discord-Anfrage abgelehnt');
}
function verbinden(k,g) {
  if (!k.config.plus?.befehle || !eingerichtet(k)) {k.gateway?.close();return;}
  if (k.gateway || k.neuVerbinden>Date.now()) return;
  const ws=k.gateway=new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json',{handshakeTimeout:10000});
  let seq=null,timer,antwort=true;
  const send=(op,d)=>ws.readyState===1 && ws.send(JSON.stringify({op,d}));
  ws.on('error',()=>{k.gatewayStatus='Verbindungsfehler';});
  ws.on('close',()=>{clearInterval(timer);k.gateway=null;k.neuVerbinden=Date.now()+60000;k.gatewayStatus='Getrennt';});
  ws.on('message',async raw=>{
    try {
      const m=JSON.parse(raw);
      if (m.s!=null) seq=m.s;
      if (m.op===10) {
        timer=setInterval(()=>{if (!antwort) return ws.terminate();antwort=false;send(1,seq);},m.d.heartbeat_interval);
        send(2,{token:env(k,'BOT'),intents:0,properties:{os:process.platform,browser:'nebula',device:'nebula'}});
      } else if (m.op===11) antwort=true;
      else if (m.op===1) send(1,seq);
      else if ([7,9].includes(m.op)) ws.close();
      if (m.t==='READY') {
        if (m.d.application.id!==env(k,'APP')) return ws.close();
        const pfad=`applications/${env(k,'APP')}/guilds/${env(k,'GUILD')}/commands`;
        for (const name of ['status','flotten','rohstoffe','angriffe','save','pause'])
          await rest(pfad,{name,description:'Nebula · '+name},env(k,'BOT'));
        k.gatewayStatus='Verbunden';
      }
      if (m.t==='INTERACTION_CREATE' && m.d.type===2) {
        const x=m.d;
        if (!id(x.id) || !/^[\w.-]+$/.test(x.token)) return;
        await rest(`interactions/${x.id}/${x.token}/callback`,{type:5,data:{flags:64}});
        const text=await kommando(k,g,x);
        await rest(`webhooks/${env(k,'APP')}/${x.token}/messages/@original`,{content:text.slice(0,1900),allowed_mentions:{parse:[]}},null,'PATCH');
      }
    } catch { k.gatewayStatus='Discord-Konfiguration prüfen'; }
  });
}
module.exports={beobachten,verbinden,kommando,eingerichtet};
