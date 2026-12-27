'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Bot } = require('../lib/bot');
const { GameClient } = require('../lib/game-client');
const { bedrohungen } = require('../lib/notfall');

const pk = 'sys_1_2:3', ziel = 'sys_2_3:4', impact = 1800000000000;
function szene(config = {}) {
  const c = new GameClient();
  c.ich = { spielerId: 'ich' };
  c.verbunden = true;
  const planet = { name: 'Gamma', schiffe: { jaeger: 12, satellit: 4 }, ressourcen: { tritium: 50 } };
  const sp = { aktiverPlanet: pk, planeten: { [pk]: planet, [ziel]: {} }, forschung: { navigationstechnik: 5 } };
  const angriff = { id: 'a', besitzer: 'test', zweck: 'angriff', zielPlanetKey: pk, ankunft: impact };
  const flotten = [angriff];
  c.zustand = { spieler: { ich: sp }, flotten };
  let jetzt = impact - 60000, gespeichert;
  c.jetzt = () => jetzt;
  const befehle = [];
  c.ws = { readyState: 1, send(text) {
    const { id, befehl } = JSON.parse(text);
    befehle.push(befehl);
    const offen = c._offen.get(id);
    clearTimeout(offen.timer);
    c._offen.delete(id);
    if (befehl.typ === 'saveflug') {
      const d = befehl.daten;
      flotten.push({ id: 'notfall', besitzer: 'ich', zweck: 'saveflug', startPlanetKey: pk,
        zielPlanetKey: `${d.zielSys}:${d.zielPos}`, schiffe: d.schiffe, geschwindigkeitsProzent: d.prozent,
        abflug: jetzt, ankunft: jetzt + 900000 });
    }
    offen.erfuellt({ ok: true, flugzeit: 900 });
  } };
  const neu = () => {
    const bot = new Bot({ config, client: c, berichte: {},
      store: { loadBotState: d => gespeichert || d, saveBotState: s => { gespeichert = structuredClone(s); } },
      api: { schiffDaten: () => ({ jaeger: { geschwindigkeit: 100 }, satellit: {} }),
        dist: () => 1, saveflugKosten: () => ({ flugzeit: 900, tritium: 30 }) } });
    bot.gestoppt = false;
    return bot;
  };
  let bot = neu();
  return { c, bot, planet, angriff, flotten, befehle, neustart() { bot = neu(); },
    tick(sek) { jetzt = impact + sek * 1000; return bot.notfallTick(); } };
}

test('Verteidigen nur mit passender frischer Aufklärung und ohne simulierte Verluste',async()=>{
  for (const fall of ['halten','verlust','unbekannt']) {
    const n=szene({strategie:{schutz:'simulation'}});
    n.angriff.schiffe={jaeger:1};n.angriff.startPlanetKey='sys_3_1:1';
    n.bot.berichte.hole=()=>fall==='unbekannt'?[]:[{zielSys:'sys_3_1',zielPos:1,zielBesitzer:'test',
      zeit:impact-40000,bericht:{forschung:{}}}];
    n.bot.api.angriffsTypen=()=>['jaeger'];
    n.bot.api.simulieren=()=>({ok:true,durchlaeufe:100,quoten:{verteidiger:1},wertVerlustVerteidiger:{metall:fall==='verlust'?50:0}});
    await n.tick(-33);
    assert.equal(n.befehle.length,fall==='halten'?0:1);
  }
});

test('Stationierung nur an eigenen unbedrohten Zielplaneten, bei Gefahr Saveflug',async()=>{
  for (const gefahr of [true,false]) {
    const n=szene({strategie:{schutz:'station',station:ziel}});
    n.bot.api.flugzeit=()=>({flugzeit:20,tritium:5});
    if (gefahr) n.flotten.push({...n.angriff,id:'b',zielPlanetKey:ziel,ankunft:impact+100000});
    await n.tick(-33);
    await n.tick(-32);
    assert.equal(n.befehle.length,1);
    assert.equal(n.befehle[0].typ,gefahr?'saveflug':'transport');
    if (!gefahr) assert.equal(n.befehle[0].daten.modus,'stationieren');
  }
});

test('Start vor -30 s, keine Doppelstarts, Rückruf exakt ab +180 s nach Neustart', async () => {
  const n = szene();
  await n.tick(-34);
  assert.equal(n.befehle.length, 0);
  await Promise.all([n.tick(-33), n.tick(-33)]);
  assert.deepEqual(n.befehle[0].daten.schiffe, { jaeger: 12 });
  n.neustart();
  await n.tick(-30);
  await n.tick(179.99);
  assert.equal(n.befehle.length, 1);
  await n.tick(180);
  await n.tick(181);
  assert.deepEqual(n.befehle.slice(1), [{ typ: 'flugAbbrechen', daten: { flotteId: 'notfall' } }]);
});

test('eigene Zeiten und zweite Welle verschieben den Rückruf', async () => {
  const n = szene({ saveVorlaufSekunden: 60, saveRueckrufMinuten: 1 });
  await n.tick(-60);
  assert.equal(n.befehle.length, 1);
  n.flotten.push({ ...n.angriff, id: 'b', ankunft: impact + 45000 });
  await n.tick(-12);
  await n.tick(60);
  assert.equal(n.befehle.length, 1);
  await n.tick(105);
  assert.equal(n.befehle[1].typ, 'flugAbbrechen');
});

test('kein Abbruch manueller, fremder oder Sammelflüge und keine freie Abbruch-API', async () => {
  for (const aenderung of [{ id: 'manuell' }, { besitzer: 'fremd' }, { sammel: true }, { zweck: 'angriff' }]) {
    const n = szene();
    await n.tick(-20);
    Object.assign(n.flotten[1], aenderung);
    await n.tick(181);
    assert.equal(n.befehle.length, 1);
    await assert.rejects(n.c.befehl('flugAbbrechen', { flotteId: 'manuell' }), /Whitelist/);
  }
});

test('Warnungen nur für echte Anflüge; Spionage, deaktivierte Automatik und fehlendes Tritium lösen nichts aus', async () => {
  const n = szene();
  n.flotten.push(...['transport', 'angriff-rueckflug', 'spionage'].map(zweck => ({ ...n.angriff, zweck })),
    { ...n.angriff, besitzer: 'ich' }, { ...n.angriff, zielPlanetKey: 'fremd' }, { ...n.angriff, ankunft: impact - 15000 });
  const liste = bedrohungen(n.c, impact - 10000)[pk];
  assert.deepEqual(liste.map(f => f.zweck), ['angriff', 'spionage']);
  assert.equal(liste[0].planet, 'Gamma');
  n.bot.config.savefluege = false;
  await n.tick(-10);
  n.bot.config.savefluege = true;
  n.planet.ressourcen.tritium = 0;
  await n.tick(-8);
  n.flotten.shift();
  n.planet.ressourcen.tritium = 500;
  await n.tick(-3);
  assert.equal(n.befehle.length, 0);
});
