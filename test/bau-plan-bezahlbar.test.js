/* test/bau-plan-beahlbar.test.js — Regressionstest zum Bau-Plan-Spam-Fix:
   Ein expliziter Bau-Plan darf NIEMALS 'bauen'-Befehle an das Spiel senden,
   solange dem Planeten die Ressourcen fehlen (nur einmal melden, dann warten).
   Aufruf: node test/bau-plan-bezahlbar.test.js */
'use strict';
const assert = require('assert');
const { Bot } = require('../lib/bot');

const KOSTEN = { metall: 1000, kristall: 0, tritium: 0 };   /* Mock: jedes Gebäude 1000 Metall */

function planetMock(key, name, gebaeude, ressourcen) {
  const i = key.lastIndexOf(':');
  return {
    name, sysId: key.slice(0, i), position: Number(key.slice(i + 1)),
    gebaeude, ressourcen, schiffe: {}, bauauftrag: null
  };
}

function mockBot({ bauPlan, planeten, alphaZiel }) {
  const aufrufe = [];
  const sp = {
    spielerName: 'Test', aktiverPlanet: Object.keys(planeten)[0],
    punkte: { gesamt: 0 }, forschung: {}, planeten
  };
  const state = {
    exclusions: [], savefluege: [], blockers: [], alphaBauWechsel: 'raumschiffswerft',
    letzterLauf: 0, gespaht: {}, minenLeistung: {},
    warteschlange: { forschung: [], gebaeude: {}, schiffe: {}, verteidigung: {} }
  };
  const bot = new Bot({
    config: {
      bauen: true, bauPlan: bauPlan || {}, angriffsPlanet: 'Alpha',
      forschung: false, savefluege: false, angreifen: false, alphaZiel: alphaZiel || null
    },
    store: { loadBotState: () => state, saveBotState: () => {} },
    client: {
      zustand: { spieler: { sp1: sp }, flotten: [] },
      ich: { spielerId: 'sp1' },
      befehl: async (typ, daten) => {
        aufrufe.push({ typ, daten });
        if (typ === 'planetWechseln') sp.aktiverPlanet = daten.planet;
        return { ok: true };
      }
    },
    api: {
      aktualisiere: () => {},
      gebaeudeKosten: () => Object.assign({}, KOSTEN),
      energie: () => ({ faktor: 1.2 }),
      energieNachBau: () => ({ erzeugung:120, verbrauch:100, faktor:1 }),
      stundenProduktion: () => ({ metall: 100, kristall: 10, tritium: 1 })
    },
    berichte: { addNeu: () => [] },
    kontoId: 'konto_1'
  });
  return { bot, aufrufe, sp, state };
}

const alphaKey = 'sys_1_1:1';
const gammaKey = 'sys_3_1:1';

(async () => {
  /* --- Fall 1: Bau-Plan unbezahlbar → KEIN Befehl an das Spiel (der Spam-Fix) --- */
  {
    const { bot, aufrufe, state } = mockBot({
      bauPlan: { [alphaKey]: [{ key: 'raumschiffswerft', bis: 12 }] },
      planeten: { [alphaKey]: planetMock(alphaKey, 'Alpha', { raumschiffswerft: 9 }, { metall: 0, kristall: 0, tritium: 0 }) }
    });
    const meldungen = [];
    await bot._pruefeBau(m => meldungen.push(m));
    assert.strictEqual(aufrufe.length, 0, 'unbezahlbarer Bau-Plan darf keinen Befehl senden');
    assert.ok(state.blockers.includes('plan-bau-' + alphaKey + '-raumschiffswerft'), 'Blocker muss gemeldet (einmalig) sein');
    assert.strictEqual(meldungen.length, 1, 'genau eine Meldung an die UI');
    console.log('✓ Fall 1: unbezahlbarer Bau-Plan → kein Spiel-Befehl, einmal gemeldet');
  }

  /* --- Fall 2: Bau-Plan bezahlbar → genau EIN Bau-Befehl (max. 1 pro Lauf) --- */
  {
    const { bot, aufrufe } = mockBot({
      bauPlan: { [alphaKey]: [{ key: 'raumschiffswerft', bis: 12 }] },
      planeten: { [alphaKey]: planetMock(alphaKey, 'Alpha', { raumschiffswerft: 9 }, { metall: 5000, kristall: 0, tritium: 0 }) }
    });
    await bot._pruefeBau(() => {});
    const bauen = aufrufe.filter(a => a.typ === 'bauen');
    assert.strictEqual(bauen.length, 1, 'genau ein bauen-Befehl');
    assert.strictEqual(bauen[0].daten.key, 'raumschiffswerft');
    console.log('✓ Fall 2: bezahlbarer Bau-Plan → genau ein bauen-Befehl (raumschiffswerft)');
  }

  /* --- Fall 3: Bau-Plan erfüllt (Level erreicht) → nichts tun --- */
  {
    const { bot, aufrufe } = mockBot({
      bauPlan: { [alphaKey]: [{ key: 'raumschiffswerft', bis: 12 }] },
      planeten: { [alphaKey]: planetMock(alphaKey, 'Alpha', { raumschiffswerft: 12 }, { metall: 999999, kristall: 0, tritium: 0 }) }
    });
    await bot._pruefeBau(() => {});
    assert.strictEqual(aufrufe.filter(a => a.typ === 'bauen').length, 0, 'erfüllter Plan → kein Befehl');
    console.log('✓ Fall 3: erfüllter Bau-Plan → kein Befehl');
  }

  /* --- Fall 4: unbezahlbarer Plan-Planet blockiert andere Kolonien NICHT
         (Gamma braucht dafuer einen EXPLIZITTEN Plan — ohne Plan wird nicht gebaut) --- */
  {
    const { bot, aufrufe } = mockBot({
      bauPlan: {
        [alphaKey]: [{ key: 'raumschiffswerft', bis: 12 }],
        [gammaKey]: [{ key: 'metallmine', bis: 6 }]
      },
      planeten: {
        [alphaKey]: planetMock(alphaKey, 'Alpha', { raumschiffswerft: 9 }, { metall: 0, kristall: 0, tritium: 0 }),
        [gammaKey]: planetMock(gammaKey, 'Gamma', { metallmine: 5, kristallmine: 5, tritiummine: 2 }, { metall: 5000, kristall: 0, tritium: 0 })
      }
    });
    await bot._pruefeBau(() => {});
    const bauen = aufrufe.filter(a => a.typ === 'bauen');
    assert.strictEqual(bauen.length, 1, 'nur Gamma baut');
    assert.strictEqual(bauen[0].daten.key, 'metallmine', 'Gamma: explizit eingeplanter Plan-Eintrag (metallmine)');
    console.log('✓ Fall 4: unbezahlbarer Plan-Planet lässt andere Kolonien weiterbauen (expliziter Plan)');
  }

  /* --- Fall 5: Regression Alpha-Standard-Pfad (ohne Bau-Plan) bleibt gegated --- */
  {
    const { bot, aufrufe } = mockBot({
      alphaZiel: { raumschiffswerft: 12, produktionsanlage: 12 },
      planeten: { [alphaKey]: planetMock(alphaKey, 'Alpha', { raumschiffswerft: 9, produktionsanlage: 9 }, { metall: 0, kristall: 0, tritium: 0 }) }
    });
    await bot._pruefeBau(() => {});
    assert.strictEqual(aufrufe.filter(a => a.typ === 'bauen').length, 0, 'Alpha-Pfad ohne Ressourcen → kein Befehl');
    console.log('✓ Fall 5: Alpha-Standard-Pfad bleibt korrekt gegated');
  }

  /* --- Fall 6: Kolonie OHNE Bau-Plan → es wird NIEMALS automatisch gebaut
         (Regression: frühere Auto-Minen-Auffüllung baute ungefragt auf Gamma) --- */
  {
    const { bot, aufrufe } = mockBot({
      bauPlan: {},
      planeten: {
        [gammaKey]: planetMock(gammaKey, 'Gamma', { metallmine: 5, kristallmine: 5, tritiummine: 2 }, { metall: 999999, kristall: 999999, tritium: 999999 })
      }
    });
    await bot._pruefeBau(() => {});
    assert.strictEqual(aufrufe.length, 0, 'ohne Bau-Plan darf kein einziger Befehl (bauen/planetWechseln) gesendet werden');
    console.log('✓ Fall 6: Kolonie ohne Bau-Plan → gar kein Bau (kein Auto-Minen-Fallback mehr)');
  }

  console.log('\nAlle 6 Fälle bestanden — Bau-Plan-Spam-Fix + „nur Ausgewähltes bauen" verifiziert.');
})().catch(e => { console.error('FEHLER:', e.message); process.exit(1); });
