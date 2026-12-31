'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {GameClient}=require('../lib/game-client');
const op=require('../lib/ki-operation');
const start='sys_1_1:1',key='sys_2_1:4',ich='eigen',zeit=1e9;
function szene() {
  const client=new GameClient();
  const schiffe={zerstoerer:20,grosser_frachter:3};
  const f={id:'a',zweck:'angriff',besitzer:ich,startPlanetKey:start,zielPlanetKey:key,
    abflug:zeit,ankunft:zeit+600000,schiffe};
  const x={start,key,zeit,ich,id:'a',bestaetigteId:'a',schiffe,ankunft:f.ankunft,vorher:[],
    besitzer:'ki:demo',kosten:100,verlust:400,netto:1200,wert:100000};
  const sp={aktiverPlanet:start,forschung:{},planeten:{[start]:{schiffe:{spionagesonde:15},ressourcen:{tritium:2000}}}};
  const befehle=[],berichte=[];
  Object.assign(client,{verbunden:true,ich:{spielerId:ich},jetzt:()=>zeit+530000,
    zustand:{flotten:[f],universum:{systeme:{sys_2_1:{planeten:{4:{besitzer:x.besitzer}}}}}},
    befehl:async(typ,d)=>{befehle.push({typ,d});return {ok:true,flugId:'kontrolle'};}});
  const b={client,state:{kiFluege:[x]},store:{saveBotState(){}},berichte:{hole:typ=>berichte.filter(m=>m.typ===typ)},
    config:{...require('../lib/kampf-config').standard,kiOperation:true,kiKontrolle:true,angreifen:true,sondenProZiel:10},
    _spieler:()=>sp,_eigeneFlotten:()=>client.zustand.flotten,_aktiveRaids:()=>[],_kampfModus:()=>'ki',
    _ztpStatus:()=>({aktiv:false}),_sondenplatz:()=>true,_planetWechseln:async()=>true,
    api:{schiffDaten:()=>({zerstoerer:{kosten:{metall:200}}}),sondenKosten:()=>({flugzeit:30,tritium:5}),
      dist:()=>1,ausSpionage:()=>({}),simulieren:(_,n)=>({ok:true,durchlaeufe:n,quoten:{angreifer:0},bilanz:-100000})}};
  return {x,f,b,client,befehle,berichte};
}
test('Kontrollbericht: nur bestätigter Bot-Angriff wird einmal zurückgerufen',async()=>{
  for (const fall of ['bot','manuell','ohneId','andererBericht']) {
    const {x,f,b,client,befehle,berichte}=szene();
    if (fall==='ohneId') delete x.bestaetigteId;
    await op.tick(b);
    assert.equal(befehle[0].typ,'spionage');
    if (fall==='manuell') f.id='manuell';
    client.jetzt=()=>zeit+560000;
    berichte.push({typ:'spionage',zeit:client.jetzt(),flugId:fall==='andererBericht'?'anders':'kontrolle',
      zielBesitzer:x.besitzer,zielPlanetKey:key,bericht:{flotte:{},verteidigung:{},forschung:{},ressourcen:{}}});
    await op.tick(b);await op.tick(b);
    assert.equal(befehle.length,fall==='bot'?2:1,fall);
    if (fall==='bot') assert.equal(befehle[1].d.flotteId,'a');
  }
});
test('Abschluss: neue Recycler-ID, Bericht ohne Flug-ID, Mehrdeutigkeit und adaptive Bilanz',async()=>{
  const {x,f,b,client,berichte}=szene();
  const sent=[];
  b.ereignis=(art,text)=>sent.push(text);
  b.state.kiAusbeute=[50,50];
  x.recycler={ich,key,start,id:'rec',abflug:zeit,ankunft:f.ankunft+5000,vorher:[],schiffe:{recycler:2}};
  x.tf=x.platz=4000;
  const rueck={id:'neu',besitzer:ich,zweck:'recyclen-rueckflug',abflug:x.recycler.ankunft,
    startPlanetKey:key,zielPlanetKey:start,schiffe:{recycler:2},fracht:{metall:2000}};
  client.zustand.flotten=[rueck,{...rueck,id:'anders'}];
  client.jetzt=()=>zeit+610000;
  berichte.push({typ:'kampf',zeit:f.ankunft+500,eigenerAngriff:true,zielPlanetKey:key,angreiferStart:f.schiffe,
    verlusteAngreifer:{zerstoerer:3},beute:{metall:1000}});
  await op.tick(b);
  assert.equal(sent.length,0);
  client.zustand.flotten.pop();
  await op.tick(b);await op.tick(b);
  assert.equal(sent.length,1);
  assert.equal(b.state.kiErgebnisse[0].netto,2300);
  assert.equal(op.abschlag(b),50);
});
