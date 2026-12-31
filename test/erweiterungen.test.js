'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const https=require('node:https');
const discord=require('../lib/tf-discord');
const regeln=require('../lib/module');
const strategie=require('../lib/strategie');
const einsatz=require('../lib/einsatz');
const chronik=require('../lib/chronik');
const meldungen=require('../lib/meldungen');
const notfall=require('../lib/notfall');
const a='sys_1_1:1',b='sys_2_1:1';
function daten(t) {
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nebula-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const p=(name,n)=>({name,schiffe:{zerstoerer:n,grosser_frachter:6},ressourcen:{metall:n*5000,kristall:n*4500,tritium:n*4000},gebaeude:{}});
  const sp={planeten:{[a]:p('A',100),[b]:p('B',0)},aktiverPlanet:a};
  const z={spieler:{ich:sp},flotten:[],universum:{truemmerfelder:{}}};
  const client={zustand:z,verbunden:true,ich:{spielerId:'ich'},tfStand:Date.now(),jetzt:Date.now};
  const config={plus:structuredClone(regeln.standard),strategie:structuredClone(strategie.standard),
    maxFlugzeitSekunden:9000,transport:{frachter:10,aktiv:false},kiBerichtMin:5,saveVorlaufSekunden:30,savefluege:true};
  const k={config,client,info:{name:'Demo'},id:'demo',sStore:{pfade:{dir}}};
  const g={dist:()=>2,transportKosten:()=>({flugzeit:150,tritium:200}),
    flugzeit:()=>({flugzeit:120,tritium:100}),tfSicht:x=>x,ladekapazitaet:()=>25000,
    schiffDaten:()=>({zerstoerer:{geschwindigkeit:100,kosten:{metall:20000}},grosser_frachter:{kosten:{metall:1000}}})};
  const bot=k.bot={config,client,api:g,state:{},store:{saveBotState(){}},_spieler:()=>sp,_eigeneFlotten:()=>z.flotten.filter(f=>f.besitzer==='ich'),
    _freieFlottenplaetze:()=>3,_ztpStatus:()=>({aktiv:false}),_planetWechseln:async()=>true};
  return {k,bot,client,sp,z,g,x:config.plus};
}
function netz(t) {
  const gesendet=[];
  t.mock.method(https,'request',(url,opt,cb)=>{
    const r=new EventEmitter();
    r.end=data=>{gesendet.push({url,daten:JSON.parse(data)});cb({statusCode:204,resume(){}});};
    return r;
  });
  return gesendet;
}
test('Inaktive: nur manuell mit gespeichertem Link, keine fremden Konten, Urlaubs- oder aktiven Spieler',async t=>{
  const hook=require('../lib/inaktiv-discord');
  const {k,z}=daten(t), anderes=daten(t).k, sent=netz(t);
  const url='https://discord.com/api/webhooks/123456789012345678/'+'x'.repeat(60);
  anderes.client.ich.spielerId='sp_eigen';
  const konten=[k,anderes];
  z.universum.systeme={
    sys_1_1:{planeten:{3:{besitzer:'sp_ruht',inaktiv:true}}},
    sys_7_7:{planeten:{1:{besitzer:'sp_ruht',inaktiv:true},2:{besitzer:'sp_aktiv',inaktiv:false},
      3:{besitzer:'sp_urlaub',inaktiv:true,urlaub:true},4:{besitzer:'sp_eigen',inaktiv:true}}}
  };
  assert.ok((await hook.senden(k,konten)).fehler);
  assert.ok(hook.speichern(k,url.replace('discord.com','discord.com.example')));
  assert.equal(hook.speichern(k,url),undefined);
  assert.equal(hook.status(anderes).eingerichtet,false);
  assert.deepEqual(hook.status({...k}),{eingerichtet:true,sendet:false});
  assert.equal(sent.length,0);
  const erster=hook.senden(k,konten);
  assert.ok((await hook.senden(k,konten)).fehler);
  assert.equal((await erster).anzahl,1);
  assert.equal(sent.length,1);
  assert.match(sent[0].daten.content,/sys_7_7:1/);
  assert.doesNotMatch(sent[0].daten.content,/sys_1_1|sp_aktiv|sp_urlaub|sp_eigen/);
  assert.deepEqual(sent[0].daten.allowed_mentions.parse,[]);
  k.client.tfStand-=301000;
  assert.ok((await hook.senden(k,konten)).fehler);
  hook.speichern(k,null);
  assert.equal(hook.status(k).eingerichtet,false);
  assert.equal(sent.length,1);
});
test('Discord: nur zwanzig größte Felder, Privatsphäre, vier Stunden, Neustart und keine Doppelzustellung',async t=>{
  const {k,z,g,client}=daten(t), sent=netz(t);
  const url='https://discord.com/api/webhooks/123456789012345678/'+'x'.repeat(60);
  const jetzt=new Date(2026,11,28,0).getTime(), vier=4*3600000;
  for (const falsch of ['http://localhost/',url.replace('discord.com','discord.com.example'),url+'?test',url+'/etc'])
    assert.ok(discord.einstellen(k,{aktiv:true,url:falsch}));
  assert.equal(discord.einstellen(k,{aktiv:true,url},jetzt-47*60000),undefined);
  assert.equal(discord.offen(k).naechster,jetzt);
  assert.ok(!JSON.stringify(discord.offen(k)).includes('xxxx'));
  for (let i=1;i<=25;i++) z.universum.truemmerfelder[`sys_${i}_1:1`]={metall:(26-i)*1000,kristall:10};
  client.tfStand=jetzt-1;
  await discord.tick(k,g,client.tfStand);
  assert.equal(sent.length,0);
  client.tfStand=jetzt+1250;
  await Promise.all([discord.tick(k,g,client.tfStand),discord.tick(k,g,client.tfStand)]);
  assert.equal(sent.length,1);
  const text=sent[0].daten.content;
  assert.equal(text.split('\n').length,21);
  assert.match(text.split('\n')[1],/25\.010/);
  assert.ok(!text.includes(a) && !text.includes(b) && !text.includes('sys_21_1'));
  assert.deepEqual(sent[0].daten.allowed_mentions.parse,[]);
  delete k.tfDiscord;
  discord.einstellen(k,{aktiv:true,url:''},jetzt+2000);
  assert.equal(discord.offen(k).naechster,jetzt+vier);
  client.tfStand=jetzt+vier-1;
  await discord.tick(k,g,client.tfStand);
  assert.equal(sent.length,1);
  client.tfStand++;
  await discord.tick(k,g,client.tfStand);
  assert.equal(sent.length,2);
  discord.einstellen(k,{aktiv:false,url:''});
  discord.einstellen(k,{aktiv:true,url:''},client.tfStand+1);
  await discord.tick(k,g,client.tfStand+1);
  assert.equal(sent.length,2);
  assert.equal(discord.offen(k).naechster,jetzt+2*vier);
  assert.ok(await discord.tick(k,g,client.tfStand+2000,[k],true));
  assert.equal(sent.length,3);
  assert.equal(discord.offen(k).naechster,jetzt+2*vier);
  discord.einstellen(k,{aktiv:false,url:'',loeschen:true});
  assert.equal(discord.offen(k).eingerichtet,false);
});
test('TF-Report: Vollbild vor dem Termin, ohne Eingriff in Spielzustand oder offene Befehle',async t=>{
  const {k,g,client,z}=daten(t), sent=netz(t);
  const slot=new Date(2026,11,28,12).getTime();
  t.mock.method(Date,'now',()=>slot-15000);
  k.client=Object.assign(new (require('../lib/game-client').GameClient)(),client,{cookie:'demo',tfStand:slot-600000});
  const ws=new EventEmitter();
  ws.readyState=1;
  ws.close=t.mock.fn();
  k.client._spielSocket=t.mock.fn(()=>ws);
  discord.einstellen(k,{aktiv:true,url:'https://discord.com/api/webhooks/123456789012345678/'+'x'.repeat(60)},slot-60000);
  await discord.tick(k,g,slot-30000);
  assert.equal(k.client._spielSocket.mock.callCount(),0);
  await discord.tick(k,g,slot-15000);
  assert.equal(k.client._spielSocket.mock.callCount(),1);
  ws.emit('message',JSON.stringify({typ:'takt'}));
  ws.emit('message',JSON.stringify({...z,typ:'voll',universum:{truemmerfelder:{[a]:{metall:1234,kristall:10}}}}));
  assert.equal(ws.close.mock.callCount(),1);
  assert.equal(sent.length,0);
  await discord.tick(k,g,slot);
  assert.equal(sent.length,1);
  assert.match(sent[0].daten.content,/1\.244/);
  assert.equal(discord.offen(k).tfStand,slot-15000);
  assert.deepEqual(z.universum.truemmerfelder,{});
  assert.equal(k.client.tfStand,slot-600000);
});
test('TF-Report: Abruf nach Fehler wiederholen und neueren Live-Stand bevorzugen',async t=>{
  const {k,g,client,z}=daten(t), sent=netz(t);
  const slot=new Date(2026,11,28,12).getTime();
  discord.einstellen(k,{aktiv:true,url:'https://discord.com/api/webhooks/123456789012345678/'+'x'.repeat(60)},slot-60000);
  let n=0;
  client.tfAbrufen=async()=>++n===1?null:{stand:slot-1000,felder:{[a]:{metall:1,kristall:2}}};
  await discord.tick(k,g,slot-15000);
  client.tfStand=slot;
  z.universum.truemmerfelder[a]={metall:4000,kristall:10};
  await discord.tick(k,g,slot);
  assert.equal(n,2);
  assert.equal(sent.length,1);
  assert.match(sent[0].daten.content,/4\.010/);
});
test('Discord: alter Termin wird ausgerichtet, fehlende Daten und Ausfälle lösen keine Nachsendung aus',async t=>{
  const {k,z,g,client}=daten(t), sent=netz(t), jetzt=new Date(2026,11,28,12).getTime();
  const url='https://discord.com/api/webhooks/123456789012345678/'+'x'.repeat(60);
  fs.writeFileSync(path.join(k.sStore.pfade.dir,'discord-tf.json'),JSON.stringify({aktiv:true,url,naechster:jetzt+123456}));
  delete k.tfDiscord;
  z.universum.truemmerfelder[a]={metall:200,kristall:10};
  await discord.tick(k,g,jetzt-60000);
  assert.equal(discord.offen(k).naechster,jetzt);
  client.tfStand=jetzt-600000;
  await discord.tick(k,g,jetzt);
  assert.equal(sent.length,0);
  client.tfStand=jetzt+14400000+60000;
  await discord.tick(k,g,client.tfStand);
  assert.equal(sent.length,0);
  client.tfStand=jetzt+2*14400000;
  await discord.tick(k,g,client.tfStand);
  assert.equal(sent.length,1);
  assert.equal(discord.offen(k).naechster,client.tfStand+14400000);
});
test('Verlegung deckt nur den Fehlbestand, berücksichtigt anfliegende Schiffe und bleibt bei Angriff gesperrt',async t=>{
  const {bot,x,z,client}=daten(t);
  x.orte=[a,b];x.verlegen=true;
  bot.config.strategie.wuensche=[{planet:b,key:'zerstoerer',bis:20}];
  z.flotten.push({besitzer:'ich',zweck:'stationieren',zielPlanetKey:b,startPlanetKey:'sonst',schiffe:{zerstoerer:6}});
  assert.equal(einsatz.plan(bot).daten.schiffe.zerstoerer,14);
  bot._planetWechseln=async()=>{
    z.flotten.push({besitzer:'ki',zweck:'angriff',zielPlanetKey:a,ankunft:Date.now()+10000});
    return true;
  };
  client.befehl=()=>assert.fail('kein Flug bei Angriff');
  assert.equal(await einsatz.routine(bot,()=>{},false),false);
});
test('Rohstoffausgleich hält Reserven, freie Plätze und feste Lieferquellen frei',t=>{
  const {bot,x}=daten(t);
  x.orte=[a,b];x.ausgleich=true;x.metall=490000;
  const p=einsatz.plan(bot);
  assert.equal(p.daten.hinfracht.metall,10000);
  assert.equal(p.daten.modus,'transport');
  bot._freieFlottenplaetze=()=>1;
  assert.equal(einsatz.plan(bot),undefined);
  bot._freieFlottenplaetze=()=>3;
  bot.config.transport={aktiv:true,ziel:b,quellen:[a],frachter:10};
  assert.equal(einsatz.plan(bot),undefined);
});
test('Verstärkung braucht eine sichere Prognose, frische Gegnerdaten und ausreichend Anflugzeit',t=>{
  const {bot,x,z,g}=daten(t);
  x.orte=[a,b];x.hilfe=true;bot.config.strategie.schutz='simulation';
  const f={id:'a',zweck:'angriff',besitzer:'ki',zielPlanetKey:b,startPlanetKey:'sys_8_8:2',schiffe:{zerstoerer:2},ankunft:Date.now()+600000};
  z.flotten.push(f);
  g.angriffsTypen=()=>['zerstoerer'];
  bot.berichte={hole:()=>[]};
  assert.equal(einsatz.plan(bot,[],true),undefined);
  bot.berichte.hole=()=>[{zielBesitzer:'ki',zielSys:'sys_8_8',zielPos:2,zeit:Date.now(),bericht:{forschung:{}}}];
  g.simulieren=d=>({ok:true,durchlaeufe:100,quoten:{verteidiger:d.verteidiger.schiffe.zerstoerer?1:0},wertVerlustVerteidiger:{}});
  assert.equal(einsatz.plan(bot,[],true).daten.schiffe.zerstoerer,25);
  f.ankunft=Date.now()+60000;
  assert.equal(einsatz.plan(bot,[],true),undefined);
});
test('Wertschutz nimmt bei knapper Reichweite die wertvollsten Schiffe zuerst',t=>{
  const {bot,g}=daten(t);
  bot.config.saveflugStufen=[100];
  g.saveflugKosten=s=>({flugzeit:1000,tritium:200000*Object.values(s).reduce((a,b)=>a+b,0)});
  assert.deepEqual(notfall.wertschutz(bot,a,{grosser_frachter:8,zerstoerer:4},10000,{}).schiffe,{zerstoerer:2});
});
test('Zielregeln: Sperre vor Freigabe, Tagesbremse, Zeitgrenze bei Geschwindigkeitswahl',t=>{
  const {bot,x,g,client}=daten(t);
  x.erlauben='sys_1_1'; x.sperren='@Omega';
  client.spielerMeta={sp_x:{bekannt:true,allianz:'Omega'}};
  assert.equal(regeln.filter(bot)(a,'sp_x'),false);
  assert.equal(regeln.filter(bot)(a,'npc'),true);
  assert.equal(regeln.filter(bot)(b,'npc'),false);
  x.pfade='A > sys_1_1';
  assert.equal(regeln.filter(bot)(a,'npc',a),true);
  assert.equal(regeln.filter(bot)(a,'npc',b),false);
  x.bremse=100;bot.chronik={ereignisse:[{typ:'raid',zeit:Date.now(),verlust:100}]};
  assert.equal(regeln.gebremst(bot),true);
  x.tempo=true;
  g.flugzeit=(s,d,p)=>({flugzeit:10000/p,tritium:p});
  assert.equal(regeln.tempo(bot,{},1,{flugzeit:100,tritium:100},130).prozent,90);
});
test('Automatischer Recyclerbau nur bis zum tatsächlichen Bedarf und bei freier Werft',async t=>{
  const {bot,x,z,g,sp,client}=daten(t);
  Object.assign(x,{nachbau:true,normal:10});
  bot.config.tf={alle:true,typ:'auto',minimum:5000,netto:100};
  bot.config.recyclerAnzahl=5;
  bot.config.recyclerMaxMinuten=60;
  bot.state.warteschlange={schiffe:{}};
  z.universum.truemmerfelder['sys_3_1:1']={metall:60000,kristall:10000};
  sp.planeten[a].gebaeude.raumschiffswerft=6;
  sp.planeten[a].schiffe.recycler=1;
  g.schiffDaten=()=>({recycler:{}});g.schiffMaxBaubar=()=>10;g.schiffKosten=()=>({metall:1000});
  const befehle=[];
  client.befehl=async(typ,d)=>{befehle.push([typ,d]);return {ok:true};};
  sp.planeten[a].schiffAuftrag={};
  await einsatz.routine(bot,()=>{},false);
  assert.equal(befehle.length,0);
  sp.planeten[a].schiffAuftrag=null;
  await einsatz.routine(bot,()=>{},false);
  assert.deepEqual(befehle,[['schiffeBauen',{key:'recycler',menge:2}]]);
});
test('Nur bestätigte Rückfracht einmal werten, keine Nachrichten bei deaktivierter Kategorie',t=>{
  const {k,g,z,sp}=daten(t);
  z.flotten=[{id:'r',besitzer:'ich',zweck:'recyclen-rueckflug',abflug:Date.now(),fracht:{metall:123,kristall:45}}];
  chronik.erfasse(k,g,z,sp,'takt');
  k.erfasst=0;
  chronik.erfasse(k,g,z,sp,'takt');
  assert.equal(k.chronik.ereignisse.length,1);
  assert.equal(k.chronik.ereignisse[0].metall,123);
  assert.equal(k.meldungen,undefined);
  assert.equal(meldungen.registriere(k,{endpoint:'https://localhost/'}),false);
});
