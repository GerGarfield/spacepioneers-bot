'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {GameClient}=require('../lib/game-client');

function raidTest(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nebula-einmal-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'lib','raid.js');
  fs.mkdirSync(path.dirname(file));
  fs.copyFileSync(require.resolve('../lib/raid'),file);
  fs.copyFileSync(require.resolve('../lib/logger'),path.join(dir,'lib','logger.js'));
  const sp={spielerId:'a',aktiverPlanet:'sys_1_1:1',forschung:{navigationstechnik:5}};
  const api={dist:()=>5,planet:()=>({schiffe:{jaeger:1,recycler:1}}),spieler:()=>sp,
    flugzeit:s=>({flugzeit:s.recycler?120:60})};
  const client={ich:{spielerId:'a'},zustand:{spieler:{a:sp},flotten:[{besitzer:'a',zweck:'transport'}]}};
  const tick=()=>require(file).tick(client,api,{},()=>{},'demo');
  const daten={ablauf:'direkt',startPlanetKey:sp.aktiverPlanet,zielSys:'sys_2_1',zielPos:4,
    recyclerSchiffe:{recycler:1},angriffSchiffe:{jaeger:1},leadSekunden:60,
    zeitplan:{aktiv:true,wiederholen:'woechentlich',wochentag:'mo',uhrzeit:'15:00'}};
  return {file,api,client,tick,daten};
}

test('Einmalraid: keine Doppelstarts bei überlappenden Ticks, Freigabe trotz laufender Flotten, auch nach Neustart',async t=>{
  const {file,api,client,tick,daten}=raidTest(t);
  const raid=require(file), p=await raid.erstelle(daten,api,'demo');
  p.zeitplan.faelligUm=Date.now()-1;
  const starts=[];
  client.befehl=async typ=>{
    starts.push(typ);
    client.zustand.flotten.push({besitzer:'a',zweck:typ});
    return {ok:true};
  };
  await tick();
  assert.equal(p.status,'aktiv');
  assert.equal(p.zeitplan.aktiv,false);
  await Promise.all([tick(),tick()]);
  assert.deepEqual(starts,['recyclen','angriff']);
  assert.equal(p.status,'fertig');
  assert.equal(client.zustand.flotten.length,3);
  delete require.cache[file];
  await tick();
  assert.throws(()=>require(file).starte(p.id,api),/bereits ausgeführt/);
  assert.equal(starts.length,2);
});

test('Alte vollständig versandte Raids blockieren nicht, offene Schritte bleiben reserviert',t=>{
  const {file}=raidTest(t);
  const schritt={gesendet:true,ergebnis:{ok:true}};
  const alt={konto:'demo',status:'aktiv',zeitplan:{aktiv:true,wiederholen:'woechentlich'}};
  fs.writeFileSync(path.join(path.dirname(file),'..','raids.json'),JSON.stringify([
    {...alt,id:'ab',schritte:[schritt,schritt]},
    {...alt,id:'offen',schritte:[schritt,{gesendet:false}]},
    {...alt,id:'scan',phase:'bericht',schritte:[]}
  ]));
  assert.deepEqual(require(file).lade().map(p=>p.status),['fertig','aktiv','aktiv']);
});

function verbindung(t) {
  t.mock.timers.enable({apis:['setTimeout']});
  const log=require('../lib/logger');
  for (const typ of ['info','warn']) t.mock.method(log,typ,()=>{});
  const client=new GameClient(), sockets=[];
  client.ich={spielerId:'a'};
  client._spielSocket=()=>{
    const ws=new EventEmitter();
    ws.terminate=()=>ws.emit('close',1006);
    sockets.push(ws);
    return ws;
  };
  client._offenWs();
  const voll=(ws,tag)=>ws.emit('message',JSON.stringify({typ:'voll',tag,spieler:{a:{planeten:{}}},flotten:[]}));
  return {client,sockets,voll};
}
test('Offene Verbindung ohne Spielstand: nur ein Neuaufbau, alte Pakete und verspätete Close-Events ignorieren',t=>{
  const {client,sockets,voll}=verbindung(t);
  const alt=sockets[0];
  alt.emit('open');voll(alt,1);
  t.mock.timers.tick(44000);
  assert.ok(client.verbunden);
  t.mock.timers.tick(1000);
  assert.equal(client.verbunden,false);
  assert.equal(client.zustand,null);
  t.mock.timers.tick(1000);
  const neu=sockets[1];
  neu.emit('open');
  assert.equal(client.verbunden,false);
  voll(neu,2);voll(alt,3);alt.emit('close',4001);
  t.mock.timers.tick(3000);
  assert.equal(sockets.length,2);
  assert.equal(client.zustand.tag,2);
  assert.ok(client.verbunden);
  client.stoppe();
  t.mock.timers.tick(60000);
  assert.equal(sockets.length,2);
});
test('Ungültige Sitzung 4001 wird einmal gemeldet, ohne Endlosschleife',t=>{
  const {client,sockets}=verbindung(t);
  let hinweise=0;
  client.onSitzungUngueltig=()=>hinweise++;
  sockets[0].emit('close',4001);
  t.mock.timers.tick(60000);
  assert.equal(hinweise,1);
  assert.equal(sockets.length,1);
});
