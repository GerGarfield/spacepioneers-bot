/* bot.js — Rule-Engine: Bedrohungen/Saveflüge, NPC-Angriffe, Forschung, Bau,
   Berichte, Raid-Ticks. Meldebereiche: max. 3 kurze Zeiten pro Lauf, sonst Still. */
const log = require('./logger');
const berichte = require('./berichte');
const raid = require('./raid');
const angriffsplan = require('./angriffsplan');

const STANDARDS = {
  intervallSekunden: 60,
  angreifen: true, forschung: true, bauen: true, savefluege: true,
  spionage: true, sondenProZiel: 3,          // Auto-Spionage: Sonden pro NPC-Ziel
  kolonisation: false,                        // Auto-Kolonisation (aus, Nutzer aktiviert sie)
  minenOptimierung: true,                     // Minenleistung bei Energie-Defizit senken
  autoVerteidigung: true,                     // Verteidigung automatisch auffüllen
  verteidigungRegel: { key: 'flak', minimum: 10, ladung: 5 },
  autoKraftwerke: true,                       // Kraftwerk bauen bei Energie-Defizit (nach Minen-Check)
  autoSonden: true, sondenZiel: 30,           // Spionage-Sonden-Nachschub
  autoVerkauf: false,                         // Überschuss-Ressourcen an Handelsposten verkaufen
  verkaufSchwelle: { metall: 1000000, kristall: 500000, tritium: 250000 },
  autoKauf: false,                            // Ressourcen unter Schwelle am Handelsposten kaufen
  kaufSchwelle: { metall: 50000, kristall: 20000, tritium: 10000 },
  autoRecyceln: false,                        // Recycler zu Trümmerfeldern schicken
  recyclerAnzahl: 10,
  recyclerMaxMinuten: 90,
  bauPlan: {},                                // planetKey → { key: gebaeudeKey, bis: zielstufe }
  angriffsSchiffe: { grosser_frachter: 10 },
  angriffsPlanet: 'alpha',
  forschungsReihenfolge: ['waffensystem', 'schildsysteme', 'materialforschung'],
  maxPunkte: 35000,
  maxFlugzeitSekunden: 9000,
  saveflugStufen: [100, 75, 50, 25, 10, 5],
  alphaZiel: { raumschiffswerft: 6, produktionsanlage: 6 },
  intervallSekunden: 60
};

class Bot {
  constructor({ config, store, client, api, berichte, kontoId }) {
    this.config = Object.assign({}, STANDARDS, config);
    this.store = store;
    this.client = client;
    this.api = api;
    this.berichte = berichte || require('./berichte').standard;
    this.kontoId = kontoId || null;
    this.state = store.loadBotState({
      exclusions: [],        // bereits angegriffene/geplante NPC-Ziele (sys:pos)
      savefluege: [],        // { planetKey, zielKey, schiffe, impactAt, zurueck }
      blockers: [],          // gemeldete Blocker-Schlüssel (nur einmal melden)
      alphaBauWechsel: 'raumschiffswerft',
      letzterLauf: 0,
      gespaht: {},                 // zielKey "sys:pos" → Zeitstempel (Auto-Spionage)
      minenLeistung: {},           // planetKey → aktuell eingestellte Leistung in %
      /* Warteschlangen: explizite Benutzer-Aufträge, werden NICHT abgebrochen,
         sondern abgearbeitet wenn Labor/Bauplatz/Werft frei ist. */
      warteschlange: {
        forschung: ['schildsysteme'],   // Standard: Schildsysteme dauerhaft forschen
        gebaeude: {},                   // planetKey → [gebaeudeKey, ...]
        schiffe: {},                    // planetKey → [{ key, menge }, ...]
        verteidigung: {}                // planetKey → [{ key, menge }, ...]
      }
    });
    /* Migration: ältere States bekommen die Warteschlangen-Struktur */
    if (!this.state.warteschlange || typeof this.state.warteschlange !== 'object') {
      this.state.warteschlange = { forschung: ['schildsysteme'], gebaeude: {}, schiffe: {}, verteidigung: {} };
    }
    const w = this.state.warteschlange;
    if (!Array.isArray(w.forschung)) w.forschung = [];
    if (!w.gebaeude || typeof w.gebaeude !== 'object') w.gebaeude = {};
    if (!w.schiffe || typeof w.schiffe !== 'object') w.schiffe = {};
    if (!w.verteidigung || typeof w.verteidigung !== 'object') w.verteidigung = {};
    if (!this.state.gespaht || typeof this.state.gespaht !== 'object') this.state.gespaht = {};
    if (!this.state.minenLeistung || typeof this.state.minenLeistung !== 'object') this.state.minenLeistung = {};
    this.gestoppt = true;
    this.pausiert = false;
    this.laeuft = false;
    this._laufTimer = null;
    this._raidTimer = null;
    this.onReport = null;    // (zeilen: string[]) => {}
    this.onStatus = null;
  }

  /* ---------- Lebenszyklus ---------- */
  starte() {
    if (this._laufTimer) clearInterval(this._laufTimer);   /* Doppelstart-Schutz: keine doppelten Timer */
    if (this._raidTimer) clearInterval(this._raidTimer);
    this.gestoppt = false;
    this.pausiert = false;
    const ms = Math.max(10, this.config.intervallSekunden) * 1000;
    this._laufTimer = setInterval(() => this.einmal('auto'), ms);
    this._raidTimer = setInterval(() => this._raidTick(), 2000);
    log.info('Bot gestartet (Intervall ' + Math.round(ms / 1000) + ' s)');
    this.einmal('start');
  }
  stoppe() {
    this.gestoppt = true;
    if (this._laufTimer) clearInterval(this._laufTimer);
    if (this._raidTimer) clearInterval(this._raidTimer);
    this._laufTimer = this._raidTimer = null;
    log.info('Bot gestoppt');
  }
  pausiere() { this.pausiert = true; log.info('Bot pausiert'); }
  weiter() { this.pausiert = false; log.info('Bot weiter'); }

  async _raidTick() {
    if (this.gestoppt || !this.client.verbunden) return;
    try {
      await raid.tick(this.client, this.api, this.config, zeilen => this.melde(zeilen), this.kontoId, this.berichte);
    } catch (e) { log.fehler('raid.tick: ' + e.message); }
  }

  /* ---------- Ein Lauf ---------- */
  async einmal(grund) {
    if (this.laeuft) return { uebersprungen: true };
    this.laeuft = true;
    const zeilen = [];
    const melde = z => { zeilen.push(z); };
    try {
      this._zustandFrisch();
      /* 1) Neue Kampf-/Spionageberichte speichern + Beute melden */
      const sp = this._spieler();
      if (sp) {
        const neu = this.berichte.addNeu(sp.nachrichten);
        for (const b of neu) {
          if (b.typ === 'kampf' && b.eigenerAngriff && b.sieger === 'angreifer' && b.zielBesitzer === 'npc') {
            const beute = b.beute || {};
            const summe = (beute.metall || 0) + (beute.kristall || 0) + (beute.tritium || 0);
            if (summe > 0) melde('💰 Beute ' + fmtZ(b.zielSys + ':' + b.zielPos) + ': ' + fmtZ(summe) + ' RS' + ((b.kriegerBonus && (b.kriegerBonus.metall + b.kriegerBonus.kristall + b.kriegerBonus.tritium)) ? ' +' + fmtZ(b.kriegerBonus.metall + b.kriegerBonus.kristall + b.kriegerBonus.tritium) + ' Bonus' : ''));
          }
        }
      }
      /* 2) Bedrohungen → Saveflüge (auch ereignisgesteuert, hierher zur Sicherheit) */
      if (this.config.savefluege && sp) await this._pruefeBedrohungen(melde);
      /* 3) Saveflug-Rückflüge */
      if (sp) await this._pruefeRueckfluege(melde);
      /* 3b) Zeitplaner: geplanter Saveflug für jeden Planeten im Saveflug-Fenster */
      if (this.config.savefluege && sp && this._ztpStatus().saveflug) await this._pruefeSaveflugGeplant(melde);
      /* 4) Angriffsplaner: explizit geplante Ziele — NUR im Angriffsfenster
            (Zeitplaner-Kopplung), Roundtrip muss vor Fenster-Ende landen.
            Hat Vorrang vor dem automatischen NPC-Angriff. */
      if (sp && this.client.verbunden) await this._pruefeAngriffsplan(melde);
      /* 4a) NPC-Angriffe (nur wenn >1 freier Platz — Reserve für Saveflug;
            Zeitplaner: nur im Angriffsfenster, Roundtrip muss bis Fenster-Ende passen) */
      if (this.config.angreifen && sp && this.client.verbunden && this._ztpStatus().angriff !== false) await this._pruefeAngriffe(melde);
      /* 4b) Auto-Spionage: frische Berichte für NPC-Ziele einsammeln */
      if (this.config.spionage && sp && this.client.verbunden) await this._pruefeSpionage(melde);
      /* 4c) Auto-Kolonisation (nur wenn explizit aktiviert) */
      if (this.config.kolonisation && sp && this.client.verbunden) await this._pruefeKolonisation(melde);
      /* 5) Forschung: Warteschlange (explizit) hat Vorrang, sonst Auto-Regel */
      if (sp) {
        const wsF = (this.state.warteschlange || {}).forschung || [];
        if (wsF.length) await this._forschungQueue(sp, melde);
        else if (this.config.forschung) await this._forschungAuto(sp, melde);
      }
      /* 5b) Minen-Optimierung bei Energie-Defizit */
      if (this.config.minenOptimierung && sp) await this._optimiereMinen(melde);
      /* 6) Auto-Bau (nur wenn Schalter an) */
      if (this.config.bauen && sp) await this._pruefeBau(melde);
      /* 6b) Warteschlangen: Gebäude + Schiffe (explizite Benutzer-Aufträge) */
      if (sp) await this._pruefeWarteschlangen(melde);
      /* 6c) Auto-Verteidigung / Auto-Kraftwerke / Auto-Sonden / Auto-Verkauf */
      if (sp) {
        if (this.config.autoVerteidigung) await this._pruefeAutoVerteidigung(melde);
        if (this.config.autoKraftwerke) await this._pruefeAutoKraftwerke(melde);
        if (this.config.autoSonden) await this._pruefeAutoSonden(melde);
        if (this.config.autoVerkauf) await this._pruefeAutoVerkauf(melde);
        if (this.config.autoKauf) await this._pruefeAutoKauf(melde);
        if (this.config.autoRecyceln && this.client.verbunden) await this._pruefeAutoRecyceln(melde);
      }
      /* 7) State speichern + melden (max. 3 Zeilen) */
      this.state.letzterLauf = Date.now();
      this.store.saveBotState(this.state);
      if (zeilen.length && this.onReport) this.onReport(zeilen.slice(0, 3));
      return { ok: true, zeilen: zeilen.slice(0, 3) };
    } catch (e) {
      log.fehler('Lauf-Fehler: ' + e.message);
      if (this.onReport) this.onReport(['⚠️ Bot-Lauffehler: ' + e.message]);
      return { ok: false, fehler: e.message };
    } finally {
      this.laeuft = false;
    }
  }

  /* ---------- Helfer ---------- */
  _spieler() {
    const z = this.client.zustand;
    const id = this.client.ich && this.client.ich.spielerId;
    return z && z.spieler ? (z.spieler[id] || null) : null;
  }
  _planetenKeys(sp) { return sp ? Object.keys(sp.planeten || {}) : []; }
  _zustandFrisch() {
    const z = this.client.zustand;
    if (z && this.api) {
      this.api.aktualisiere({
        aktuellerSpieler: this.client.ich ? this.client.ich.spielerId : null,
        spieler: z.spieler || {}, flotten: z.flotten || [], universum: z.universum || null, ki: z.ki || null
      });
    }
  }
  _eigeneFlotten() {
    const z = this.client.zustand;
    const id = this.client.ich && this.client.ich.spielerId;
    if (!z || !z.flotten) return [];
    return z.flotten.filter(f => f.besitzer === id);
  }
  _freieFlottenplaetze(sp) {
    const nav = (sp.forschung && sp.forschung.navigationstechnik) || 0;
    return Math.max(0, nav - this._eigeneFlotten().length);
  }
  _meldBlocker(schluessel, text, melde) {
    if (!this.state.blockers.includes(schluessel)) {
      this.state.blockers.push(schluessel);
      this.store.saveBotState(this.state);
      melde('🚫 ' + text);
    }
  }

  /* ---------- Zeitplaner (Angriffsfenster / Nachtpause / geplanter Saveflug) ---------- */
  _ztp() { return (this.config && this.config.zeitplaner && this.config.zeitplaner.aktiv) ? this.config.zeitplaner : null; }
  _ztpMin(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
    if (!m) return null;
    const h = Math.min(23, +m[1]), min = Math.min(59, +m[2]);
    return h * 60 + min;
  }
  /* Liegt 'minuten' im Fenster [start, ende)? Fenster darf über Mitternacht laufen. */
  _ztpInFenster(minuten, start, ende) {
    if (start == null || ende == null || start === ende) return false;
    return start < ende ? (minuten >= start && minuten < ende) : (minuten >= start || minuten < ende);
  }
  /* Aktueller Zustand: { aktiv, angriff, saveflug, minBisAngriffEnde, phase } */
  _ztpStatus() {
    const zt = this._ztp();
    if (!zt) return { aktiv: false };
    const jetzt = new Date();
    const tag = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'][jetzt.getDay()];
    const minuten = jetzt.getHours() * 60 + jetzt.getMinutes();
    const ang = (zt.angriff || {})[tag] || {};
    const aStart = this._ztpMin(ang.start), aEnde = this._ztpMin(ang.ende);
    const sStart = this._ztpMin((zt.saveflug || {}).start), sEnde = this._ztpMin((zt.saveflug || {}).ende);
    const angriff = this._ztpInFenster(minuten, aStart, aEnde);
    const saveflug = this._ztpInFenster(minuten, sStart, sEnde);
    let minBisEnde = null;
    if (angriff && aEnde != null) minBisEnde = aEnde > minuten ? aEnde - minuten : 1440 - minuten + aEnde;
    const phase = angriff ? 'angriff' : (saveflug ? 'saveflug' : 'nachtpause');
    return { aktiv: true, tag, minuten, angriff, saveflug, minBisEnde, aStart, aEnde, sStart, sEnde, phase };
  }
  /* Zeitstempel des nächsten Saveflug-Fenster-Endes (für Rückflug-Planung) */
  _ztpSaveflugEndeTs() {
    const ztp = this._ztpStatus();
    if (ztp.sEnde == null) return Date.now() + 8 * 3600 * 1000;
    const jetzt = new Date();
    const ts = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate(), Math.floor(ztp.sEnde / 60), ztp.sEnde % 60).getTime();
    return ts > Date.now() ? ts : ts + 24 * 3600 * 1000;
  }
  async _planetWechseln(key) {
    const sp = this._spieler();
    if (sp && sp.aktiverPlanet === key) return true;
    const r = await this.client.befehl('planetWechseln', { planet: key });
    if (!r || r.ok !== true) return false;
    await new Promise(res => setTimeout(res, 350));
    this._zustandFrisch();
    const sp2 = this._spieler();
    return !!(sp2 && sp2.aktiverPlanet === key);
  }

  /* ---------- Bedrohungen & Saveflüge ---------- */
  async _pruefeBedrohungen(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !sp) return;
    const meine = new Set(this._planetenKeys(sp));
    const bedroht = {};   // planetKey → [{angreifer, ankunft}]
    for (const f of z.flotten || []) {
      if (f.besitzer === (this.client.ich && this.client.ich.spielerId)) continue;
      if (f.zweck !== 'angriff') continue;
      if (f.zielPlanetKey && meine.has(f.zielPlanetKey)) {
        (bedroht[f.zielPlanetKey] = bedroht[f.zielPlanetKey] || []).push(f);
      }
    }
    for (const planetKey of Object.keys(bedroht)) {
      const offener = this.state.savefluege.find(s => s.planetKey === planetKey && !s.zurueck);
      if (offener) continue;   // Behandlung läuft bereits
      const planet = sp.planeten[planetKey];
      if (!planet) continue;
      const schiffe = flugfaehigeSchiffe(planet.schiffe);
      if (Object.keys(schiffe).length === 0) { melde('⚠️ ' + (planet.name || planetKey) + ' unter Beschuss, aber keine schiffbaren Schiffe!'); continue; }
      /* Ziel wählen: unbedrohter, weitester eigener Planet; sonst beliebiger anderer */
      const bedrohteKeys = new Set(Object.keys(bedroht));
      let zielKey = null, weiteste = -1;
      for (const k of this._planetenKeys(sp)) {
        if (k === planetKey || bedrohteKeys.has(k)) continue;
        const dist = this.api.dist(planetKey, sysOf(k).sys, sysOf(k).pos);
        if (dist > weiteste) { weiteste = dist; zielKey = k; }
      }
      if (!zielKey) { this._meldBlocker('saveflug-kein-ziel', 'Alle eigenen Planeten sind bedroht — kein Saveflug-Ziel', melde); continue; }
      /* Geschwindigkeit: erste Stufe, deren Tritium reicht */
      const dist = this.api.dist(planetKey, sysOf(zielKey).sys, sysOf(zielKey).pos);
      let gewaehlt = null;
      for (const p of (this.config.saveflugStufen || [100, 75, 50, 25, 10, 5])) {
        const fz = this.api.flugzeit(schiffe, dist, p, true);
        if (fz.tritium <= (planet.ressourcen.tritium || 0)) { gewaehlt = { p, fz }; break; }
      }
      if (!gewaehlt) { this._meldBlocker('saveflug-tritium', (planet.name || planetKey) + ': nicht genug Tritium für Saveflug', melde); continue; }
      if (this._freieFlottenplaetze(sp) < 1) { this._meldBlocker('saveflug-kein-platz', 'Kein freier Flottenplatz für Saveflug', melde); continue; }
      if (!await this._planetWechseln(planetKey)) { melde('⚠️ Saveflug: Planetwechsel zu ' + (planet.name || planetKey) + ' fehlgeschlagen'); continue; }
      const ziel = sysOf(zielKey);
      const r = await this.client.befehl('saveflug', {
        schiffe, zielSys: ziel.sys, zielPos: ziel.pos, prozent: gewaehlt.p,
        startPlanet: planetKey
      });
      const impact = Math.max(...bedroht[planetKey].map(f => f.ankunft || 0));
      if (r && r.ok === true) {
        this.state.savefluege.push({
          planetKey, zielKey, schiffe, startedAt: Date.now(),
          impactAt: impact || (Date.now() + gewaehlt.fz.flugzeit * 1000),
          zurueck: false
        });
        this.store.saveBotState(this.state);
        melde('🛟 Saveflug: ' + (planet.name || planetKey) + ' → ' + (sp.planeten[zielKey].name || zielKey) + ' (' + Object.values(schiffe).reduce((a, b) => a + b, 0) + ' Schiffe, ' + Math.round(gewaehtFlugzeitMin(gewaehlt.fz.flugzeit)) + ' min)');
        log.aktion('Saveflug ausgelöst für ' + planetKey);
      } else {
        melde('⚠️ Saveflug fehlgeschlagen: ' + ((r && r.grund) || 'unbekannt'));
      }
    }
  }

  /* ---------- Zeitplaner: geplanter Saveflug (im Saveflug-Fenster JEDE(n) Planeten) ----------
     Schiffe fliehgabler Typen eines Planeten → weitester eigener Planet.
     WICHTIG: Gestartet wird nur, wenn HIN- UND RÜCKFLUG (+ Puffer) bis zum
     Fenster-Ende (Ende der Nachtruhe) schaffen — sonst wird der Start abgebrochen.
     Der Rückflug startet dann so, dass die Flotte pünktlich zum Fenster-Ende
     wieder am Heimatplaneten ist (_pruefeRueckfluege nutzt rueckAbTs). */
  async _pruefeSaveflugGeplant(melde) {
    const ztp = this._ztpStatus();
    if (!ztp.aktiv || !ztp.saveflug) return;
    const sp = this._spieler();
    if (!sp) return;
    const offenKeys = new Set(this.state.savefluege.filter(s => !s.zurueck).map(s => s.planetKey));
    const zielKeysOffen = new Set(this.state.savefluege.filter(s => !s.zurueck).map(s => s.zielKey));
    const windowEnde = this._ztpSaveflugEndeTs();
    /* Sekunden bis zum Fenster-Ende (wir sind mitten im Fenster, also HEUTE-Ende) */
    const sekBisEnde = ztp.sEnde == null ? 8 * 3600
      : (ztp.sEnde > ztp.minuten ? ztp.sEnde - ztp.minuten : 1440 - ztp.minuten + ztp.sEnde) * 60;
    const PUFFER_SEK = 10 * 60;   /* 5 min Start-Puffer + 5 min Rückflug-Puffer */
    for (const planetKey of this._planetenKeys(sp)) {
      if (offenKeys.has(planetKey)) continue;            // Behandlung läuft bereits
      const planet = sp.planeten[planetKey];
      const schiffe = flugfaehigeSchiffe(planet.schiffe);
      if (Object.keys(schiffe).length === 0) continue;
      /* Ziel: weitester eigener Planet (außer Quell + offene Ziele) */
      let zielKey = null, weiteste = -1;
      for (const k of this._planetenKeys(sp)) {
        if (k === planetKey || zielKeysOffen.has(k)) continue;
        const dist = this.api.dist(planetKey, sysOf(k).sys, sysOf(k).pos);
        if (dist !== null && dist > weiteste) { weiteste = dist; zielKey = k; }
      }
      if (!zielKey) continue;
      const dist = this.api.dist(planetKey, sysOf(zielKey).sys, sysOf(zielKey).pos);
      let gewaehlt = null;
      for (const p of (this.config.saveflugStufen || [100, 75, 50, 25, 10, 5])) {
        const fz = this.api.flugzeit(schiffe, dist, p, true);
        /* Nur Tempi akzeptieren, deren HIN+RÜCKFLUG (+ Puffer) VOR Fenster-Ende fertig ist */
        if (fz.tritium <= (planet.ressourcen.tritium || 0) && fz.flugzeit * 2 + PUFFER_SEK <= sekBisEnde) { gewaehlt = { p, fz }; break; }
      }
      if (!gewaehlt) {
        /* Warum nicht? Zu wenig Tritium oder zu wenig Zeit bis Fenster-Ende? */
        let schnellste = null;
        for (const p of (this.config.saveflugStufen || [100, 75, 50, 25, 10, 5])) {
          const fz = this.api.flugzeit(schiffe, dist, p, true);
          if (schnellste == null || fz.flugzeit < schnellste) schnellste = fz.flugzeit;
        }
        if (schnellste != null && schnellste * 2 + PUFFER_SEK > sekBisEnde) {
          this._meldBlocker('saveflug-geplant-zeit-' + planetKey,
            'Geplanter Saveflug ' + (planet.name || planetKey) + ' ABGEBROCHEN: zu wenig Zeit bis Ende der Nachtruhe für Hin- und Rückflug (' + Math.round(schnellste * 2 / 60) + ' min nötig, nur ' + Math.round(sekBisEnde / 60) + ' min übrig)', melde);
        } else {
          this._meldBlocker('saveflug-geplant-tritium', (planet.name || planetKey) + ': nicht genug Tritium für geplanten Saveflug', melde);
        }
        continue;
      }
      if (this._freieFlottenplaetze(sp) < 1) { this._meldBlocker('saveflug-kein-platz', 'Kein freier Flottenplatz für geplanten Saveflug', melde); continue; }
      if (!await this._planetWechseln(planetKey)) { melde('⚠️ Geplanter Saveflug: Planetwechsel zu ' + (planet.name || planetKey) + ' fehlgeschlagen'); continue; }
      const ziel = sysOf(zielKey);
      const r = await this.client.befehl('saveflug', {
        schiffe, zielSys: ziel.sys, zielPos: ziel.pos, prozent: gewaehlt.p,
        startPlanet: planetKey
      });
      if (r && r.ok === true) {
        this.state.savefluege.push({
          planetKey, zielKey, schiffe, startedAt: Date.now(),
          impactAt: windowEnde,
          ankunftAt: Date.now() + gewaehlt.fz.flugzeit * 1000,
          rueckAbTs: windowEnde - gewaehlt.fz.flugzeit * 1000 - 5 * 60 * 1000,
          geplant: true, zurueck: false
        });
        this.store.saveBotState(this.state);
        melde('🌙 Geplanter Saveflug: ' + (planet.name || planetKey) + ' → ' + (sp.planeten[zielKey].name || zielKey) + ' (' + Object.values(schiffe).reduce((a, b) => a + b, 0) + ' Schiffe)');
        log.aktion('Geplanter Saveflug: ' + planetKey + ' → ' + zielKey);
        /* Frische Daten holen, damit Folgeschiffe die neuen Plätze/Bestände sehen */
        this._zustandFrisch();
      } else {
        melde('⚠️ Geplanter Saveflug fehlgeschlagen: ' + ((r && r.grund) || 'unbekannt'));
      }
    }
    if (this.state.savefluege.length > 40) this.state.savefluege = this.state.savefluege.slice(-40);
  }

  /* Rückflug-Startzeit pro Eintrag:
     - Geplanter Saveflug: rueckAbTs (= Fenster-Ende − Flugzeit − 5 min), damit die
       Flotte PÜNKTLICH zum Ende der Nachtruhe zu Hause ist (nicht erst +15 min danach).
     - Notfall-Saveflug: 15 min nach Impact (bisheriges Verhalten). */
  async _pruefeRueckfluege(melde) {
    const sp = this._spieler();
    if (!sp) return;
    const jetzt = Date.now() + (this.client.zeitversatz || 0);
    for (const s of this.state.savefluege) {
      if (s.zurueck) continue;
      const fruehestes = (s.geplant && s.rueckAbTs != null) ? s.rueckAbTs : s.impactAt + 15 * 60 * 1000;
      if (jetzt < fruehestes) continue;
      /* Ist die Flotte schon angekommen (nicht mehr in flotten)? */
      const unterwegs = this._eigeneFlotten().some(f => f.startPlanetKey === s.planetKey && f.zielPlanetKey === s.zielKey);
      if (unterwegs) continue;
      /* Schiffe sind am Ziel → Rücktransport zum bedrohten (jetzt wieder sicheren) Planeten */
      const zielPlanet = sp.planeten[s.zielKey];
      if (!zielPlanet) { s.zurueck = true; continue; }
      /* Nur noch die gesendeten Typen zurückholen, soweit noch vorhanden */
      const zurueck = {};
      for (const k in s.schiffe) {
        const da = (zielPlanet.schiffe && zielPlanet.schiffe[k]) || 0;
        if (da > 0) zurueck[k] = da;
      }
      if (Object.keys(zurueck).length === 0) { s.zurueck = true; continue; }
      if (!await this._planetWechseln(s.zielKey)) continue;
      const heim = sysOf(s.planetKey);
      const r = await this.client.befehl('transport', { schiffe: zurueck, zielSys: heim.sys, zielPos: heim.pos, modus: 'stationieren' });
      if (r && r.ok === true) {
        s.zurueck = true;
        this.store.saveBotState(this.state);
        melde('🏠 Saveflug-Rückflug gestartet: ' + (zielPlanet.name || s.zielKey) + ' → ' + (sp.planeten[s.planetKey] ? sp.planeten[s.planetKey].name : s.planetKey));
      } else {
        melde('⚠️ Rückflug fehlgeschlagen: ' + ((r && r.grund) || '?'));
        break;
      }
    }
    /* Alte, längst zurückgemeldete Einträge aufräumen */
    if (this.state.savefluege.length > 20) this.state.savefluege = this.state.savefluege.slice(-20);
  }

  /* ---------- NPC-Angriffe (genau 10 MFS, Position 4, nur NPC) ---------- */
  async _pruefeAngriffe(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !z.universum) return;
    const meinePunkte = sp.punkte ? (sp.punkte.gesamt || 0) : 0;
    if (meinePunkte > (this.config.maxPunkte || 35000)) return;
    if (this._freieFlottenplaetze(sp) < 2) return;   // 1 Platz als Saveflug-Reserve behalten
    const angriffsPlanetKey = planetenKeyAusName(this.config.angriffsPlanet, sp);
    /* Der Angriffsplaner hat diesen Planeten autorisiert → Plan übernimmt (kein Doppelfeuer) */
    if (angriffsplan.liste(this.kontoId).some(e => e.aktiv && e.planetKey === angriffsPlanetKey)) return;
    const planet = sp.planeten[angriffsPlanetKey];
    if (!planet) return;
    const schiffe = { ...this.config.angriffsSchiffe };
    for (const k in schiffe) if (((planet.schiffe || {})[k] || 0) < schiffe[k]) return;
    /* Zeitplaner: nur Angriffsfenster; Hin- UND Rückflug müssen vor Fenster-Ende landen */
    const ztp = this._ztpStatus();
    if (ztp.aktiv && !ztp.angriff) return;
    let maxS = this.config.maxFlugzeitSekunden || 9000;   // ≤ 150 min (umgeht auch die ~240-min-Zone)
    if (ztp.aktiv && ztp.minBisEnde != null) {
      maxS = Math.min(maxS, Math.max(0, Math.floor((ztp.minBisEnde * 60) / 2) - 60));
      if (maxS <= 0) return;   // kein Zeitfenster mehr für Roundtrip
    }
    /* Kandidaten: alle NPC-Planeten auf Position 4 */
    const exclusions = new Set(this.state.exclusions);
    const unterwegs = new Set(this._eigeneFlotten().filter(f => f.zweck === 'angriff').map(f => f.zielPlanetKey));
    let bestes = null;
    for (const sysKey in z.universum.systeme) {
      const eintrag = z.universum.systeme[sysKey].planeten['4'];
      if (!eintrag || eintrag.besitzer !== 'npc') continue;
      const key = sysKey + ':4';
      if (exclusions.has(key) || unterwegs.has(key)) continue;
      const dist = this.api.dist(angriffsPlanetKey, sysKey, 4);
      if (dist === null || dist <= 0) continue;
      const fz = this.api.flugzeit(schiffe, dist, 100, true);
      if (fz.flugzeit > maxS) continue;
      if (!bestes || fz.flugzeit < bestes.flugzeit) bestes = { sysKey, dist, fz };
    }
    if (!bestes) return;
    if (!await this._planetWechseln(angriffsPlanetKey)) { melde('⚠️ Angriff: Planetwechsel fehlgeschlagen'); return; }
    const r = await this.client.befehl('angriff', { schiffe, zielSys: bestes.sysKey, zielPos: 4 });
    if (r && r.ok === true) {
      this.state.exclusions.push(bestes.sysKey + ':4');
      if (this.state.exclusions.length > 400) this.state.exclusions = this.state.exclusions.slice(-400);
      this.store.saveBotState(this.state);
      melde('⚔️ Angriff: 10 MFS → ' + bestes.sysKey + ':4 (Ankunft in ' + Math.round(bestes.fz.flugzeit / 60) + ' min)');
      log.aktion('NPC-Angriff gesendet: ' + bestes.sysKey + ':4');
    } else {
      this._meldBlocker('angriff-fehlschlag', 'Angriff auf ' + bestes.sysKey + ':4 fehlgeschlagen: ' + ((r && r.grund) || '?'), melde);
    }
  }

  /* ---------- Angriffsplaner: authorisierte Planeten (Zeitplaner-gekoppelt) ----------
     Angekreuzte EIGENE Planeten fliegen automatisch den nächsten NPC-Ziel-Planeten
     (Position 4) innerhalb ihres eigenen Umkreises — nur im Angriffsfenster, mit
     Reserve-Flottenplatz für Saveflüge, pro Planet mit Cooldown.
     Pro Lauf maximal EIN Plan-Angriff; manuelle Raids bleiben unberührt. */
  async _pruefeAngriffsplan(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !z.universum || !sp || !sp.planeten) return;
    const ztp = this._ztpStatus();
    if (ztp.aktiv && !ztp.angriff) return;                       // Nachtpause — kein Plan-Angriff
    if (this._freieFlottenplaetze(sp) < 2) return;               // Reserve für Saveflug
    let maxS = this.config.maxFlugzeitSekunden || 9000;
    if (ztp.aktiv && ztp.minBisEnde != null) {
      maxS = Math.min(maxS, Math.max(0, Math.floor((ztp.minBisEnde * 60) / 2) - 60));
      if (maxS <= 0) return;                                     // Fenster schließt gleich
    }
    const reif = angriffsplan.reifeEintraege(this.kontoId);
    if (!reif.length) return;
    const unterwegs = new Set(this._eigeneFlotten().filter(f => f.zweck === 'angriff').map(f => f.zielPlanetKey));
    const exclusions = new Set(this.state.exclusions);
    for (const e of reif) {
      const planet = sp.planeten[e.planetKey];
      if (!planet) continue;
      const schiffe = e.schiffe;
      let fehlt = false;
      for (const k in schiffe) if (((planet.schiffe || {})[k] || 0) < schiffe[k]) { fehlt = true; break; }
      if (fehlt) continue;                                       // Schiffe noch nicht da — nächster Planet
      /* Nächster NPC-4 innerhalb Umkreis + Flugzeit-Fenster */
      let bestes = null;
      for (const sysKey in z.universum.systeme) {
        const eintrag = z.universum.systeme[sysKey].planeten['4'];
        if (!eintrag || eintrag.besitzer !== 'npc') continue;
        const key = sysKey + ':4';
        if (exclusions.has(key) || unterwegs.has(key)) continue;
        const dist = this.api.dist(e.planetKey, sysKey, 4);
        if (dist === null || dist <= 0 || dist > e.umkreis) continue;
        const fz = this.api.flugzeit(schiffe, dist, 100, true);
        if (fz.flugzeit > maxS) continue;                        // zu weit für dieses Fenster
        if (!bestes || fz.flugzeit < bestes.fz.flugzeit) bestes = { sysKey, dist, fz };
      }
      if (!bestes) continue;                                     // kein Ziel im Umkreis — nächster Planet
      if (!await this._planetWechseln(e.planetKey)) { melde('⚠️ Angriffsplaner: Planetwechsel zu ' + (planet.name || e.planetKey) + ' fehlgeschlagen'); return; }
      const r = await this.client.befehl('angriff', { schiffe, zielSys: bestes.sysKey, zielPos: 4 });
      if (r && r.ok === true) {
        angriffsplan.markiereAngegriffen(e.id);
        this.state.exclusions.push(bestes.sysKey + ':4');
        if (this.state.exclusions.length > 400) this.state.exclusions = this.state.exclusions.slice(-400);
        this.store.saveBotState(this.state);
        melde('🎯 Angriffsplan (' + (planet.name || e.planetKey) + '): ' + Object.keys(schiffe).map(k => schiffe[k] + '× ' + k).join(', ') +
          ' → ' + bestes.sysKey + ':4 (Ankunft in ' + Math.round(bestes.fz.flugzeit / 60) + ' min)');
        log.aktion('Angriffsplan-Angriff gesendet: ' + e.planetKey + ' → ' + bestes.sysKey + ':4');
        return;                                                  // pro Lauf max. ein Plan-Angriff
      }
      this._meldBlocker('angriffsplan-' + e.id, 'Angriffsplan ' + (planet.name || e.planetKey) + ' fehlgeschlagen: ' + ((r && r.grund) || '?'), melde);
      return;
    }
  }

  /* ---------- Forschung: explizite Warteschlange (Vorrang) ----------
     Abarbeitung FIFO: nächster Eintrag startet, sobald Labor frei UND alles
     bezahlbar ist. Sonst WARTEN bis genug Ressourcen da sind (kein Abbruch,
     kein Überspringen, Blocker nur einmal gemeldet). */
  async _forschungQueue(sp, melde) {
    if (sp.forschungsauftrag) return;               // läuft schon — niemals eingreifen
    const queue = this.state.warteschlange.forschung;
    const key = queue[0];
    const lvl = (sp.forschung && sp.forschung[key]) || 0;
    const kosten = this.api.forschungKosten(key);
    if (!this._resseReichen(sp, kosten)) {
      this._meldBlocker('forschung-q-' + key + '-lvl' + (lvl + 1),
        'Forschungswarteschlange: ' + key + ' Lv.' + (lvl + 1) + ' unbezahlbar — warte auf Ressourcen (' + fmtZ(kosten.metall) + '/' + fmtZ(kosten.kristall) + ' RS)', melde);
      return;                                        // warten, nichts überspringen
    }
    const r = await this.client.befehl('forschen', { key });
    if (r && r.ok === true) {
      queue.shift();
      this.store.saveBotState(this.state);
      melde('🔬 Forschung (Warteschlange): ' + key + ' → Lv.' + (lvl + 1));
      log.aktion('Forschung (Queue): ' + key);
    } else if (r && /ressource|tritium|metall|kristall|nicht genug/i.test(r.grund || '')) {
      this._meldBlocker('forschung-q-' + key + '-lvl' + (lvl + 1), 'Forschung ' + key + ' Lv.' + (lvl + 1) + ': ' + r.grund, melde);
    } else if (r && r.grund) {
      this._meldBlocker('forschung-q-fehler-' + key, 'Forschung ' + key + ': ' + r.grund, melde);
    }
  }

  /* ---------- Forschung: Auto-Regel (nur die erlaubten, niedrigste Stufe) ---------- */
  async _forschungAuto(sp, melde) {
    if (sp.forschungsauftrag) return;   // läuft schon — niemals abbrechen/ändern
    let bester = null;
    for (const key of this.config.forschungsReihenfolge) {
      const lvl = (sp.forschung && sp.forschung[key]) || 0;
      if (!bester || lvl < bester.lvl) bester = { key, lvl };
    }
    if (!bester) return;
    const kosten = this.api.forschungKosten(bester.key);
    if (!this._resseReichen(sp, kosten)) {
      /* nicht bezahlbar → still WARTEN bis genug Ressourcen da sind */
      this._meldBlocker('forschung-' + bester.key + '-lvl' + (bester.lvl + 1),
        'Forschung ' + bester.key + ' Lv.' + (bester.lvl + 1) + ' unbezahlbar — warte auf Ressourcen (' + fmtZ(kosten.metall) + '/' + fmtZ(kosten.kristall) + ' RS)', melde);
      return;
    }
    const r = await this.client.befehl('forschen', { key: bester.key });
    if (r && r.ok === true) {
      melde('🔬 Forschung gestartet: ' + bester.key + ' → Lv.' + (bester.lvl + 1));
      log.aktion('Forschung: ' + bester.key);
    } else if (r && /ressource|tritium|metall|kristall|nicht genug/i.test(r.grund || '')) {
      this._meldBlocker('forschung-' + bester.key + '-lvl' + (bester.lvl + 1), 'Forschung ' + bester.key + ' Lv.' + (bester.lvl + 1) + ' fehlgeschlagen: ' + r.grund, melde);
    }
  }

  /* Summe des AKTIVEN Planeten >= Kosten? (Der Server zieht Forschungskosten
     NUR vom aktiven Planeten ab — nicht von der Summe aller Planeten!) */
  _resseReichen(sp, kosten) {
    const p = sp && sp.planeten && sp.planeten[sp.aktiverPlanet];
    const r = (p && p.ressourcen) || { metall: 0, kristall: 0, tritium: 0 };
    return (r.metall || 0) >= kosten.metall && (r.kristall || 0) >= kosten.kristall && (r.tritium || 0) >= kosten.tritium;
  }

  /* ---------- Warteschlangen: Gebäude + Schiffe ----------
     Explizite Benutzer-Aufträge. Nie Abbruch laufender Aufträge; starts nur
     wenn der Platz frei ist; unbezahlbar → warten (Blocker einmal). */
  async _pruefeWarteschlangen(melde) {
    const sp = this._spieler();
    const w = this.state.warteschlange;
    if (!sp || !w) return;

    /* Gebäude: pro Planet max. 1 neuer Auftrag pro Lauf, nur wenn baufrei */
    for (const pk in w.gebaeude) {
      const queue = w.gebaeude[pk];
      if (!queue || !queue.length) continue;
      const planet = sp.planeten[pk];
      if (!planet) continue;
      if (planet.bauauftrag) continue;                       // Platz belegt — abwarten
      const key = queue[0];
      if (!bezahlbar(planet, key, this.api)) {
        this._meldBlocker('ws-bau-' + pk + '-' + key,
          'Gebäude-Warteschlange: ' + key + ' auf ' + (planet.name || pk) + ' unbezahlbar — warte auf Ressourcen', melde);
        continue;
      }
      if (!await this._planetWechseln(pk)) continue;
      const r = await this.client.befehl('bauen', { key });
      if (r && r.ok === true) {
        queue.shift();
        this.store.saveBotState(this.state);
        melde('🏗️ Bau (Warteschlange): ' + (planet.name || pk) + ' → ' + key);
        log.aktion('Bau (Queue): ' + key + ' auf ' + pk);
      } else if (r && /ressource|nicht genug/i.test(r.grund || '')) {
        /* still warten */
      } else if (r && r.grund) {
        this._meldBlocker('ws-baufehl-' + pk + '-' + key, 'Bau ' + key + ' auf ' + (planet.name || pk) + ': ' + r.grund, melde);
      }
    }

    /* Schiffe: pro Planet max. 1 Auftrag pro Lauf, nur wenn Werft frei (kein schiffAuftrag/Queue) */
    for (const pk in w.schiffe) {
      const queue = w.schiffe[pk];
      if (!queue || !queue.length) continue;
      const planet = sp.planeten[pk];
      if (!planet) continue;
      if (planet.schiffAuftrag || (planet.schiffQueue && planet.schiffQueue.length)) continue;
      const auf = queue[0];
      if (!await this._planetWechseln(pk)) continue;
      const r = await this.client.befehl('schiffeBauen', { key: auf.key, menge: auf.menge });
      if (r && r.ok === true) {
        queue.shift();
        this.store.saveBotState(this.state);
        melde('🚀 Schiffsbau (Warteschlange): ' + auf.menge + '× ' + auf.key + ' auf ' + (planet.name || pk));
        log.aktion('Schiffsbau (Queue): ' + auf.menge + '× ' + auf.key + ' auf ' + pk);
      } else if (r && /ressource|nicht genug/i.test(r.grund || '')) {
        /* still warten */
      } else if (r && r.grund) {
        this._meldBlocker('ws-schiff-' + pk + '-' + auf.key, 'Schiffsbau ' + auf.menge + '× ' + auf.key + ': ' + r.grund, melde);
      }
    }

    /* Verteidigung: pro Planet max. 1 Auftrag pro Lauf, nur wenn Verteidigungs-Platz frei */
    for (const pk in w.verteidigung) {
      const queue = w.verteidigung[pk];
      if (!queue || !queue.length) continue;
      const planet = sp.planeten[pk];
      if (!planet) continue;
      if (planet.verteidigungAuftrag || (planet.verteidigungQueue && planet.verteidigungQueue.length)) continue;
      const auf = queue[0];
      if (!await this._planetWechseln(pk)) continue;
      const r = await this.client.befehl('verteidigungBauen', { key: auf.key, menge: auf.menge });
      if (r && r.ok === true) {
        queue.shift();
        this.store.saveBotState(this.state);
        melde('🛡 Verteidigung (Warteschlange): ' + auf.menge + '× ' + auf.key + ' auf ' + (planet.name || pk));
        log.aktion('Verteidigung (Queue): ' + auf.menge + '× ' + auf.key + ' auf ' + pk);
      } else if (r && /ressource|nicht genug/i.test(r.grund || '')) {
        /* still warten */
      } else if (r && r.grund) {
        this._meldBlocker('ws-vert-' + pk + '-' + auf.key, 'Verteidigung ' + auf.menge + '× ' + auf.key + ': ' + r.grund, melde);
      }
    }
  }

  /* ---------- Auto-Spionage: NPC-Ziele ausspionieren, die noch keinen frischen Bericht haben ---------- */
  async _pruefeSpionage(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !z.universum || !sp) return;
    if (this._freieFlottenplaetze(sp) < 2) return;   // 1 Platz als Saveflug-Reserve
    const sonden = Math.max(1, Number(this.config.sondenProZiel) || 3);
    const exclusions = new Set(this.state.exclusions);
    const unterwegs = new Set(this._eigeneFlotten().filter(f => f.zweck === 'spionage').map(f => f.zielPlanetKey));
    /* Planet mit genug Sonden finden */
    let startKey = null, startPlanet = null;
    for (const pk of this._planetenKeys(sp)) {
      const p = sp.planeten[pk];
      if (((p.schiffe || {}).spionagesonde || 0) >= sonden) { startKey = pk; startPlanet = p; break; }
    }
    if (!startPlanet) { this._meldBlocker('spionage-keine-sonden', 'Auto-Spionage: keine Sonden vorhanden', melde); return; }
    /* Kandidaten: NPC-Planeten Position 4, nicht exclused, nicht unterwegs, noch nicht (vor 24 h) gespäht */
    const jetzt = Date.now();
    for (const sysKey in z.universum.systeme) {
      const posObj = z.universum.systeme[sysKey].planeten || {};
      const zielKey = sysKey + ':4';
      const p = posObj[4];
      if (!p || p.besitzer !== 'npc') continue;
      if (exclusions.has(zielKey) || unterwegs.has(zielKey)) continue;
      if (this.state.gespaht[zielKey] && jetzt - this.state.gespaht[zielKey] < 24 * 3600 * 1000) continue;
      /* Flugzeit-Check */
      const dist = this.api.dist(startKey, sysKey, 4);
      if (dist == null) continue;
      const fz = this.api.flugzeit({ spionagesonde: sonden }, dist, 100, false);
      if (fz.flugzeit > (this.config.maxFlugzeitSekunden || 9000)) continue;
      if (!await this._planetWechseln(startKey)) continue;
      const r = await this.client.befehl('spionage', { zielSys: sysKey, zielPos: 4, sonden });
      if (r && r.ok === true) {
        this.state.gespaht[zielKey] = jetzt;
        /* alte Einträge aufräumen */
        for (const k in this.state.gespaht) if (jetzt - this.state.gespaht[k] > 7 * 24 * 3600 * 1000) delete this.state.gespaht[k];
        this.store.saveBotState(this.state);
        melde('🛰 Spionage: ' + sonden + ' Sonden → ' + sysKey + ':4');
        log.aktion('Spionage: ' + sonden + ' Sonden → ' + sysKey + ':4');
        break;   // max. 1 Spionage-Start pro Lauf
      } else if (r && r.grund) {
        this._meldBlocker('spionage-' + zielKey, 'Spionage ' + zielKey + ': ' + r.grund, melde);
        break;
      }
    }
  }

  /* ---------- Auto-Kolonisation: nächste freie Universum-Position ---------- */
  async _pruefeKolonisation(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !z.universum || !sp) return;
    if (this._freieFlottenplaetze(sp) < 2) return;   // Reserve für Saveflug
    /* Kolonieschiff finden */
    let startKey = null;
    for (const pk of this._planetenKeys(sp)) {
      if (((sp.planeten[pk].schiffe || {}).kolonieschiff || 0) >= 1) { startKey = pk; break; }
    }
    if (!startKey) return;
    /* Freie Positionen im Universum sammeln: Position 1..15 ohne Planet */
    const frei = [];
    for (const sysKey in z.universum.systeme) {
      const posObj = z.universum.systeme[sysKey].planeten || {};
      for (let pos = 1; pos <= 15; pos++) {
        if (!posObj[pos]) frei.push({ sysKey, pos });
      }
    }
    if (!frei.length) return;
    /* Nächstgelegene freie Position (Distanz ab Startplanet) */
    frei.sort((a, b) => {
      const da = this.api.dist(startKey, a.sysKey, a.pos), db = this.api.dist(startKey, b.sysKey, b.pos);
      return (da == null ? 1e9 : da) - (db == null ? 1e9 : db);
    });
    const ziel = frei[0];
    const dist = this.api.dist(startKey, ziel.sysKey, ziel.pos);
    if (dist == null) return;
    const fz = this.api.flugzeit({ kolonieschiff: 1 }, dist, 100, false);
    if (fz.flugzeit > (this.config.maxFlugzeitSekunden || 9000)) {
      this._meldBlocker('kolonisation-zuweit', 'Kolonisation: nächste freie Position zu weit weg', melde);
      return;
    }
    if (!await this._planetWechseln(startKey)) return;
    const r = await this.client.befehl('kolonisieren', { zielSys: ziel.sysKey, zielPos: ziel.pos });
    if (r && r.ok === true) {
      melde('🛸 Kolonisation: Kolonieschiff → ' + ziel.sysKey + ':' + ziel.pos);
      log.aktion('Kolonisation: → ' + ziel.sysKey + ':' + ziel.pos);
    } else if (r && r.grund) {
      this._meldBlocker('kolonisation-' + ziel.sysKey + '-' + ziel.pos, 'Kolonisation: ' + r.grund, melde);
    }
  }

  /* ---------- Minen-Optimierung: Leistung senken statt nur Kraftwerke bauen ----------
     Läuft ohne Planetwechsel (Befehl minenLeistung nimmt planet mit).
     Pro Lauf max. 1 Planet; stellt auf 100 % zurück, wenn wieder Energie übrig ist. */
  async _optimiereMinen(melde) {
    const sp = this._spieler();
    if (!sp) return;
    for (const pk of this._planetenKeys(sp)) {
      let res;
      try { res = this.api.minenOptimal(pk); } catch (e) { continue; }
      if (!res) continue;
      const aktuell = this.state.minenLeistung[pk];
      if (!res.aktiv) {
        /* genug Energie — ggf. auf 100 % zurücksetzen (nur wenn wir gesenkt hatten) */
        if (aktuell != null && aktuell < 100) {
          if (!await this._setzeMinenLeistung(pk, res.minen || [], 100)) continue;
          delete this.state.minenLeistung[pk];
          this.store.saveBotState(this.state);
          melde('⚡ ' + (sp.planeten[pk].name || pk) + ': Minen zurück auf 100 %');
          log.aktion('Minen 100% auf ' + pk);
        }
        continue;
      }
      if (aktuell === res.prozent) continue;   // schon eingestellt
      if (!await this._setzeMinenLeistung(pk, res.minen, res.prozent)) continue;
      this.state.minenLeistung[pk] = res.prozent;
      this.store.saveBotState(this.state);
      melde('⚡ ' + (sp.planeten[pk].name || pk) + ': Minenleistung auf ' + res.prozent + ' % (Energie-Defizit ausgeglichen)');
      log.aktion('Minen ' + res.prozent + '% auf ' + pk);
      break;   // pro Lauf max. 1 Planet
    }
  }
  async _setzeMinenLeistung(pk, minen, prozent) {
    for (const k of minen) {
      const r = await this.client.befehl('minenLeistung', { planet: pk, key: k, prozent });
      if (!r || r.ok !== true) {
        if (r && r.grund) this._meldBlocker('minen-' + pk + '-' + k, 'Minenleistung ' + k + ': ' + r.grund, () => {});
        return false;
      }
      await new Promise(res => setTimeout(res, 120));
    }
    return true;
  }

  /* ---------- Auto-Verteidigung: unterste Schwellenwert → Charge bauen (max. 1/Lauf) ---------- */
  async _pruefeAutoVerteidigung(melde) {
    const sp = this._spieler();
    if (!sp) return;
    const reg = this.config.verteidigungRegel || {};
    const key = reg.key || 'flak';
    const minimum = Number(reg.minimum) || 10;
    const ladung = Math.max(1, Number(reg.ladung) || 5);
    for (const pk of this._planetenKeys(sp)) {
      const p = sp.planeten[pk];
      const hat = (p.verteidigung || {})[key] || 0;
      if (hat >= minimum) continue;
      if (p.verteidigungAuftrag || (p.verteidigungQueue && p.verteidigungQueue.length)) continue;
      /* Bezahlbarkeit der Ladung prüfen */
      let kosten = null;
      try { kosten = this.api.verteidigungKosten(key, ladung); } catch (e) { continue; }
      const r0 = p.ressourcen || {};
      if (kosten && ((r0.metall || 0) < kosten.metall || (r0.kristall || 0) < kosten.kristall || (r0.tritium || 0) < kosten.tritium)) {
        this._meldBlocker('autovert-' + pk, 'Auto-Verteidigung: ' + ladung + '× ' + key + ' auf ' + (p.name || pk) + ' — Ressourcen fehlen, warte', melde);
        continue;
      }
      if (!await this._planetWechseln(pk)) continue;
      const r = await this.client.befehl('verteidigungBauen', { key, menge: ladung });
      if (r && r.ok === true) {
        melde('🛡 Auto-Verteidigung: ' + ladung + '× ' + key + ' auf ' + (p.name || pk) + ' (' + hat + '/' + minimum + ')');
        log.aktion('Auto-Verteidigung: ' + ladung + '× ' + key + ' auf ' + pk);
        break;
      } else if (r && r.grund && !/ressource|nicht genug/i.test(r.grund)) {
        this._meldBlocker('autovert-' + pk, 'Auto-Verteidigung ' + key + ': ' + r.grund, melde);
        break;
      }
    }
  }

  /* ---------- Auto-Kraftwerke: Energie-Defizit bleibt → Kraftwerk bauen (max. 1/Lauf) ---------- */
  async _pruefeAutoKraftwerke(melde) {
    const sp = this._spieler();
    if (!sp) return;
    let worst = null, worstFaktor = 1;
    for (const pk of this._planetenKeys(sp)) {
      const p = sp.planeten[pk];
      if (p.bauauftrag) continue;                       // Bauplatz belegt — abwarten
      let e = null;
      try { e = this.api.energie(pk); } catch (err) { continue; }
      if (e && e.faktor != null && e.faktor < 1 && e.faktor < worstFaktor) { worst = pk; worstFaktor = e.faktor; }
    }
    if (!worst) return;
    const p = sp.planeten[worst];
    if (!bezahlbar(p, 'kraftwerk', this.api)) {
      this._meldBlocker('autokw-' + worst, 'Auto-Kraftwerk: ' + (p.name || worst) + ' kann kein Kraftwerk bezahlen — warte', melde);
      return;
    }
    if (!await this._planetWechseln(worst)) return;
    const r = await this.client.befehl('bauen', { key: 'kraftwerk' });
    if (r && r.ok === true) {
      melde('🏭 Auto-Kraftwerk: ' + (p.name || worst) + ' (Energie ' + Math.round(worstFaktor * 100) + ' %)');
      log.aktion('Auto-Kraftwerk auf ' + worst);
    } else if (r && r.grund) {
      this._meldBlocker('autokw-' + worst, 'Auto-Kraftwerk: ' + r.grund, melde);
    }
  }

  /* ---------- Auto-Sonden-Nachschub: Sondenbestand unter Ziel → nachbauen ---------- */
  async _pruefeAutoSonden(melde) {
    const sp = this._spieler();
    if (!sp) return;
    const ziel = Math.max(1, Number(this.config.sondenZiel) || 30);
    let gesamt = 0, bestePk = null, besteFrei = false;
    for (const pk of this._planetenKeys(sp)) {
      const p = sp.planeten[pk];
      gesamt += (p.schiffe || {}).spionagesonde || 0;
      if (!bestePk && !p.schiffAuftrag && !(p.schiffQueue && p.schiffQueue.length)) { bestePk = pk; besteFrei = true; }
    }
    if (gesamt >= ziel) return;
    if (!bestePk) return;                              // keine Werft frei — abwarten
    /* so viel wie bezahlbar nachbauen (min. 1) */
    let menge = ziel - gesamt;
    try {
      while (menge > 1) {
        const k = this.api.schiffKosten('spionagesonde', menge);
        const r0 = sp.planeten[bestePk].ressourcen || {};
        if ((r0.metall || 0) >= k.metall && (r0.kristall || 0) >= k.kristall && (r0.tritium || 0) >= k.tritium) break;
        menge = Math.floor(menge / 2);
      }
    } catch (e) { return; }
    if (!await this._planetWechseln(bestePk)) return;
    const r = await this.client.befehl('schiffeBauen', { key: 'spionagesonde', menge });
    if (r && r.ok === true) {
      melde('🛰 Auto-Sonden: ' + menge + '× Spionagesonde nachgebaut (' + gesamt + '/' + ziel + ')');
      log.aktion('Auto-Sonden: ' + menge + '× auf ' + bestePk);
    } else if (r && r.grund && !/ressource|nicht genug/i.test(r.grund)) {
      this._meldBlocker('autosonden', 'Auto-Sonden: ' + r.grund, melde);
    }
  }

  /* ---------- Auto-Verkauf: Überschuss über Schwelle → an Handelsposten (1 Transaktion/Lauf) ---------- */
  async _pruefeAutoVerkauf(melde) {
    const sp = this._spieler();
    if (!sp) return;
    const schwellen = this.config.verkaufSchwelle || {};
    for (const res of ['metall', 'kristall', 'tritium']) {
      const schwelle = Number(schwellen[res]) || 0;
      if (!schwelle) continue;
      let gesamt = 0;
      for (const pk of this._planetenKeys(sp)) gesamt += (sp.planeten[pk].ressourcen || {})[res] || 0;
      const ueberschuss = gesamt - schwelle;
      if (ueberschuss < 1000) continue;                // POSTEN_MINDESTMENGE
      const menge = Math.floor(ueberschuss / 1000) * 1000;
      const r = await this.client.befehl('anPostenVerkaufen', { ressource: res, menge });
      if (r && r.ok === true) {
        melde('💹 Auto-Verkauf: ' + fmtZ(menge) + ' ' + res + ' an Handelsposten');
        log.aktion('Auto-Verkauf: ' + menge + ' ' + res);
        break;                                          // max. 1 Verkauf pro Lauf
      } else if (r && r.grund) {
        this._meldBlocker('autoverkauf-' + res, 'Auto-Verkauf ' + res + ': ' + r.grund, melde);
        break;
      }
    }
  }

  /* ---------- Auto-Kauf: Bestand unter Schwelle → am Handelsposten kaufen (1 Kauf/Lauf) ---------- */
  async _pruefeAutoKauf(melde) {
    const sp = this._spieler();
    if (!sp) return;
    const schwellen = this.config.kaufSchwelle || {};
    let posten = null;
    try { posten = this.api.postenDaten(); } catch (e) { return; }
    const kurse = posten && posten.kurse;
    if (!kurse) return;
    const credits = sp.credits || 0;
    for (const res of ['metall', 'kristall', 'tritium']) {
      const schwelle = Number(schwellen[res]) || 0;
      if (!schwelle) continue;
      let gesamt = 0;
      for (const pk of this._planetenKeys(sp)) gesamt += (sp.planeten[pk].ressourcen || {})[res] || 0;
      if (gesamt >= schwelle) continue;
      /* Posten verkauft AN den Spieler zum 'verkauf'-Preis (pro 1000) */
      const preis = (kurse[res] && kurse[res].verkauf) || 0;
      if (!preis) continue;
      const mengeMax = Math.floor((schwelle - gesamt) / 1000) * 1000;   // POSTEN_MINDESTMENGE
      if (mengeMax < 1000) continue;
      const menge = Math.min(mengeMax, Math.floor(credits / preis) * 1000);
      if (menge < 1000) continue;                                        // Credits reichen nicht → still warten
      const r = await this.client.befehl('vomPostenKaufen', { ressource: res, menge });
      if (r && r.ok === true) {
        melde('💹 Auto-Kauf: ' + fmtZ(menge) + ' ' + res + ' am Posten (' + fmtZ(gesamt) + '/' + fmtZ(schwelle) + ')');
        log.aktion('Auto-Kauf: ' + menge + ' ' + res + ' für ' + (menge / 1000) * preis + ' Credits');
        break;                                                            // max. 1 Kauf pro Lauf
      } else if (r && r.grund) {
        this._meldBlocker('autokauf-' + res, 'Auto-Kauf ' + res + ': ' + r.grund, melde);
        break;
      }
    }
  }

  /* ---------- Auto-Recycling: Recycler-Flotte zum nächsten Trümmerfeld (1 Start/Lauf) ---------- */
  async _pruefeAutoRecyceln(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !sp || !z.universum || !z.universum.truemmerfelder) return;
    const tfs = z.universum.truemmerfelder;
    const anzahl = Math.max(1, Number(this.config.recyclerAnzahl) || 10);
    const maxS = Math.max(5, Number(this.config.recyclerMaxMinuten) || 90) * 60;
    if (this._freieFlottenplaetze(sp) <= 1) return;                        // Saveflug-Reserve
    const unterwegs = new Set(this._eigeneFlotten().filter(f => f.zweck === 'recyclen').map(f => f.zielPlanetKey));
    /* Startplan mit den meisten Recyclern */
    let startPk = null, startP = null, besteR = 0;
    for (const pk of this._planetenKeys(sp)) {
      const p = sp.planeten[pk];
      const r = (p.schiffe || {}).recycler || 0;
      if (r >= anzahl && r > besteR) { startPk = pk; startP = p; besteR = r; }
    }
    if (!startPk) return;
    /* Nächstes Trümmerfeld mit genug Trümmern */
    let bestes = null;
    for (const tfKey in tfs) {
      const tf = tfs[tfKey];
      if (!tf || ((tf.metall || 0) + (tf.kristall || 0)) < 5000) continue;
      if (unterwegs.has(tfKey)) continue;                                  // schon Flotte unterwegs
      const[sysKey, posTxt] = String(tfKey).split(':');
      const pos = parseInt(posTxt, 10);
      if (!sysKey || !pos) continue;
      const dist = this.api.dist(startPk, sysKey, pos);
      if (dist === null || dist <= 0) continue;
      const fz = this.api.flugzeit({ recycler: anzahl }, dist, 100, false);
      if (fz.flugzeit > maxS) continue;
      if (!bestes || fz.flugzeit < bestes.fz.flugzeit) bestes = { sysKey, pos, fz };
    }
    if (!bestes) return;
    if (((startP.ressourcen || {}).tritium || 0) < bestes.fz.tritium) {
      this._meldBlocker('autocyc-tritium', 'Auto-Recycling: Tritium reicht nicht für ' + bestes.sysKey + ':' + bestes.pos, melde);
      return;
    }
    if (!await this._planetWechseln(startPk)) return;
    const r = await this.client.befehl('recyclen', { schiffe: { recycler: anzahl }, zielSys: bestes.sysKey, zielPos: bestes.pos });
    if (r && r.ok === true) {
      melde('♻️ Auto-Recycling: ' + anzahl + ' Recycler → ' + bestes.sysKey + ':' + bestes.pos + ' (Ankunft in ' + Math.round(bestes.fz.flugzeit / 60) + ' min)');
      log.aktion('Auto-Recycling: ' + anzahl + ' Recycler → ' + bestes.sysKey + ':' + bestes.pos);
    } else if (r && r.grund) {
      this._meldBlocker('autocyc-' + bestes.sysKey, 'Auto-Recycling: ' + r.grund, melde);
    }
  }

  /* ---------- Bau (max. 1 Bezahlbares pro Kolonie pro Lauf; Alpha nur Werft/PA) ---------- */
  async _pruefeBau(melde) {
    const sp = this._spieler();
    const alphaKey = planetenKeyAusName(this.config.angriffsPlanet, sp);
    for (const key of this._planetenKeys(sp)) {
      const planet = sp.planeten[key];
      if (planet.bauauftrag) continue;                       // niemals in laufende Aufträge eingreifen
      let baufehl = null;
      const planRaw = (this.config.bauPlan || {})[key];
      const plane = Array.isArray(planRaw) ? planRaw : (planRaw && planRaw.key ? [planRaw] : []);
      if (plane.length) {
        /* Expliziter Bau-Plan hat Vorrang vor der Standard-Logik (erste offene Position) */
        for (const p of plane) {
          if (p && p.key && ((planet.gebaeude || {})[p.key] || 0) < (Number(p.bis) || 1)) { baufehl = p.key; break; }
        }
        /* Bezahlbarkeits-Gate: ohne würde der Bot JEDEM Lauf 'bauen' ans Spiel senden
           und es mit Ablehnungen spammen, solange die Ressourcen fehlen (nur melden,
           dann warten — wie bei Forschung/Warteschlange) */
        if (baufehl && !bezahlbar(planet, baufehl, this.api)) {
          this._meldBlocker('plan-bau-' + key + '-' + baufehl,
            'Bau-Plan: ' + baufehl + ' auf ' + (planet.name || key) + ' unbezahlbar — warte auf Ressourcen', melde);
          continue;                       /* dieser Planet wartet; andere weiter prüfen */
        }
      } else if (key === alphaKey) {
        baufehl = this._alphaBau(planet, key);
      } else {
        baufehl = this._kolonieBau(planet, key);
      }
      if (!baufehl) continue;
      if (!await this._planetWechseln(key)) continue;
      const r = await this.client.befehl('bauen', { key: baufehl });
      if (r && r.ok === true) {
        melde('🏗️ Bau gestartet: ' + (planet.name || key) + ' → ' + baufehl);
        log.aktion('Bau: ' + baufehl + ' auf ' + key);
        break; // max. 1 Bau pro Lauf
      } else if (r && /ressourcen|nicht genug/i.test(r.grund || '')) {
        /* nicht bezahlbar → still weiter (kein Blocker-Spam bei Minen) */
      } else if (r && r.grund) {
        this._meldBlocker('bau-' + baufehl + '-' + key, 'Bau ' + baufehl + ' auf ' + (planet.name || key) + ': ' + r.grund, melde);
      }
    }
  }

  /* Alpha: abwechselnd Werft/Produktionsanlage bis Zielstufe 6 */
  _alphaBau(planet, key) {
    const ziel = (this.config.alphaZiel && this.config.alphaZiel) || { raumschiffswerft: 6, produktionsanlage: 6 };
    const g = planet.gebaeude || {};
    const kandi = Object.keys(ziel).filter(k => (g[k] || 0) < ziel[k]);
    if (kandi.length === 0) return null;
    /* Wechsel-Logik: letztes Gebautes bevorzugen, wenn noch unter Ziel */
    const zuletzt = this.state.alphaBauWechsel;
    const other = kandi.find(k => k !== zuletzt);
    const waahl = kandi.includes(zuletzt) && (g[zuletzt] || 0) < ziel[zuletzt] ? zuletzt : (other || kandi[0]);
    if (!bezahlbar(planet, waahl, this.api)) return null;
    this.state.alphaBauWechsel = waahl;
    return waahl;
  }

  /* Kolonien: Kraftwerk bei Engpass, sonst Mine mit niedrigster Produktion */
  _kolonieBau(planet, key) {
    const e = this.api.energie(key);
    let baueKey = null;
    if (e && e.faktor < 0.9) {
      baueKey = 'kraftwerk';
    } else {
      const prod = this.api.stundenProduktion(key) || {};
      const kandidaten = ['metallmine', 'kristallmine', 'tritiummine'];
      let niedrigste = null;
      for (const k of kandidaten) {
        const rate = prod[k === 'metallmine' ? 'metall' : k === 'kristallmine' ? 'kristall' : 'tritium'] || 0;
        if (!niedrigste || rate < niedrigste.rate) niedrigste = { key: k, rate };
      }
      baueKey = niedrigste ? niedrigste.key : null;
    }
    if (!baueKey) return null;
    if (!bezahlbar(planet, baueKey, this.api)) return null;
    return baueKey;
  }
}

/* ---------- kleine Helfer ---------- */
function flugfaehigeSchiffe(schiffe) {
  const out = {};
  for (const k in schiffe || {}) {
    const n = schiffe[k] || 0;
    if (n > 0 && k !== 'kolonieschiff') out[k] = n;
  }
  return out;
}
function sysOf(planetKey) {
  const i = planetKey.lastIndexOf(':');
  return { sys: planetKey.slice(0, i), pos: Number(planetKey.slice(i + 1)) };
}
function planetenKeyAusName(name, sp) {
  if (sp.planeten[name]) return name;
  /* Name → Schlüssel über planet.name suchen */
  for (const k in sp.planeten) if ((sp.planeten[k].name || '').toLowerCase() === String(name).toLowerCase()) return k;
  return name; /* Fallback: direkt ein Schlüssel */
}
function bezahlbar(planet, gebaeudeKey, api) {
  const kosten = api.gebaeudeKosten(gebaeudeKey, planetKeyVon(planet));
  const r = planet.ressourcen || {};
  return (r.metall || 0) >= kosten.metall && (r.kristall || 0) >= kosten.kristall && (r.tritium || 0) >= kosten.tritium;
}
function planetKeyVon(planet) {
  if (planet.sysId !== undefined && planet.position !== undefined) return planet.sysId + ':' + planet.position;
  return null;
}
function fmtZ(n) { return Math.round(n).toLocaleString('de-DE'); }
function gewaehltFlugzeitMin(s) { return s / 60; }

module.exports = { Bot };