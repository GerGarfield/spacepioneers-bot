/* test/saveflug-zeit.test.js — Regressionstest zum Saveflug-Zeit-Gate:
   1) Geplanter Saveflug wird ABGEBROCHEN (nicht gestartet), wenn Hin- + Rückflug
      (+ Puffer) nicht bis zum Ende der Nachtruhe (Fenster-Ende) schaffen.
   2) Schafft es die Reise, wird gestartet — mit rueckAbTs/ankunftAt, damit der
      Rückflug pünktlich zum Fenster-Ende zu Hause ist.
   Aufruf: node test/saveflug-zeit.test.js */
'use strict';
const assert = require('assert');
const { Bot } = require('../lib/bot');

function machBot({ flugzeitSek, minBisEnde }) {
  const jetzt = new Date();
  const fmt = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  /* Fenster: läuft seit 60 min, endet in minBisEnde min (deckt "jetzt" immer ab) */
  const start = new Date(jetzt.getTime() - 60 * 60000);
  const ende = new Date(jetzt.getTime() + minBisEnde * 60000);
  const pk1 = 'sys_1_1:1', pk2 = 'sys_2_2:2';
  const planet = key => ({
    name: key, sysId: key.split(':')[0], position: Number(key.split(':')[1]),
    gebaeude: {}, ressourcen: { metall: 0, kristall: 0, tritium: 1000 },
    schiffe: { grosser_frachter: 10 }, bauauftrag: null
  });
  const sp = {
    spielerName: 'Test', aktiverPlanet: pk1, punkte: { gesamt: 0 },
    forschung: { navigationstechnik: 20 },
    planeten: { [pk1]: planet(pk1), [pk2]: planet(pk2) }
  };
  const aufrufe = [];
  const state = {
    exclusions: [], savefluege: [], blockers: [], alphaBauWechsel: 'raumschiffswerft',
    letzterLauf: 0, gespaht: {}, minenLeistung: {},
    warteschlange: { forschung: [], gebaeude: {}, schiffe: {}, verteidigung: {} }
  };
  const bot = new Bot({
    config: {
      savefluege: true, saveflugStufen: [100, 75, 50, 25, 10, 5],
      zeitplaner: { aktiv: true, angriff: {}, saveflug: { start: fmt(start), ende: fmt(ende) } }
    },
    store: { loadBotState: () => state, saveBotState: () => {} },
    client: {
      zustand: { spieler: { sp1: sp }, flotten: [] },
      ich: { spielerId: 'sp1' }, zeitversatz: 0,
      befehl: async (typ, daten) => {
        aufrufe.push({ typ, daten });
        if (typ === 'planetWechseln') sp.aktiverPlanet = daten.planet;
        return { ok: true };
      }
    },
    api: {
      aktualisiere: () => {},
      dist: () => 1000,
      flugzeit: () => ({ tritium: 100, flugzeit: flugzeitSek })
    },
    berichte: { addNeu: () => [] },
    kontoId: 'konto_1'
  });
  return { bot, aufrufe, state, pk1, pk2 };
}

(async () => {
  /* --- Fall 1: zu wenig Zeit bis Fenster-Ende → START WIRD ABGEBROCHEN ---
     20 min Flug → 40 min Hin+Zurück + 10 min Puffer = 50 min > 30 min Fenster-Rest */
  {
    const { bot, aufrufe, state, pk1, pk2 } = machBot({ flugzeitSek: 1200, minBisEnde: 30 });
    const meldungen = [];
    await bot._pruefeSaveflugGeplant(m => meldungen.push(m));
    assert.strictEqual(aufrufe.length, 0, 'kein einziger Befehl an das Spiel (Start abgebrochen)');
    assert.strictEqual(state.savefluege.length, 0, 'kein Saveflug-Eintrag angelegt');
    assert.ok(state.blockers.includes('saveflug-geplant-zeit-' + pk1), 'Blocker für Planet 1');
    assert.ok(state.blockers.includes('saveflug-geplant-zeit-' + pk2), 'Blocker für Planet 2');
    assert.ok(meldungen.some(m => /ABGEBROCHEN/.test(m)), 'klare Abbruch-Meldung an die UI');
    console.log('✓ Fall 1: zu wenig Zeit bis Nachtruhe-Ende → Saveflug-Start abgebrochen, einmal gemeldet');
  }

  /* --- Fall 2: genug Zeit → Start mit rueckAbTs (Rückflug kommt pünktlich zum Fenster-Ende) ---
     20 min Flug → 40 min + 10 min Puffer = 50 min ≤ 240 min Fenster-Rest */
  {
    const { bot, aufrufe, state } = machBot({ flugzeitSek: 1200, minBisEnde: 240 });
    await bot._pruefeSaveflugGeplant(() => {});
    const saveflüge = aufrufe.filter(a => a.typ === 'saveflug');
    assert.ok(saveflüge.length >= 1, 'mindestens ein Saveflug gestartet');
    assert.strictEqual(state.savefluege.length, saveflüge.length, 'ein Eintrag pro gestarteter Saveflug');
    for (const s of state.savefluege) {
      assert.strictEqual(s.geplant, true, 'als geplant markiert');
      assert.ok(s.rueckAbTs != null && s.rueckAbTs > Date.now(), 'rueckAbTs in der Zukunft');
      assert.ok(s.ankunftAt != null && s.ankunftAt < s.rueckAbTs, 'Ankunft vor Rückflug-Start');
    }
    console.log('✓ Fall 2: genug Zeit → Saveflug gestartet, Rueckflug-zeitpunkt vor Fenster-Ende geplant');
  }

  /* --- Fall 3: Tritium fehlt weiterhin → alter Tritium-Blocker (kein Zeit-Blocker) --- */
  {
    const { bot, aufrufe, state, pk1 } = machBot({ flugzeitSek: 1200, minBisEnde: 240 });
    /* Tritium auf 0 → keine Stufe bezahlbar */
    for (const k in bot._spieler().planeten) bot._spieler().planeten[k].ressourcen.tritium = 0;
    await bot._pruefeSaveflugGeplant(() => {});
    assert.strictEqual(aufrufe.length, 0, 'kein Befehl ohne Tritium');
    assert.ok(state.blockers.some(b => b.startsWith('saveflug-geplant-tritium')), 'Tritium-Blocker wie bisher');
    assert.ok(!state.blockers.some(b => b.includes('saveflug-geplant-zeit')), 'kein Zeit-Blocker, wenn Tritium das eigentliche Problem ist');
    console.log('✓ Fall 3: fehlendes Tritium → weiterhin Tritium-Blocker (kein Zeit-Fehlalarm)');
  }

  console.log('\nAlle 3 Fälle bestanden — Saveflug-Zeit-Gate verifiziert.');
})().catch(e => { console.error('FEHLER:', e.message); process.exit(1); });