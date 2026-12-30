/* game-data.js — Spielformeln + Kampf-Simulation 1:1 vom Server.
   Alle Daten/Formeln werden frisch von spacepioneers.net geladen (Offline-Fallback:
   lib/referenz). Kampf-Simulation nutzt die EIGENE kampf.js/kampfsimulator.js des Spiels. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const https = require('https');

const REF = path.join(__dirname, 'referenz');
const BASE = 'https://spacepioneers.net/';

const DATEIEN = [
  'data/data-universum.js', 'data/data-regeln.js', 'data/data-gebaeude.js',
  'data/data-forschung.js', 'data/data-schiffe.js', 'data/data-verteidigung.js',
  'data/data-handel.js', 'data/data-flug.js',
  'formeln/formeln-helfer.js', 'formeln/formeln-gebaeude.js',
  'formeln/formeln-schiffe.js', 'formeln/formeln-flotten.js',
  'kampf.js', 'kampfsimulator.js'
];

/* Lokalen Fallback-Pfad zu einer Remote-Datei */
function lokalPfad(remote) {
  if (remote.startsWith('data/')) return path.join(REF, 'data', path.basename(remote));
  if (remote.startsWith('formeln/')) return path.join(REF, 'formeln_' + path.basename(remote));
  return path.join(REF, remote);
}

function ladeDatei(remote) {
  return new Promise(erfuellt => {
    const req = https.get(BASE + remote, { timeout: 10000 }, res => {
      let body = '';
      res.on('data', d => { body += d; });
      res.on('end', () => {
        if (res.statusCode === 200 && body.length > 50) {
          try { fs.writeFileSync(lokalPfad(remote), body); } catch (e) { /* Cache schreiben ist optional */ }
          return erfuellt(body);
        }
        erfuellt(null);
      });
    });
    req.on('timeout', () => { req.destroy(); erfuellt(null); });
    req.on('error', () => erfuellt(null));
  });
}

const PRELUDE = `
const state = {
  forschung: {}, klasse: null,
  planeten: {}, aktiverPlanet: null,
  ki: {}, aktuellerSpieler: null, universum: null,
  flotten: [], spieler: {}, handelsposten: {}, allianzen: []
};
const location = { search: '' };
function istMenschBesitzer(b) { return !!b && b !== 'npc' && String(b).indexOf('ki:') !== 0; }
function spielerDaten(id) { return state.spieler[id] || {}; }
function mitSpieler(id, fn) { return fn(spielerDaten(id)); }
function urlaubProduktionsFaktor() { return 1; }
function allianzSteuerAbziehen(v) { return v; }
function kampfTechStufen(forschung, klasse) {
  const f = forschung || {}, k = klasse === 'krieger' ? 1 : 0;
  return { waffen: (f.waffensystem || 0) + k, schild: (f.schildsysteme || 0) + k, panzerung: (f.materialforschung || 0) + k, krieger: !!k };
}
`;

/* Wrapper-API: läuft IM Sandbox-Kontext, greift auf alle Spiel-Funktionen zu */
const API_SKRIPT = `
globalThis.api = {
  aktualisiere(d) {
    if (d.spieler) { for (const id in d.spieler) state.spieler[id] = d.spieler[id]; }
    if (d.aktuellerSpieler !== undefined) state.aktuellerSpieler = d.aktuellerSpieler;
    const ich = state.spieler[state.aktuellerSpieler];
    if (ich) {
      state.planeten = ich.planeten || {};
      state.aktiverPlanet = ich.aktiverPlanet || null;
      state.forschung = ich.forschung || {};
      state.klasse = ich.klasse || null;
    }
    if (d.flotten) state.flotten = d.flotten;
    if (d.universum) state.universum = d.universum;
    if (d.ki) state.ki = d.ki;
  },
  spieler() { return state.spieler[state.aktuellerSpieler] || null; },
  belegtPlatz(zweck) {
    return FLUG_AKTIVE_ZWECKE.includes(zweck) && !['spionage','spionage-rueckflug'].includes(zweck);
  },
  planet(key) { return (state.planeten || {})[key] || null; },
  gebaeudeDaten() { return BUILDINGS; },
  forschungDaten() { return FORSCHUNGEN; },
  schiffDaten() { return SCHIFFE; },
  verteidigungDaten() { return VERTEIDIGUNG; },
  postenDaten() { return { kurse: typeof POSTEN_KURSE !== 'undefined' ? POSTEN_KURSE : null, minimum: typeof POSTEN_MINDESTMENGE !== 'undefined' ? POSTEN_MINDESTMENGE : 1000 }; },
  schiffKosten(key, menge) { return schiffKosten(SCHIFFE[key], menge); },
  /* Höchstanzahl, die mit dem Bestand des angegebenen Planeten (Standard: aktiver)
     gebaut werden kann. Kosten hängen nur an der Robotik-Forschung (spielerweit),
     der Bestand am jeweiligen Planeten. */
  schiffMaxBaubar(key, planetKey) {
    const def = SCHIFFE[key];
    if (!def) return null;
    const p = (planetKey && state.planeten[planetKey]) || state.planeten[state.aktiverPlanet] || null;
    const r = (p && p.ressourcen) || { metall: 0, kristall: 0, tritium: 0 };
    const rf = Math.max(0.1, 1 - 0.02 * _rkForschung(rechenKontextSpieler(p), 'robotik'));
    let n = 999999;
    for (const res of ['metall', 'kristall', 'tritium']) {
      const preis = (def.kosten[res] || 0) * rf;
      if (preis > 0) n = Math.min(n, Math.floor((r[res] || 0) / preis));
    }
    return Math.max(0, Math.min(n, 99999));
  },
  schiffBauzeit(key, menge, planetKey) {
    const p = (planetKey && state.planeten[planetKey]) || state.planeten[state.aktiverPlanet] || null;
    return schiffBauzeit(SCHIFFE[key], menge || 1, p);
  },
  verteidigungKosten(key, menge) { return verteidigungKosten(VERTEIDIGUNG[key], menge); },
  gebaeudeKosten(key, planetKey) {
    const p = state.planeten[planetKey] || null;
    const rk = rechenKontextSpieler(p);
    const lvl = (p && p.gebaeude && p.gebaeude[key]) || 0;
    return gebaeudeKostenRK(rk, BUILDINGS[key], lvl);
  },
  gebaeudeBauzeit(key, planetKey) {
    const p = state.planeten[planetKey] || null;
    const rk = rechenKontextSpieler(p);
    const lvl = (p && p.gebaeude && p.gebaeude[key]) || 0;
    return bauzeitRK(rk, BUILDINGS[key], lvl);
  },
  /* Für Planungs-Ketten: Kosten/Zeit für ein BELEIBIGES Ziel-Level */
  gebaeudeKostenBei(key, planetKey, lvl) {
    const p = state.planeten[planetKey] || null;
    const rk = rechenKontextSpieler(p);
    return gebaeudeKostenRK(rk, BUILDINGS[key], lvl);
  },
  gebaeudeBauzeitBei(key, planetKey, lvl) {
    const p = state.planeten[planetKey] || null;
    const rk = rechenKontextSpieler(p);
    return bauzeitRK(rk, BUILDINGS[key], lvl);
  },
  forschungKosten(key, pk) {
    const rk = rechenKontextSpieler(state.planeten[pk || state.aktiverPlanet] || null);
    return forschungsKostenRK(rk, FORSCHUNGEN[key], (state.forschung[key]) || 0);
  },
  projektForschung(key,pk,lvl) {
    const rk=rechenKontextSpieler(state.planeten[pk]);
    return {kosten:forschungsKostenRK(rk,FORSCHUNGEN[key],lvl),sek:forschungszeitRK(rk,FORSCHUNGEN[key],lvl)};
  },
  projektEnergie(pk,gebaeude) {
    return energieRK(rechenKontextSpieler({...state.planeten[pk],gebaeude,minenLeistung:{}}));
  },
  projektMehr(pk,gebaeude,key) {
    const p={...state.planeten[pk],gebaeude,minenLeistung:{}};
    const rate=pl=>Object.values(stundenProduktionFuerPlanet(pl)).reduce((n,x)=>n+x,0);
    return rate({...p,gebaeude:{...gebaeude,[key]:(gebaeude[key] || 0)+1}})-rate(p);
  },
  forschungBauzeit(key) {
    const rk = rechenKontextSpieler(state.planeten[state.aktiverPlanet] || null);
    return forschungszeitRK(rk, FORSCHUNGEN[key], (state.forschung[key]) || 0);
  },
  energie(planetKey) {
    const p = state.planeten[planetKey] || null;
    return energieRK(rechenKontextSpieler(p));
  },
  energieNachBau(planetKey,key,stufe) {
    const p = state.planeten[planetKey];
    if (!p?.gebaeude || (key && !BUILDINGS[key])) return null;
    const gebaeude = { ...p.gebaeude };
    if (key) gebaeude[key] = stufe ?? (gebaeude[key] || 0) + 1;
    return energieRK(rechenKontextSpieler({ ...p, gebaeude, minenLeistung:{} }));
  },
  stundenProduktion(planetKey) {
    const p = state.planeten[planetKey] || null;
    return stundenProduktionFuerPlanet(p);
  },
  mehrProduktion(pk, key) {
    const p = state.planeten[pk];
    const ertrag = pl => Object.values(stundenProduktionFuerPlanet(pl)).reduce((n,x) => n+x,0);
    return ertrag({ ...p, gebaeude: { ...p.gebaeude, [key]: (p.gebaeude[key] || 0)+1 } }) - ertrag(p);
  },
  dist(vonKey, zielSys, zielPos) {
    const p = state.planeten[vonKey];
    if (!p) return null;
    return planetenEntfernung(p.sysId || vonKey.split(':')[0], p.position, zielSys, zielPos);
  },
  flugzeit(schiffe, dist, prozent, hinUndZurueck, modus) {
    const rk = rechenKontextBesitzer(state.aktuellerSpieler);
    const speed = flottenGeschwindigkeit(schiffe, rk);
    const optionen = { istRecyclen: modus === 'recyclen' };
    const fz = berechneFlugzeitMitProzent(dist, speed, prozent || 100,
      typeof flugOptionen === 'function' ? flugOptionen(schiffe, optionen) : optionen);
    let trit = tritiumMitProzent(flottenTritiumVerbrauch(schiffe, dist, rk), prozent || 100);
    // Ältere Spielversionen gewähren nur Transporten einen Jetstream.
    if (modus === 'stationieren' && jetStreamAktiv(state.aktuellerSpieler, modus, false)) {
      return { flugzeit: jetStreamFlugzeit(fz, modus), tritium: jetStreamTritium(trit, modus), geschwindigkeit: speed };
    }
    return { flugzeit: fz, tritium: Math.ceil(hinUndZurueck ? trit * 2 : trit), geschwindigkeit: speed };
  },
  transportKosten(schiffe, dist, tempo=100) {
    const f = this.flugzeit(schiffe, dist, tempo, true);
    // Neue Spielformeln unterscheiden Transport und Stationierung. Ältere
    // Versionen ignorieren das zusätzliche Argument.
    return { flugzeit: jetStreamFlugzeit(f.flugzeit, 'transport'), tritium: jetStreamTritium(f.tritium, 'transport') };
  },
  ladekapazitaet(schiffe) {
    return flottenLadekapazitaet(schiffe, rechenKontextBesitzer(state.aktuellerSpieler));
  },
  tfSicht(tf) {
    return truemmerfeldSicht(tf, rechenKontextBesitzer(state.aktuellerSpieler));
  },
  sondenKosten(n, dist) {
    const s = SCHIFFE.spionagesonde;
    const speed = schiffGeschwindigkeit(s, rechenKontextBesitzer(state.aktuellerSpieler));
    return { flugzeit: berechneFlugzeitMitProzent(dist, speed, 100, { istSpionage: true }),
      tritium: Math.ceil(dist * (s.verbrauchProParsec || 0)) * n };
  },
  saveflugKosten(schiffe, dist, prozent) {
    const rk = rechenKontextBesitzer(state.aktuellerSpieler);
    return {
      flugzeit: flottenFlugzeitMitProzent(schiffe, dist, prozent, rk),
      tritium: 2 * flottenTritiumVerbrauchMitProzent(schiffe, dist, prozent, rk)
    };
  },
  /* Kampf-Simulation — die ECHTE Spiel-Formel (kampf.js + kampfsimulator.js) */
  angriffsTypen() { return kampfsimAngreiferSchiffe(); },
  beuteRate() { return KAMPF_BEUTE_NORMAL; },
  simulieren(eingabe, durchlaeufe) { return kampfSimulieren(eingabe, durchlaeufe); },
  ausSpionage(msg) { return kampfsimAusSpionage(msg); },
  /* Minen-Optimierung: beste gleichmäßige Minenleistung (0..100, 10er-Schritte),
     damit faktor >= 1 ist (kein Energie-Defizit). Rein rechnerisch auf einer
     Planeten-Kopie — wird NICHT live geändert. */
  minenOptimal(planetKey) {
    const p0 = state.planeten[planetKey];
    if (!p0 || !p0.gebaeude) return null;
    const minen = Object.keys(BUILDINGS).filter(k => BUILDINGS[k].output && (p0.gebaeude[k] || 0) > 0);
    if (!minen.length) return null;
    const basis = energieRK(rechenKontextSpieler({ ...p0, minenLeistung:{} }));
    if (basis.faktor >= 1) return { aktiv: false, prozent: null, minen };
    for (let prozent = 90; prozent >= 0; prozent -= 10) {
      const p = JSON.parse(JSON.stringify(p0));
      p.minenLeistung = {};
      for (const k of minen) p.minenLeistung[k] = prozent;
      const e = energieRK(rechenKontextSpieler(p));
      if (e.faktor >= 1) return { aktiv: true, prozent, minen, erzeugung: e.erzeugung, verbrauch: e.verbrauch };
    }
    return { aktiv: true, prozent: 0, minen };
  },
  ausKampfbericht(msg) {
    /* Verteidiger-Vorschlag aus einem eigenen Kampfbericht (Nachkommengerüst) */
    const b = (msg && msg.bericht) || {};
    return { schiffe: b.verteidigerSchiffeUeberlebt || {}, verteidigung: b.verteidigerDefUeberlebt || {} };
  }
};
`;

let gd = null; /* { ctx, api } */
let laden = null;
let cachedTexte = null; /* { remote, t }[] — nach Erstbau caching für weitere Sandboxes (Multi-Account) */

async function baueSandbox() {
  if (!cachedTexte) {
    const texte = [];
    for (const remote of DATEIEN) {
      let t = await ladeDatei(remote);
      if (!t) {
        const lokal = lokalPfad(remote);
        if (fs.existsSync(lokal)) t = fs.readFileSync(lokal, 'utf8');
      }
      if (!t) throw new Error('Spieldaten nicht ladbar: ' + remote);
      texte.push({ remote, t });
    }
    cachedTexte = texte;
  }
  return baueSandboxAusTexten(cachedTexte);
}

function baueSandboxAusTexten(texte) {
  const ctx = vm.createContext({});
  vm.runInContext(PRELUDE, ctx, { filename: 'prelude.js' });
  for (const { remote, t } of texte) vm.runInContext(t, ctx, { filename: remote });
  vm.runInContext(API_SKRIPT, ctx, { filename: 'api.js' });
  return { ctx, api: ctx.api };
}

/* ZUSÄTZLICHE Sandbox-Instanz (eigener State pro Account). Nutzt die gecachten
   Textdaten — keine Netzwerk-Requests. */
function neuSandbox() {
  if (!cachedTexte) throw new Error('game-data noch nicht initialisiert');
  return baueSandboxAusTexten(cachedTexte);
}

/* Einmalig: Sandbox aufbauen. Fehler werfen → Aufrufer entscheidet (Bot startet ohne Formeln nicht). */
function init() {
  if (!laden) laden = baueSandbox().then(g => { gd = g; return g; });
  return laden;
}

function api() {
  if (!gd) throw new Error('game-data noch nicht initialisiert');
  return gd.api;
}

let letztesUpdate = null; /* Zeitstempel des letzten erfolgreichen Daten-Updates */

/* Update-Funktion: alle Spieldaten frisch vom Server laden (schreibt den
   Offline-Cache) und die Sandbox danach neu aufbauen. Läuft der Bot, bleiben
   seine api-Proxy-Funktionen gültig, weil sie gameData.api() neu auflösen. */
async function updateDaten() {
  const ergebnis = { geladen: 0, fehlgeschlagen: [], zeit: null };
  for (const remote of DATEIEN) {
    const t = await ladeDatei(remote);
    if (t) ergebnis.geladen++;
    else ergebnis.fehlgeschlagen.push(remote);
  }
  if (!ergebnis.geladen) throw new Error('Keine Spieldaten erreichbar (offline?)');
  /* Sandbox mit frischem Stand neu aufbauen */
  gd = null; laden = null; cachedTexte = null;
  await init();
  ergebnis.zeit = Date.now();
  letztesUpdate = ergebnis.zeit;
  return ergebnis;
}

function updateStatus() {
  return { letztesUpdate, datenAnzahl: DATEIEN.length };
}

module.exports = { init, api, neuSandbox, updateDaten, updateStatus };
