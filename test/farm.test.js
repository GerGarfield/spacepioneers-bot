'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const farm=require('../lib/farm');
const fs=require('node:fs');
const path=require('node:path');
test('Scanner erkennt Wechsel über Neustarts, trennt fehlende Daten von Rückkehr und behält die früheste Beobachtung',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'nebula-farm-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const planeten={1:{besitzer:'sp_a'},2:{besitzer:'sp_b'}};
  const meta={inaktiv:true,stand:Date.now()};
  const k={config:{plus:{}},sStore:{pfade:{dir}},client:{ich:{spielerId:'sp_ich'},spielerMeta:{sp_a:meta},
    zustand:{spieler:{sp_ich:{planeten:{}}},universum:{systeme:{sys_1_1:{planeten}}}}}};
  farm.beobachten(k,1000);
  assert.deepEqual(k.beobachtung.liste,[]);
  assert.equal(k.beobachtung.seit.sp_a,1000);
  delete k.beobachtung;
  meta.inaktiv=false;
  planeten[2].besitzer='sp_c';
  planeten[3]={besitzer:'sp_a'};
  farm.beobachten(k,2000);
  assert.equal(k.beobachtung.seit.sp_a,1000);
  assert.deepEqual(k.beobachtung.liste.map(e=>e.art),['Besitzerwechsel','Neue Kolonie']);
  meta.aktivBestaetigt=true;
  delete planeten[3];
  farm.beobachten(k,3000);
  assert.equal(k.beobachtung.seit.sp_a,undefined);
  assert.deepEqual(k.beobachtung.liste.slice(0,2).map(e=>e.art),['Wieder aktiv','Planet weggefallen']);
});

test('Netto je Flugstunde erfordert passende Besitzer und bekannte Flugkosten',()=>{
  const key='sys_1_1:2', e={key,zeit:100000,typ:'raid',besitzer:'sp_a',netto:12000,dauer:1800000,kosten:400,sieg:true};
  const bot={config:{plus:{},kiScanMin:5},state:{gespaht:{}},chronik:{ereignisse:[e]}};
  assert.equal(farm.analyse(bot,110000)(key,'sp_a').proStunde,24000);
  assert.equal(farm.analyse(bot,110000)(key,'sp_b').historie.length,0);
  delete e.kosten;
  assert.equal(farm.analyse(bot,110000)(key,'sp_a').proStunde,null);
});
