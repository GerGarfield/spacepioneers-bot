/* raid.js — Gespeicherte Raid-Automationen: Recycler zuerst, Angriffsflotte
   zeitversetzt, damit sie KURZ VOR den Recyclern am Ziel eintrifft.
   Zeitrechnung mit den echten Spiel-Formeln (game-data.js). */
const fs = require('fs');
const path = require('path');
const log = require('./logger');

const RAID_FILE = path.join(process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'raids.json');
const STANDARDS = { leadSekunden: 60, recyclerProzent: 100, angriffProzent: 100, sonden: 10, siegSchwelle: 50 };
const TAGS = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'];   /* Index = Date.getDay() */
const TAG_NAMEN = { so: 'Sonntag', mo: 'Montag', di: 'Dienstag', mi: 'Mittwoch', do: 'Donnerstag', fr: 'Freitag', sa: 'Samstag' };

function lade() {
  try { return JSON.parse(fs.readFileSync(RAID_FILE, 'utf8')); } catch (e) { return []; }
}
function speichere(plaene) {
  const tmp = RAID_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(plaene, null, 1), 'utf8');
  fs.renameSync(tmp, RAID_FILE);
}

const plaene = lade();
const laufend = new Set();
function verbraucht(p) {
  if (p.zeitplan) Object.assign(p.zeitplan,{aktiv:false,abgeschlossen:true,faelligUm:null,wiederholen:'einmal'});
}
function abschliessen(p) {
  p.status='fertig';
  p.fertig=Date.now();
  p.hinweis=null;
  verbraucht(p);
}
// Ältere Builds hielten abgeschickte Aufträge bis zur letzten fremden Rückkehr aktiv.
for (const p of plaene) {
  if (p.status==='aktiv' && p.schritte?.length && p.schritte.every(s=>s.gesendet && s.ergebnis?.ok)) abschliessen(p);
  if (p.status==='aktiv' && p.schritte?.some(s=>s.gesendet && !s.ergebnis?.ok)) p.status='fehlgeschlagen';
  if (p.zeitplan) p.zeitplan.wiederholen='einmal';
  if (p.status!=='gespeichert') verbraucht(p);
}

function hole(id) { return plaene.find(p => p.id === id) || null; }

/* Zeitplan-block normalisieren (Wochentag, Uhrzeit, Wiederholung) */
function zeitplanNeu(daten) {
  const z = (daten && daten.zeitplan) || {};
  const uhr = /^([01]?\d|2[0-3]):[0-5]\d$/.test(z.uhrzeit || '') ? z.uhrzeit : '18:00';
  return {
    aktiv: !!z.aktiv,
    wochentag: TAGS.includes(z.wochentag) ? z.wochentag : 'mo',
    uhrzeit: uhr,
    wiederholen: 'einmal',
    faelligUm: null   /* wird lazy berechnet */
  };
}

/* Nächster künftiger Startzeitpunkt (Timestamp) laut Zeitplan */
function naechsterStartTs(p, von) {
  const z = p.zeitplan || {};
  if (!z.aktiv) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(z.uhrzeit || '');
  const td = TAGS.indexOf(z.wochentag);
  if (!m || td < 0) return null;
  const d = new Date(von);
  d.setDate(d.getDate() + ((td - d.getDay() + 7) % 7));
  d.setHours(+m[1], +m[2], 0, 0);
  if (d.getTime() <= von) d.setDate(d.getDate() + 7);
  return d.getTime();
}

function zeitplanLabel(p) {
  const z = p.zeitplan || {};
  const t = TAG_NAMEN[z.wochentag] || z.wochentag;
  return t + ' ' + (z.uhrzeit || '?') + ' · einmalig';
}

/* Passt der Raid ins aktuelle Zeitplaner-Fenster?
   { ok } | { ok:false, warten:true, wartenBis } (Fenster starts noch) | { ok:false, grund } */
function zeitplanerPasst(p, api, config) {
  const zt = config && config.zeitplaner;
  const jetzt = Date.now();
  if (!zt || !zt.aktiv) return { ok: true };   /* Zeitplaner aus → keine Einschränkung */
  const d = new Date(jetzt);
  const tag = TAGS[d.getDay()];
  const ang = (zt.angriff || {})[tag] || {};
  const zuMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const min = d.getHours() * 60 + d.getMinutes();
  const aS = zuMin(ang.start), aE = zuMin(ang.ende);
  if (aS == null || aE == null || aS === aE) return { ok: false, grund: 'Ungültiges Angriffsfenster für ' + (TAG_NAMEN[tag] || tag) };
  const imFenster = aS < aE ? (min >= aS && min < aE) : (min >= aS || min < aE);
  if (!imFenster) {
    /* Fenster starts heute noch → warten bis Fenster-Start */
    const d2 = new Date(d); d2.setHours(Math.floor(aS / 60), aS % 60, 0, 0);
    if (aS > min && d2.getTime() > jetzt) return { ok: false, warten: true, wartenBis: d2.getTime() };
    return { ok: false, grund: 'außerhalb des Angriffsfensters (' + (ang.start || '?') + '–' + (ang.ende || '?') + ' Uhr)' };
  }
  const minBisEnde = aE > min ? aE - min : 1440 - min + aE;
  /* Rückflug-Check: Hin+Rück (längste Flotte) + Lead + 10 min Kampf-Puffer vor Fenster-Ende */
  const distR = api.dist(p.startPlanetKey, p.zielSys, p.zielPos);
  if (distR === null) return { ok: false, grund: 'Startplanet unbekannt: ' + p.startPlanetKey };
  try {
    let benoetigtS = 0;
    if (summe(p.recyclerSchiffe) > 0) benoetigtS = Math.max(benoetigtS, api.flugzeit(p.recyclerSchiffe, distR, p.recyclerProzent, true, 'recyclen').flugzeit || 0);
    if (summe(p.angriffSchiffe) > 0) benoetigtS = Math.max(benoetigtS, api.flugzeit(p.angriffSchiffe, distR, p.angriffProzent, true).flugzeit || 0);
    benoetigtS = benoetigtS * 2 + (p.leadSekunden || 0) + 600;
    if (benoetigtS > minBisEnde * 60) {
      return { ok: false, grund: 'Rückflug nicht mehr vor ' + ang.ende + ' Uhr schaffbar (braucht ~' + Math.round(benoetigtS / 60) + ' min, Fenster schließt in ' + minBisEnde + ' min)' };
    }
  } catch (e) { return { ok: false, grund: 'Zeit-Check fehlgeschlagen: ' + e.message }; }
  return { ok: true };
}

/* Plan aus dem Web-UI anlegen. Validierung der Schiffe passiert erst beim Start
   (Bestand kann sich ändern) — hier nur Struktur + Zeitprüfung mit ACTUELLEM Stand.
   ablauf: 'spionage' (Standard) = Sonden → Bericht → Sieg-Check → Angriff bei Erfolg
           'direkt'  = klassisch: Recycler + Angriff nach festem Zeitplan */
async function erstelle(daten, api, kontoId) {
  const ablauf = daten.ablauf === 'direkt' ? 'direkt' : 'spionage';
  const p = {
    id: 'raid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    konto: kontoId || null,
    name: (daten.name || '').slice(0, 60) || ('Raid ' + daten.zielSys + ':' + daten.zielPos),
    zielSys: daten.zielSys, zielPos: Number(daten.zielPos),
    startPlanetKey: daten.startPlanetKey,
    recyclerSchiffe: daten.recyclerSchiffe || {},
    angriffSchiffe: daten.angriffSchiffe || {},
    recyclerProzent: clamp(daten.recyclerProzent, STANDARDS.recyclerProzent),
    angriffProzent: clamp(daten.angriffProzent, STANDARDS.angriffProzent),
    leadSekunden: clamp(daten.leadSekunden, STANDARDS.leadSekunden, 5, 3600),
    zielBeschreibung: daten.zielBeschreibung || '',
    ablauf,
    sonden: clamp(daten.sonden, STANDARDS.sonden, 1, 100),
    siegSchwelle: clamp(daten.siegSchwelle, STANDARDS.siegSchwelle, 1, 100),
    zeitplan: zeitplanNeu(daten),
    status: 'gespeichert',   // gespeichert | aktiv | fertig | fehlgeschlagen
    erstellt: Date.now(),
    schritte: [],             // { typ, faelligUm, gesendet, ergebnis }
    phase: null,              // nur Spionage-Modus: sonden | bericht | siegcheck | angriff
    siegCheck: null,          // { chance, schwelle, ok, zeit }
    sondenGesendetAm: null,
    sondenAnkunftErwartet: null,
    sondenStartKey: null,
    spionageBerichtId: null,
    hinweis: null
  };
  if (!/^sys_\d+_\d+$/.test(p.zielSys) || !(p.zielPos >= 1 && p.zielPos <= 12)) throw new Error('Ungültiges Ziel');
  if (ablauf === 'spionage') {
    /* Recycler optional — die Angriffsflotte ist das Ziel des Ganzen */
    if (summe(p.angriffSchiffe) === 0) throw new Error('Angriffsflotte erforderlich (Recycler ist optional)');
  } else {
    if (summe(p.recyclerSchiffe) + summe(p.angriffSchiffe) === 0) throw new Error('Mindestens ein Schiff auswählen');
    const zeit = pruefeUndBerechne(p, api);
    if (zeit.fehler) throw new Error(zeit.fehler);
  }
  p.zeitplan.faelligUm = naechsterStartTs(p, Date.now());
  plaene.push(p);
  speichere(plaene);
  return p;
}

function clamp(v, fallback, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}
function summe(o) { let s = 0; for (const k in o || {}) s += o[k] || 0; return s; }

/* Flugzeiten berechnen (echte Formeln) → { recyclerAnkunft, angriffAnkunft, angriffAbflugUm, fehler } */
function pruefeUndBerechne(p, api) {
  const jetzt = Date.now();
  const distR = api.dist(p.startPlanetKey, p.zielSys, p.zielPos);
  if (distR === null) return { fehler: 'Startplanet unbekannt: ' + p.startPlanetKey };
  if (summe(p.recyclerSchiffe) === 0 || summe(p.angriffSchiffe) === 0) return { fehler: 'Recycler UND Angriffsflotte werden für die Zeitrechnung gebraucht' };
  const fr = api.flugzeit(p.recyclerSchiffe, distR, p.recyclerProzent, true, 'recyclen');
  const fa = api.flugzeit(p.angriffSchiffe, distR, p.angriffProzent, true);
  const tRecyclerStart = jetzt;
  const tRecyclerAnkunft = tRecyclerStart + fr.flugzeit * 1000;
  const tAngriffAnkunft = tRecyclerAnkunft - p.leadSekunden * 1000;
  const tAngriffStart = tAngriffAnkunft - fa.flugzeit * 1000;
  if (tAngriffStart < jetzt - 2000) {
    return { fehler: 'Angriffsflotte muss ' + Math.round((jetzt - tAngriffStart) / 1000) + ' s FRÜHER abgeflogen sein — Ziel zu weit/nah für diesen Lead. Lead anpassen oder Recycler später starten.' };
  }
  return { recyclerStart: tRecyclerStart, recyclerAnkunft: tRecyclerAnkunft, angriffAnkunft: tAngriffAnkunft, angriffStart: tAngriffStart, dist: distR, flugzeitRecycler: fr, flugzeitAngriff: fa };
}

/* Raid starten: Spionage-Modus → Phasenmaschine; sonst Schritt-Zeitpunkte fixieren. */
function starte(id, api) {
  const p = hole(id);
  if (!p) throw new Error('Raid nicht gefunden');
  if (p.status === 'aktiv') throw new Error('Raid läuft bereits');
  if (p.status === 'fertig') throw new Error('Raid bereits ausgeführt. Bitte neu anlegen.');
  if (p.offenerStart) throw new Error('Unbestätigter Start. Flugbuch prüfen und bei Bedarf neu anlegen.');
  if (p.ablauf === 'spionage') {
    if (summe(p.angriffSchiffe) === 0) throw new Error('Angriffsflotte fehlt');
    verbraucht(p);
    p.status = 'aktiv';
    p.phase = 'sonden';
    p.schritte = [];
    p.hinweis = null;
    p.gestartet = Date.now();
    p.siegCheck = null;
    p.spionageBerichtId = null;
    p.sondenGesendetAm = null;
    p.sondenAnkunftErwartet = null;
    speichere(plaene);
    log.aktion('🕵 Raid „' + p.name + '“ gestartet (Spionage-First → Sieg-Check → Angriff)');
    return p;
  }
  const zeit = pruefeUndBerechne(p, api);
  if (zeit.fehler) throw new Error(zeit.fehler);
  verbraucht(p);
  p.status = 'aktiv';
  p.hinweis = null;
  p.gestartet = Date.now();
  p.schritte = [
    { typ: 'recyceln', faelligUm: zeit.recyclerStart, gesendet: false, ergebnis: null },
    { typ: 'angriff', faelligUm: zeit.angriffStart, gesendet: false, ergebnis: null }
  ];
  p.planUebersicht = {
    dist: zeit.dist,
    recyclerFlugzeit: zeit.flugzeitRecycler, angriffFlugzeit: zeit.flugzeitAngriff,
    recyclerStart: zeit.recyclerStart, recyclerAnkunft: zeit.recyclerAnkunft, angriffAnkunft: zeit.angriffAnkunft
  };
  speichere(plaene);
  log.aktion('Raid gestartet: ' + p.name + ' → ' + p.zielSys + ':' + p.zielPos + ' (Angriff ' + new Date(zeit.angriffStart).toLocaleTimeString('de') + ', Recycler ' + new Date(zeit.recyclerStart || Date.now()).toLocaleTimeString('de') + ')');
  return p;
}

/* Bot-Tick: fällige Schritte abfeuern. client = GameClient, api = game-data api.
   kontoId: nur Raids dieses Kontos bearbeiten (undefined = alle, Abwärtskompatibilität).
   berichte: Berichts-Factory des Kontos (für Spionage-First-Modus, optional). */
async function tick(client, api, config, meldung, kontoId, berichte) {
  if (laufend.has(kontoId)) return;
  laufend.add(kontoId);
  try {await durchlauf(client,api,config,meldung,kontoId,berichte);}
  finally {laufend.delete(kontoId);}
}
async function durchlauf(client, api, config, meldung, kontoId, berichte) {
  for (const p of plaene) {
    if (p.status !== 'aktiv') continue;
    if (kontoId !== undefined && (p.konto || null) !== (kontoId || null)) continue;
    if (p.offenerStart) {
      p.status='fehlgeschlagen';
      p.hinweis='Startbestätigung fehlt. Flugbuch prüfen, keine automatische Wiederholung.';
      verbraucht(p);
      speichere(plaene);
      continue;
    }
    /* Spionage-First: Phasenmaschine (sonden → bericht → siegcheck), bis der
       Angriff freigegeben ist ('angriff') — dann läuft der normale Schritt-Loop. */
    if (p.ablauf === 'spionage' && p.phase && p.phase !== 'angriff') {
      try { await spionagePhase(p, client, api, config, berichte, meldung); }
      catch (e) { p.hinweis = '⚠ Fehler in Raid-Phase: ' + e.message; log.fehler('raid.spionage „' + p.name + '“: ' + e.message); }
      speichere(plaene);
      continue;
    }
    for (const schritt of p.schritte) {
      if (schritt.gesendet) continue;
      if (Date.now() < schritt.faelligUm - 500) continue;
      /* Zeit abgelaufen → Schiff prüfen und senden */
      p.offenerStart=schritt.typ;
      speichere(plaene);
      const ergebnis = await schrittSenden(p, schritt, client, api, config);
      delete p.offenerStart;
      if (p.status!=='aktiv') break;
      schritt.gesendet = true;
      schritt.ergebnis = ergebnis;
      if (!ergebnis || ergebnis.ok !== true) {
        p.status = 'fehlgeschlagen';
        p.hinweis = (schritt.typ === 'recyceln' ? 'Recycler' : 'Angriff') + ' fehlgeschlagen: ' + ((ergebnis && (ergebnis.grund || ergebnis.fehler)) || 'unbekannt');
        speichere(plaene);
        meldung('⚠️ Raid „' + p.name + '“: ' + p.hinweis);
        break;
      }
      speichere(plaene);
    }
    const alleGesendet = p.schritte.length && p.schritte.every(s => s.gesendet && s.ergebnis?.ok);
    if (alleGesendet && p.status === 'aktiv') {
      abschliessen(p);
      speichere(plaene);
      meldung('✅ Raid „' + p.name + '“ einmalig abgeschickt – Startplanet freigegeben.');
    }
    speichere(plaene);
  }
  /* ---------- Zeitplaner: geplante Raids automatisch starten ---------- */
  for (const p of plaene) {
    if (kontoId !== undefined && (p.konto || null) !== (kontoId || null)) continue;
    const z = p.zeitplan;
    if (!z || !z.aktiv) continue;
    if (p.status !== 'gespeichert') continue;
    if (!z.faelligUm) { z.faelligUm = naechsterStartTs(p, Date.now()); speichere(plaene); continue; }
    if (Date.now() < z.faelligUm) continue;
    /* Zeitpunkt erreicht → Zeitplaner-Fenster + Rückflug prüfen */
    const chk = zeitplanerPasst(p, api, config);
    if (chk.ok) {
      try {
        starte(p.id, api);
        meldung('⏰ Raid „' + p.name + '“ automatisch gestartet (' + zeitplanLabel(p) + ')');
      } catch (e) {
        p.hinweis = 'Auto-Start fehlgeschlagen: ' + e.message;
        speichere(plaene);
        log.fehler('Raid-Auto-Start „' + p.name + '“: ' + e.message);
      }
      verbraucht(p);
      speichere(plaene);
    } else if (chk.warten) {
      /* Fenster starts heute noch → auf Fenster-Start snapen */
      z.faelligUm = chk.wartenBis;
      speichere(plaene);
    } else {
      p.hinweis = 'Übersprungen: ' + chk.grund;
      verbraucht(p);
      speichere(plaene);
      meldung('⏰ Raid „' + p.name + '“ übersprungen — ' + chk.grund);
    }
  }
}

async function schrittSenden(p, schritt, client, api, config) {
  const schiffe = schritt.typ === 'recyceln' ? p.recyclerSchiffe : p.angriffSchiffe;
  const prozent = schritt.typ === 'recyceln' ? p.recyclerProzent : p.angriffProzent;
  /* Aktuellen Stand prüfen: Planet aktiv? Schiffe da? Flottenplätze frei? */
  const spieler = api.spieler();
  if (!spieler) return { ok: false, grund: 'Spielerdaten fehlen' };
  const planet = api.planet(p.startPlanetKey);
  if (!planet) return { ok: false, grund: 'Startplanet nicht mehr vorhanden' };
  for (const k in schiffe) {
    const bestand = (planet.schiffe && planet.schiffe[k]) || 0;
    if (bestand < schiffe[k]) return { ok: false, grund: 'Zu wenig ' + k + ' auf ' + (planet.name || p.startPlanetKey) + ' (' + bestand + '/' + schiffe[k] + ')' };
  }
  /* Flottenplätze: Limit = Navigationstechnik-Stufe */
  const navLvl = (spieler.forschung && spieler.forschung.navigationstechnik) || 0;
  const aktiv = (client.zustand && client.zustand.flotten ? client.zustand.flotten : []).filter(f => f.besitzer === spieler.spielerId || f.besitzer === client.ich.spielerId).length;
  if (aktiv >= navLvl) return { ok: false, grund: 'Kein freier Flottenplatz (' + aktiv + '/' + navLvl + ')' };

  /* Planet wechseln, falls nötig, und verifizieren */
  if (spieler.aktiverPlanet !== p.startPlanetKey) {
    const w = await client.befehl('planetWechseln', { planet: p.startPlanetKey });
    if (!w || w.ok !== true) return { ok: false, grund: 'Planetwechsel fehlgeschlagen: ' + ((w && w.grund) || '?') };
    /* Kurze Pause + Zustandsabgleich, dann erneut prüfen */
    await new Promise(r => setTimeout(r, 400));
    const p2 = api.planet(p.startPlanetKey);
    const sp2 = api.spieler();
    if (!sp2 || sp2.aktiverPlanet !== p.startPlanetKey) return { ok: false, grund: 'Planetwechsel nicht bestätigt' };
    if (p2 && p2.bauauftrag !== undefined) { /* Bauauftrag ignorieren — angriff/forschen folgen dem aktiven Planeten */ }
  }
  if (p.status!=='aktiv' || !p.schritte.includes(schritt)) return;
  const daten = { schiffe: { ...schiffe }, zielSys: p.zielSys, zielPos: p.zielPos };
  if (schritt.typ === 'recyceln') daten.geschwindigkeit = p.recyclerProzent;
  else { daten.geschwindigkeit = p.angriffProzent; daten.kapitulation = config.raid && config.raid.kapitulation === true; }
  const ergebnis = await client.befehl(schritt.typ === 'recyceln' ? 'recyclen' : 'angriff', daten);
  if (ergebnis && ergebnis.ok === true) {
    log.aktion((schritt.typ === 'recyceln' ? '🚛 Recycler' : '⚔️ Angriffsflotte') + ' → ' + p.zielSys + ':' + p.zielPos + ' (Raid „' + p.name + '“)');
  }
  return ergebnis;
}

/* ---------- Spionage-First-Modus: Sonden → Bericht → Sieg-Check → Angriff ----------
   Erst Spionage fliegen, dann mit dem ECHTE Spiel-Simulator prüfen, ob die
   geplante Angriffsflotte den Gegner besiegt — und erst bei Erfolg (Sieg-Chance
   ≥ Schwelle) mit den VORHANDENEN Schiffen angreifen. */
function eigeneFlottenRohe(client) {
  const z = client.zustand;
  const id = client.ich && client.ich.spielerId;
  if (!z || !z.flotten) return [];
  return z.flotten.filter(f => f.besitzer === id);
}

/* Planet mit genug Sonden finden (bevorzugt der Raid-Startplanet) */
function planetMitSonden(client, bevorzugt, anzahl) {
  const id = client.ich && client.ich.spielerId;
  const sp = client.zustand && client.zustand.spieler && client.zustand.spieler[id];
  if (!sp || !sp.planeten) return null;
  const hat = pk => (((sp.planeten[pk] || {}).schiffe || {}).spionagesonde || 0) >= anzahl;
  if (bevorzugt && hat(bevorzugt)) return bevorzugt;
  for (const pk in sp.planeten) if (hat(pk)) return pk;
  return null;
}

/* Raid sauber abbrechen/zurückstellen (z. B. Sieg-Check fehlgeschlagen oder kein Bericht) */
function raidUeberspringen(p, grund, meldung) {
  p.status = 'gespeichert';
  p.schritte = [];
  p.phase = null;
  p.hinweis = 'Übersprungen: ' + grund;
  verbraucht(p);
  speichere(plaene);
  meldung('⏰ Raid „' + p.name + '“ übersprungen — ' + grund);
  log.aktion('⏰ Raid „' + p.name + '“ übersprungen: ' + grund);
}

async function spionagePhase(p, client, api, config, berichte, meldung) {
  const jetzt = Date.now();

  /* --- Phase 1 „sonden“: Spionagesonden zum Ziel schicken --- */
  if (p.phase === 'sonden') {
    const flotten = eigeneFlottenRohe(client);
    if (flotten.some(f => f.zweck === 'spionage' && f.zielSys === p.zielSys && f.zielPos === p.zielPos)) {
      p.hinweis = '🕵 Sonden unterwegs → ' + p.zielSys + ':' + p.zielPos;
      return;
    }
    const startKey = planetMitSonden(client, p.startPlanetKey, p.sonden);
    if (!startKey) { p.hinweis = '⏳ Warte auf Sonden (' + p.sonden + ' nötig) — der Bot baut sie nach'; return; }
    const spieler = api.spieler();
    const navLvl = (spieler && spieler.forschung && spieler.forschung.navigationstechnik) || 0;
    if (flotten.length >= navLvl) { p.hinweis = '⏳ Kein freier Flottenplatz (' + flotten.length + '/' + navLvl + ')'; return; }
    if (!api.planet(startKey)) { p.hinweis = '⚠ Startplanet ' + startKey + ' nicht mehr vorhanden'; return; }
    if (spieler && spieler.aktiverPlanet !== startKey) {
      const w = await client.befehl('planetWechseln', { planet: startKey });
      if (!w || w.ok !== true) { p.hinweis = '⚠ Planetwechsel fehlgeschlagen: ' + ((w && w.grund) || '?'); return; }
      await new Promise(r => setTimeout(r, 400));
    }
    const dist = api.dist(startKey, p.zielSys, p.zielPos);
    if (dist == null) { p.hinweis = '⚠ Distanz zum Ziel unbekannt'; return; }
    if (p.status!=='aktiv' || p.phase!=='sonden' || api.spieler()?.aktiverPlanet!==startKey) return;
    p.offenerStart='spionage';
    speichere(plaene);
    const r = await client.befehl('spionage', { zielSys: p.zielSys, zielPos: p.zielPos, sonden: p.sonden });
    delete p.offenerStart;
    if (p.status!=='aktiv') return;
    if (r && r.ok === true) {
      const fz = api.flugzeit({ spionagesonde: p.sonden }, dist, 100, false);
      p.sondenGesendetAm = jetzt;
      p.sondenStartKey = startKey;
      p.sondenAnkunftErwartet = jetzt + (fz.flugzeit || 0) * 1000;
      p.phase = 'bericht';
      p.hinweis = null;
      meldung('🕵 Raid „' + p.name + '“: ' + p.sonden + ' Sonden → ' + p.zielSys + ':' + p.zielPos +
        ' (Ankunft in ' + Math.round((fz.flugzeit || 0) / 60) + ' Min)');
      log.aktion('🕵 Raid „' + p.name + '“: Sonden → ' + p.zielSys + ':' + p.zielPos);
    } else {
      p.status='fehlgeschlagen';
      p.hinweis = '⚠ Sonden-Start fehlgeschlagen: ' + ((r && r.grund) || '?');
    }
    return;
  }

  /* --- Phase 2 „bericht“: auf den Spionagebericht warten --- */
  if (p.phase === 'bericht') {
    if (!berichte) { p.hinweis = '⚠ Keine Berichts-Datenbank verknüpft'; return; }
    const liste = berichte.hole('spionage', 300);
    const msg = liste.find(b => b.zielSys === p.zielSys && b.zielPos === p.zielPos &&
      (b.zeit || b.gespeichert || 0) >= (p.sondenGesendetAm || 0) - 120000);
    if (msg) {
      p.spionageBerichtId = msg.id;
      p.phase = 'siegcheck';
      p.hinweis = null;
      return;
    }
    const erwartet = p.sondenAnkunftErwartet || jetzt;
    if (jetzt > erwartet + 20 * 60000) {
      raidUeberspringen(p, 'kein Spionagebericht ' + Math.round((jetzt - (p.sondenGesendetAm || jetzt)) / 60000) + ' Min nach Sonden-Start', meldung);
      return;
    }
    p.hinweis = '📨 Warte auf Spionagebericht (erwartete Ankunft ' +
      new Date(erwartet).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr)';
    return;
  }

  /* --- Phase 3 „siegcheck“: ECHTE Kampf-Simulation mit dem frischen Bericht --- */
  if (p.phase === 'siegcheck') {
    if (!berichte) { p.hinweis = '⚠ Keine Berichts-Datenbank verknüpft'; return; }
    const msg = berichte.hole('spionage', 400).find(b => b.id === p.spionageBerichtId);
    if (!msg) { raidUeberspringen(p, 'Spionagebericht nicht mehr vorhanden', meldung); return; }
    const v = api.ausSpionage({ typ: 'spionage', zielBesitzer: msg.zielBesitzer, bericht: msg.bericht });
    const id = client.ich && client.ich.spielerId;
    const sp = client.zustand && client.zustand.spieler && client.zustand.spieler[id];
    const f = (sp && sp.forschung) || {};
    const res = api.simulieren({
      angreifer: {
        schiffe: p.angriffSchiffe,
        tech: { waffen: f.waffensystem || 0, schild: f.schildsysteme || 0, panzerung: f.materialforschung || 0 },
        krieger: sp ? sp.klasse === 'krieger' : true
      },
      verteidiger: {
        schiffe: v.schiffe, verteidigung: v.verteidigung,
        tech: v.tech || { waffen: 0, schild: 0, panzerung: 0 },
        krieger: !!v.krieger, ressourcen: v.ressourcen
      }
    }, 50);
    if (!res || !res.quoten) throw new Error((res && (res.grund || res.fehler)) || 'Simulation fehlgeschlagen');
    const schwelle = p.siegSchwelle || STANDARDS.siegSchwelle;
    const chance = Math.round((res.quoten.angreifer || 0) * 100);
    p.siegCheck = { chance, schwelle, ok: chance >= schwelle, zeit: jetzt };
    if (!p.siegCheck.ok) {
      raidUeberspringen(p, 'Sieg-Chance nur ' + chance + ' % (Schwelle ' + schwelle + ' %) — Angriff abgebrochen', meldung);
      return;
    }
    /* Erfolg → Angriff SOFORT mit den vorhandenen Schiffen; Recycler (falls
       definiert) zeitversetzt, damit er KURZ NACH dem Angriff eintrifft. */
    const dist = api.dist(p.startPlanetKey, p.zielSys, p.zielPos);
    if (dist == null) { raidUeberspringen(p, 'Startplanet ' + p.startPlanetKey + ' nicht mehr erreichbar', meldung); return; }
    const fa = api.flugzeit(p.angriffSchiffe, dist, p.angriffProzent, true);
    p.schritte = [{ typ: 'angriff', faelligUm: jetzt, gesendet: false, ergebnis: null }];
    if (summe(p.recyclerSchiffe) > 0) {
      const fr = api.flugzeit(p.recyclerSchiffe, dist, p.recyclerProzent, true, 'recyclen');
      const recyclerStart = jetzt + fa.flugzeit * 1000 + (p.leadSekunden || 0) * 1000 - fr.flugzeit * 1000;
      p.schritte.push({ typ: 'recyceln', faelligUm: Math.max(jetzt, recyclerStart), gesendet: false, ergebnis: null });
    }
    p.planUebersicht = { dist, angriffFlugzeit: fa, angriffAnkunft: jetzt + fa.flugzeit * 1000 };
    p.phase = 'angriff';
    p.hinweis = null;
    meldung('⚔ Raid „' + p.name + '“: Sieg-Chance ' + chance + ' % ≥ ' + schwelle + ' % — Angriffsflotte startet!');
    log.aktion('⚔ Raid „' + p.name + '“: Sieg-Check bestanden (' + chance + ' % ≥ ' + schwelle + ' %) → Angriff auf ' + p.zielSys + ':' + p.zielPos);
    return;
  }
}

/* Aktiven Raid stoppen → zurück auf 'gespeichert'. Bereits gesendete Schiffe
   fliegen weiter (rückholbar nicht) — nur die weiteren Phasen werden abgebrochen. */
function stoppe(id) {
  const p = hole(id);
  if (!p) return null;
  if (p.status === 'aktiv') {
    p.status = 'gespeichert';
    p.phase = null;
    p.schritte = [];
    p.hinweis = 'Manuell gestoppt (bereits gesendete Schiffe fliegen weiter)';
    verbraucht(p);
    log.aktion('⏹ Raid „' + p.name + '“ manuell gestoppt');
  }
  speichere(plaene);
  return p;
}

function aktualisiere(id, patch) {
  const p = hole(id);
  if (!p || p.status==='fertig' || p.status==='aktiv') return null;
  for (const k of ['name', 'leadSekunden', 'recyclerProzent', 'angriffProzent', 'zielBeschreibung']) {
    if (patch[k] !== undefined) p[k] = patch[k];
  }
  if (patch.ablauf === 'direkt' || patch.ablauf === 'spionage') p.ablauf = patch.ablauf;
  if (patch.sonden !== undefined) p.sonden = clamp(patch.sonden, STANDARDS.sonden, 1, 100);
  if (patch.siegSchwelle !== undefined) p.siegSchwelle = clamp(patch.siegSchwelle, STANDARDS.siegSchwelle, 1, 100);
  if (patch.recyclerSchiffe) p.recyclerSchiffe = patch.recyclerSchiffe;
  if (patch.angriffSchiffe) p.angriffSchiffe = patch.angriffSchiffe;
  if (patch.zeitplan) {
    p.zeitplan = zeitplanNeu({ zeitplan: Object.assign({}, p.zeitplan || {}, patch.zeitplan) });
    p.zeitplan.faelligUm = p.zeitplan.aktiv ? naechsterStartTs(p, Date.now()) : null;
    if (p.status === 'fehlgeschlagen' && p.zeitplan.aktiv) { p.status = 'gespeichert'; p.hinweis = null; }
  }
  speichere(plaene);
  return p;
}

function loesche(id) {
  const i = plaene.findIndex(p => p.id === id);
  if (i < 0) return false;
  if (plaene[i].status === 'aktiv') return false;
  plaene.splice(i, 1);
  speichere(plaene);
  return true;
}

module.exports = {
  lade: () => plaene, hole, erstelle, starte, stoppe, tick, aktualisiere, loesche,
  zeitplanerPasst, naechsterStartTs, zeitplanLabel, zeitplanNeu, TAGS, TAG_NAMEN
};
