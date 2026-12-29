// Lokale, vom Spiel getrennte Layout-Vorschau. Weder Konto- noch Bot-Dateien laden.
'use strict';
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { standard, felder } = require('../lib/kampf-config');
const recycling = require('../lib/recycling');
const moduleRegeln=require('../lib/module');
const root = path.join(__dirname, '../public');
const host = process.argv[2] || '127.0.0.1';
const start = Date.now();
const namen = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
const keys = namen.map((_,i) => `sys_${i+1}_1:1`);
const planeten = namen.map((name,i) => ({
  key:keys[i], name, sysId:keys[i].split(':')[0], position:Number(keys[i].split(':')[1]),
  resourcen:{metall:[125341,83511,47220,68125,21940][i],kristall:87124-i*14632,tritium:49800-i*8456},
  produktion:{metall:5400-i*883,kristall:3500-i*691,tritium:1580-i*238},
  energie:{faktor:i===2?.94:1, erzeugung:5200,verbrauch:i===2?5500:4800},
  gebaeude:{metallmine:21-i,kristallmine:19-i,tritiummine:17-i,kraftwerk:20-i,raumschiffswerft:9-i,forschungslabor:10-i*2},
  schiffe:{grosser_frachter:[84,32,55,26,12][i],zerstoerer:[138,24,0,12,0][i],spionagesonde:[141,100,0,0,0][i],recycler:5-i},
  verteidigung:{flak:31-i*4,lasergeschuetz:54-i*7},
  bauauftrag:i===1?{key:'Metallmine',fertigUm:start+1700000}:null
}));
const forschung={navigationstechnik:8,waffensystem:10,schildsysteme:9,materialforschung:10,spionagetechnik:7};
const bezeichnungen={grosser_frachter:'Mittleres Frachtschiff',zerstoerer:'Zerstörer',spionagesonde:'Spionagesonde',recycler:'Recycler',
  lasergeschuetz:'Lasergeschütz',raumschiffswerft:'Raumschiffswerft',kleiner_jaeger:'Kleiner Jäger',grosser_jaeger:'Großer Jäger'};
const daten = liste => Object.fromEntries(liste.map(key=>[key,{name:bezeichnungen[key]||key[0].toUpperCase()+key.slice(1),key,angriffErlaubt:key!=='spionagesonde'}]));
const kat={kampfFelder:felder,gebaeude:daten(Object.keys(planeten[0].gebaeude)),verteidigung:daten(['flak','lasergeschuetz']),
  forschung:daten(Object.keys(forschung)),schiffe:daten(['frachtschiff','grosser_frachter','riesenfrachter','kleiner_jaeger','grosser_jaeger','zerstoerer','schlachtschiff','imperialkreuzer','recycler','terrordrohne','megarecycler','mutterschiff','spionagesonde'])};
const zeitplaner={aktiv:true,saveflug:{start:'21:00',ende:'04:30'},angriff:Object.fromEntries('mo di mi do fr sa so'.split(' ').map(k=>[k,{start:'05:00',ende:'21:00'}]))};
const config={...standard,autoFightModus:'auto',angreifen:true,bauen:true,forschung:true,savefluege:true,saveVorlaufSekunden:30,saveRueckrufMinuten:3,saveflugStufen:[100,75,50,25,10,5],zeitplaner,
  forschungsReihenfolge:['waffensystem','schildsysteme'],intervallSekunden:60,sondenProZiel:10,maxFlugzeitSekunden:9000,maxPunkte:35000,angriffsPlanet:'Alpha',angriffsSchiffe:{grosser_frachter:10},bauPlan:{[keys[0]]:[{key:'metallmine',bis:23}]}};
const bot={gestoppt:false,pausiert:false,letzterLauf:start-12000};
const konto={id:'demo',name:'Kommandant',punkte:36184,verbunden:true,bot};
const flotten=[{zweck:'Angriff',startPlanetKey:keys[0],zielSys:'sys_42_10',zielPos:1,schiffe:{zerstoerer:17,grosser_frachter:3},abflug:start-300000,ankunft:start+2549000},
  {zweck:'Transport',startPlanetKey:keys[1],zielPlanetKey:keys[2],zielSys:planeten[2].sysId,zielPos:planeten[2].position,schiffe:{grosser_frachter:5},abflug:start-620000,ankunft:start+1650000}];
const sp={spielerName:konto.name,klasse:'krieger',punkte:konto.punkte,aktiverPlanet:keys[0],planeten,forschung,flotten,credits:12500,bedrohungen:{}};
const fluege=flotten.concat(Array.from({length:92},(_,i)=>({...flotten[i%2],zweck:['Spionage','Angriff','Rückflug','Transport'][i%4],abflug:start-i*6200000-3300000,ankunft:start-i*6200000-300000})));
const spieler=[{name:konto.name,besitzer:'demo',planeten:planeten.map(p=>({sysKey:p.sysId,pos:p.position,name:p.name}))},
  ...Array.from({length:60},(_,i)=>({besitzer:i%4?'ki:ki_'+i:'sp_'+i,name:i%4?'KI '+i:'Pilot '+i,ki:!!(i%4),
    planeten:[{sysKey:`sys_${(i*7)%46+1}_${(i*11)%23+1}`,pos:1+i%9}]}))];
const scan={ok:true,gespeichert:true,zeit:start,eigeneId:'demo',systeme:1035,planetenGesamt:12420,npcPlaneten:1035,unbewohntePlaneten:11320,spieler,
  truemmerfelder:{'sys_42_10:1':{metall:24500,kristall:9300},'sys_38_4:3':{metall:12400,kristall:8700}}};
const berichte=Array.from({length:12},(_,i)=>({id:'bericht'+i,typ:'spionage',titel:'Spionagebericht',zeit:start-90000-i*590000,
  zielSys:`sys_${42-i}_${10+i%3}`,zielPos:1+i%6,zielBesitzer:'ki:ki_'+(21+i),
  bericht:{ressourcen:planeten[i%5].resourcen,flotte:{grosser_frachter:i+2},verteidigung:{flak:i*6},forschung:{}}}));
const plan = (obj, map) => Object.entries(obj).map(([key,stufe])=>({...map[key],stufe,zeit:1200,kosten:{metall:12500,kristall:8200,tritium:1200}}));
config.transport = require('../lib/transport').standard;
config.plus=moduleRegeln.standard;
Object.assign(config,{tf:recycling.standard,autoRecyceln:false,recyclerAnzahl:10,recyclerMaxMinuten:90});
planeten[0].schiffe.megarecycler=2;
config.strategie = require('../lib/strategie').standard;
sp.fremdfluege = [{ name: 'KI · Demo', ki: true, rueckflug: true, zweck: 'angriff-rueckflug',
  start: 'sys_1_2:3', ziel: 'sys_3_4:5', ankunft: Date.now() + 3600000 }];
const api={
  strategie:{konto:'demo',profil:'standard',config:require('../lib/strategie').standard,planeten,
    zeiten:[1,24,168].map(h=>({anzahl:h,beute:10000*h,verlust:1000*h,kosten:400*h,netto:8600*h,abwehr:0,offen:0})),
    vergleich:[{name:konto.name,punkte:123456,rang:23,differenz:1,wert:1234000,slots:5,limit:10,netto:206400,produktion:planeten[0].produktion}],
    engpaesse:['Gamma: Energiemangel · Kraftwerk prüfen'],punkte:[{zeit:start,punkte:123456,rang:23}],
    muster:[{name:'KI · Demo',angriffe:3,scans:6,stunden:{17:3},zuletzt:start}],ziele:[],historie:[],entscheidungen:[],ausbau:[],telegram:'Vorschau'},
  spielerziele:{konto:'demo',ziele:spieler.filter(s=>!s.ki && s.besitzer!=='demo').flatMap(s=>s.planeten.map(p=>({name:s.name,besitzer:s.besitzer,key:`${p.sysKey}:${p.pos}`})))},
  konten:{konten:[konto],aktivesKonto:'demo'},config,katalog:kat,spielstand:sp,flugbuch:{fluege},
  status:{...konto,spielerName:konto.name,aktivesKonto:'demo',config,kampfModus:'ki',bedrohungen:{},notfallfluege:[]},
  planung:{...sp,planeten:planeten.map(p=>({...p,gebaeude:plan(p.gebaeude,kat.gebaeude)})),forschung:plan(forschung,kat.forschung),werft:Object.values(kat.schiffe)},
  angriffsplan:{eintraege:keys.map((planetKey,i)=>({id:'test'+i,planetKey,aktiv:!i,prioritaet:2,umkreis:15,abstandMinuten:i?30:5,angriffe:!i?11:0,schiffe:{grosser_frachter:10}}))},
  warteschlange:{gebaeude:{[keys[1]]:['metallmine','kraftwerk']},forschung:['schildsysteme'],schiffe:{},verteidigung:{}},
  raid:{raids:[]},'universum/scan':scan, 'bot-update/status':{ok:true,lokalSha:'Vorschau'},'update/status':{datenAnzahl:25},
  log:{eintraege:[{id:1,zeit:start,level:'info',msg:'Lokale Vorschau · keine Verbindung zum Spiel'}]}
};
api.spielerziele.ziele.slice(0,4).forEach(z=>z.inaktiv=true);
api.status.ankuenfte=flotten.map(f=>({zeit:f.ankunft,art:f.zweck}));
api.status.vorschau=true;
scan.npcSysteme=Array.from({length:20},(_,i)=>`sys_${i+1}_7`);
for (const [k,schema] of Object.entries(moduleRegeln.gruppen)) api['plus/'+k]={
  konto:'demo',schema,werte:config.plus,planeten,liste:[],prognose:[],discord:'Vorschau',push:'Vorschau'
};
api['plus/tf-discord']={konto:'demo',aktiv:false};
api['plus/inaktiv-discord']={konto:'demo',demo:true,eingerichtet:false};
api['plus/honig']={konto:'demo',demo:true,config:{...require('../lib/honig-plan').standard,modus:'lernen',planeten:[keys[0]]},
  orte:planeten,pk:keys[0],jetzt:start,anteil:95,stand:{text:'Vorschau · Beobachtung'},buch:[],profile:[],gruppen:[],perioden:[],
  fluege:[{pk:keys[0],ki:'ki:Demo',an:start+23000,art:'spionage'}]};
api.heimnetz={demo:true};
api['plus/farmdaten']={konto:'demo',orte:planeten,von:keys[0],minimum:100000,modus:'ki',angriffe:true,test:true,
  wechsel:[{art:'Inaktiv erkannt',zeit:start-3600000,name:'Orion'}],
  ziele:api.spielerziele.ziele.map((p,i)=>({...p,seit:start-(i+1)*3600000,dist:5+i,sek:95+i*15,
    freigabe:i===0,proStunde:i===0?82500:null,historie:i?[]:[{zeit:start-1200000,sieg:true,beute:84000,netto:82500,kosten:1500}]}))};
api['plus/farm'].farm=api['plus/farmdaten'];
const rollen=require('../lib/projekt').rollen;
api['plus/mission']={konto:'demo',plan:{version:0,aktiv:false,kraft:true,ziele:[{art:'bau',planet:keys[0],key:'metallmine',bis:22}]},
  orte:planeten,katalog:{bau:Object.values(kat.gebaeude),tech:Object.values(kat.forschung),schiff:Object.values(kat.schiffe),
    rolle:Object.keys(rollen).map(key=>({key,name:key}))},kosten:{metall:135000,kristall:34500},fehlt:{metall:9659},sek:4500,eta:10940,
  fortschritt:[{pk:keys[0],key:'metallmine',ist:21,bis:22}],schritte:[{pk:keys[0],name:'Metallmine',stufe:22,grund:'Ziel',kosten:{metall:135000,kristall:34500},sek:4500}]};
api['plus/kolonien']={konto:'demo',orte:planeten,start:keys[0],rollen,frei:[{key:'sys_8_1:6',felder:242,geschaetzt:true,dist:7,energie:0,tritium:0}]};
api['plus/technik']={konto:'demo',cpu:1.2,ram:118,frei:14500,laufzeit:7200,hinweise:[],dateien:[],gruppen:[]};
api['plus/minister'].wirtschaft={ziele:[300000,200000,100000],produktion:planeten[0].resourcen,plan:planeten.map(p=>({name:p.name,reihe:Array.from({length:10},(_,i)=>({key:'metallmine',l:21+i,stunden:120+i*40,kraft:20+i,energie:55,kosten:{metall:123456,kristall:34567}}))}))};
api['plus/pilot'].lage='Farming und Ausbau';
api['plus/live']={konto:'demo',werte:{punkte:36184,rang:82,slots:2,limit:8,produktion:{metall:18530,kristall:11840,tritium:6200}},
  lage:'Farming und Ausbau',lager:planeten[0].resourcen,wert:45800000,prognose:80,orte:planeten.map(p=>({pk:p.key,name:p.name,energie:230,schiffe:150})),
  fluege:flotten.map(f=>({...f,start:f.startPlanetKey,ziel:f.zielPlanetKey || f.zielSys+':'+f.zielPos})),feinde:sp.fremdfluege,
  angriffe:[],beobachtet:[],entscheidungen:[{zeit:start,text:'Transport · Reserve erreicht'}],vergleich:[{name:'Kommandant',heute:312000,gestern:214500}],
  naechste:['Nächster Lauf in einer Minute'],tipps:['Beta: Werft frei']};
api['plus/suche']=Object.fromEntries(Object.entries(moduleRegeln.gruppen).map(([k,g])=>[k,Object.values(g).map(v=>v[0])]));
const reihe=Array.from({length:24},(_,i)=>({zeit:start-(23-i)*3600000,netto:i%5?30000+i*1300:-5000,verlust:i*150,
  punkte:120000+i*150,produktion:35000+100*Math.floor(i/4),bergung:i%6?0:22000}));
api['plus/statistik']={konto:'demo',reihe,punkte:reihe,region:{sys_1_1:15000,sys_2_1:-600},angreifer:[],kompakt:api.strategie.vergleich};
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://127.0.0.1');
  res.setHeader('Cache-Control','no-store');
  if(u.pathname.startsWith('/api/')){
    res.setHeader('Content-Type','application/json; charset=utf-8');
    const k=u.pathname.slice(5);
    if(k==='plus/prognose' && req.method==='GET'){
      const p=planeten.find(p=>p.key===u.searchParams.get('planet')),key=u.searchParams.get('key');
      const stufen=[], kosten={metall:0,kristall:0,tritium:0};
      for(let i=(p?.gebaeude?.[key] || 0)+1;i<=Math.min(100,+u.searchParams.get('bis'));i++){
        const preis={metall:i*2500,kristall:i*1500,tritium:0};
        for(const r in preis) kosten[r]+=preis[r];
        stufen.push({stufe:i,preis,zeit:1200,energie:{erzeugung:5200,verbrauch:4900+100*stufen.length}});
      }
      return res.end(JSON.stringify({stufen,kosten,sekunden:stufen.length*1200}));
    }
    if(k==='recycling' && ['GET','POST'].includes(req.method)){
      let body='';
      req.on('data',d=>{body+=d; if(body.length>16384) req.destroy();});
      return req.on('end',()=>{
        const eigen=Object.fromEntries(planeten.map(p=>[p.key,{...p,ressourcen:p.resourcen}]));
        let c;
        try {
          c={...config};
          const b=JSON.parse(body||'{}');
          for (const key of ['tf','autoRecyceln','recyclerAnzahl','recyclerMaxMinuten']) if(Object.hasOwn(b,key)) c[key]=b[key];
        } catch { c=null; }
        if(!c || !recycling.gueltig(c,eigen)){
          res.statusCode=400;
          return res.end(JSON.stringify({fehler:'Recycling-Grenzen und eigene Startplaneten prüfen.'}));
        }
        const p=recycling.plan({
          config:c,state:{},_spieler:()=>({planeten:eigen}),_eigeneFlotten:()=>[],_aktiveRaids:()=>[],
          _freieFlottenplaetze:()=>6,_ztpStatus:()=>({aktiv:false}),
          client:{verbunden:true,jetzt:Date.now,tfStand:Date.now(),zustand:{universum:scan}},
          api:{dist:(pk,sys)=>Math.abs(keys.indexOf(pk)-(sys.endsWith('_10')?0:2))+1,tfSicht:x=>x,
            ladekapazitaet:s=>(s.recycler||0)*25000+(s.megarecycler||0)*250000,
            flugzeit:(s,d)=>({flugzeit:d*(s.recycler?1500:900),tritium:d*((s.recycler||0)*68+(s.megarecycler||0)*58)})}
        });
        return res.end(JSON.stringify({...p,konto:'demo',anzahl:p.ziele.length}));
      });
    }
    if(req.method!=='GET' && k!=='universum/scan'){
      res.statusCode=403;
      return res.end(JSON.stringify({fehler:'Vorschau – keine Änderungen oder Spielbefehle.'}));
    }
    if(k==='plus/farmdaten'){
      const i=Math.max(0,keys.indexOf(u.searchParams.get('start')));
      return res.end(JSON.stringify({...api[k],von:keys[i],ziele:api[k].ziele.map(p=>({...p,dist:p.dist+i,sek:p.sek+15*i}))}));
    }
    if(k==='berichte'){
      const liste=u.searchParams.get('typ')==='kampf'?[{id:'k1',zeit:start-200000,typ:'kampf',titel:'Kampfbericht',zielSys:'sys_42_10',zielPos:1,eigenerAngriff:true,sieger:true,beute:planeten[2].resourcen}]:berichte;
      return res.end(JSON.stringify({konto:'demo',berichte:liste,ids:liste.map(b=>b.id)}));
    }
    return res.end(JSON.stringify(api[k] || {}));
  }
  const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(!/^[\w-]+\.(html|css|js|json|png)$/.test(file)||!fs.existsSync(path.join(root,file))){res.writeHead(404);return res.end();}
  if(file.endsWith('.png')){res.setHeader('Content-Type','image/png');return res.end(fs.readFileSync(path.join(root,file)));}
  res.setHeader('Content-Type',({js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'})[file.split('.')[1]]+'; charset=utf-8');
  let text=fs.readFileSync(path.join(root,file),'utf8');
  if(file==='index.html')text=text.replace('<body>','<body><div class="demo-streifen">TESTANSICHT · Beispieldaten · Keine Spielverbindung · Änderungen werden nicht gespeichert</div>')
    .replace('<title>','<title>VORSCHAU · ').replace('</body>',`<script>
      document.querySelectorAll('#btn-spiel-oeffnen,#btn-anmelden-offen,#btn-konto-neu,#btn-login,.bot-schalter button,#btn-einmal,#seite-zentrale .steuerleiste button').forEach(b=>b.disabled=true);
      </script></body>`);
  res.end(text);
}).listen(8799,host,()=>console.log(`Testansicht http://${host}:8799`));
