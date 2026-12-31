/* bot.js — Rule-Engine: Bedrohungen/Saveflüge, NPC-Angriffe, Forschung, Bau,
   Berichte, Raid-Ticks. Meldebereiche: max. 3 kurze Zeiten pro Lauf, sonst Still. */
const log = require('./logger');
const berichte = require('./berichte');
const raid = require('./raid');
const angriffsplan = require('./angriffsplan');
const notfall = require('./notfall');
const honig = require('./honig');
const projekt=require('./projekt');
const kiFight = require('./ki-fight');
const sonden = require('./sonden');
const transport = require('./transport');
const recycling = require('./recycling');
const abfang = require('./abfang');
const strategie = require('./strategie');
const wirtschaft = require('./wirtschaft');
const chronik = require('./chronik');
const taktik = require('./taktik');
const regeln = require('./module');
const einsatz = require('./einsatz');

const STANDARDS = {
  ...require('./kampf-config').standard,
  ...notfall.STANDARD,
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
  tf: recycling.standard,
  autoRecyceln: false,                        // Recycler zu Trümmerfeldern schicken
  recyclerAnzahl: 10,
  recyclerMaxMinuten: 90,
  bauPlan: {},                                // planetKey → { key: gebaeudeKey, bis: zielstufe }
  angriffsSchiffe: { grosser_frachter: 10 },
  angriffsPlanet: 'alpha',
  autoFightModus: 'npc',
  forschungsReihenfolge: ['waffensystem', 'schildsysteme', 'materialforschung'],
  forschungsZiele: {},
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
    this._notfallTimer = null;
    this._saveVersuche = new Map();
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
    clearInterval(this._notfallTimer);
    this._notfallTimer = setInterval(async()=>{
      await this.notfallTick();
      try { await honig.tick(this); }
      catch (e) { this.lockStatus={text:'Prüfung fehlgeschlagen'};log.fehler('Honigtopf: '+e.message); }
      await this.abfangTick();
    },500);
    this._raidTimer = setInterval(() => {
      this._raidTick();
      // Lokale Uhr prüfen, damit das Laufintervall den Nachtstart nicht verschiebt.
      if (!this.gestoppt && !this.pausiert && this.config.savefluege && this._ztpStatus().saveflug) {
        this._pruefeSaveflugGeplant(text => log.aktion(text))
          .catch(e => log.fehler('Nachtflug: ' + e.message));
      }
    }, 2000);
    log.info('Bot gestartet (Intervall ' + Math.round(ms / 1000) + ' s)');
    this.merkeBetrieb?.();
    this.einmal('start');
  }
  stoppe(beenden=false) {
    this.gestoppt = true;
    clearInterval(this._notfallTimer);
    if (this._laufTimer) clearInterval(this._laufTimer);
    if (this._raidTimer) clearInterval(this._raidTimer);
    this._laufTimer = this._raidTimer = null;
    if (!beenden) this.merkeBetrieb?.();
    log.info('Bot gestoppt');
  }
  pausiere() { this.pausiert = true; this.merkeBetrieb?.(); log.info('Bot pausiert'); }
  weiter() { this.pausiert = false; this.merkeBetrieb?.(); log.info('Bot weiter'); }

  async _raidTick() {
    if (this.gestoppt || !this.client.verbunden) return;
    try {
      await raid.tick(this.spielClient || this.client, this.api, this.config, text => {
        strategie.notiz(this,text);
        this.onReport?.([text]);
      }, this.kontoId, this.berichte);
    } catch (e) { log.fehler('raid.tick: ' + e.message); }
  }

  async abfangTick() {
    const verband=this.state.kiMission?.verband;
    const vorhut=this.state.kiMission?.vorhut;
    if (this.lockArbeit || this.laeuft || this._abfangLaeuft || (!vorhut && !this.state.kiFluege?.length && !verband && !abfang.aktiv(this) && !this.state.bergung?.length)) return;
    this._abfangLaeuft = true;
    try {
      if (this.gestoppt || this.pausiert || !this.client.verbunden || !this._spieler()) return;
      if (vorhut && require('./ki-operation').termin(this,this.state.kiMission)<=this.client.jetzt()+2000)
        return await kiFight(this,text=>strategie.notiz(this,text),planetenKeyAusName,true);
      if (this.state.kiFluege?.length) await require('./ki-operation').tick(this);
      if (vorhut) return;
      if (this.state.bergung?.length && this.client.verbunden && this._spieler()) await taktik.bergung(this);
      if (verband) return await kiFight(this,text=>strategie.notiz(this,text),planetenKeyAusName,true);
      if (!abfang.aktiv(this)) return;
      const offen = abfang.beobachten(this).some(a => !a.erledigt);
      if (!offen && !this.state.kiMission?.abfangId) return;
      if (this.state.kiMission && !this.state.kiMission.abfangId &&
          !this.state.abfang.some(a => a.key === this.state.kiMission.key)) return;
      await kiFight(this, text => { strategie.notiz(this,text); log.aktion(text); }, planetenKeyAusName, true);
    } catch (e) { log.fehler('Abfangen: ' + e.message); }
    finally { this._abfangLaeuft = false; }
  }

  /* ---------- Ein Lauf ---------- */
  async einmal(grund) {
    if (this.lockArbeit || this.laeuft || this._abfangLaeuft) return { uebersprungen: true };
    this.laeuft = true;
    this._bauGestartet = new Set();
    const zeilen = [];
    const melde = z => { zeilen.push(z); strategie.notiz(this,z); };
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
      if (sp) await this.notfallTick();
      /* 3b) Bei Start/Neuverbindung auch mitten in der Nacht prüfen. */
      if (!this.pausiert && sp) await this._pruefeSaveflugGeplant(melde);
      const darf = art => strategie.darf(this,art);
      const auftrag=sp && projekt.vorbereiten(this);
      const lage=strategie.lage(this);
      if (lage) strategie.notiz(this,'Autopilot: '+lage.text);
      if (this.config.strategie?.profil && strategie.profil(this.config.strategie)!=='standard')
        strategie.notiz(this,'Aktives Profil: '+strategie.profil(this.config.strategie));
      let lieferungFaellig = false;
      if (sp && this.client.verbunden) {
        const abfangen = abfang.beobachten(this).some(a => !a.erledigt);
        const c = this.config.transport;
        // Offene Kampfmissionen behalten Vorrang. Neue Routineflüge lassen eine
        // fällige Lieferung zuerst zum Zug kommen. Bauaufträge vorher abarbeiten.
        lieferungFaellig = darf('transport') && !abfangen && !this.state.kiMission && c?.aktiv &&
          transport.faellig(this);
      }
      if (sp && regeln.gebremst(this)) strategie.notiz(this,'Verlustbremse: Tageslimit erreicht oder Bilanz fehlt.');
      if (sp && this.client.verbunden && !lieferungFaellig && darf('kampf') && !regeln.gebremst(this)) {
        if (['ki', 'spieler'].includes(this._kampfModus())) {
          await kiFight(this, melde, planetenKeyAusName);
        } else if (this._kampfModus() === 'npc') {
          if (this.config.angreifen) await this._pruefeAngriffsplan(melde);
          if (this.config.angreifen && this._kampfModus() === 'npc') await this._pruefeAngriffe(melde);
          if (this.config.spionage && this._kampfModus() === 'npc') await this._pruefeSpionage(melde);
        }
      }
      /* 4c) Auto-Kolonisation (nur wenn explizit aktiviert) */
      if (darf('kolonie') && !lieferungFaellig && this.config.kolonisation && sp && this.client.verbunden) await this._pruefeKolonisation(melde);
      /* 5) Forschung: Warteschlange (explizit) hat Vorrang, sonst Auto-Regel */
      const gestartet=auftrag && await projekt.tick(this,auftrag,melde);
      if (sp && darf('bau') && !(auftrag?.art==='tech' && !this.state.warteschlange.forschung.length)) {
        const wsF = (this.state.warteschlange || {}).forschung || [];
        const c = this.config.transport;
        const ziel = c?.aktiv && wirtschaft.bedarf(this)?.forsche ? c.ziel : null;
        if (!ziel || (await this._planetWechseln(ziel) && this._spieler()?.aktiverPlanet === ziel)) {
          if (wsF.length) await this._forschungQueue(this._spieler(), melde);
          else if (this.config.forschung) await this._forschungAuto(this._spieler(), melde);
        }
      }
      /* 5b) Minen-Optimierung bei Energie-Defizit */
      if (darf('bau') && this.config.minenOptimierung && sp) await this._optimiereMinen(melde);
      /* 6) Auto-Bau (nur wenn Schalter an) */
      if (darf('bau') && this.config.bauen && sp) await this._pruefeBau(melde);
      /* 6b) Warteschlangen: Gebäude + Schiffe (explizite Benutzer-Aufträge) */
      if (sp && darf('bau')) await this._pruefeWarteschlangen(melde);
      /* 6c) Auto-Verteidigung / Auto-Kraftwerke / Auto-Sonden / Auto-Verkauf */
      if (sp) {
        if (darf('bau') && this.config.autoVerteidigung) await this._pruefeAutoVerteidigung(melde);
        if (darf('bau') && this.config.autoKraftwerke) await this._pruefeAutoKraftwerke(melde);
        if (darf('flotte') && this.config.autoSonden) await this._pruefeAutoSonden(melde);
        if (darf('handel') && this.config.autoVerkauf) await this._pruefeAutoVerkauf(melde);
        if (darf('handel') && this.config.autoKauf) await this._pruefeAutoKauf(melde);
        const geliefert = darf('transport') && this.config.transport?.aktiv && !gestartet && await transport.tick(this, melde);
        if (this.config.transport?.aktiv && !geliefert) for (const e of this.transportStand || [])
          strategie.notiz(this,`Transport ${e.name}: ${darf('transport') ? e.text : 'Profil pausiert Lieferungen'}`);
        const verlegt=await einsatz.routine(this,melde,geliefert);
        if (!verlegt && this.config.strategie?.flotte) await wirtschaft.flotte(this,melde);
        if (darf('recycling') && !geliefert && !verlegt && this.config.autoRecyceln && this.client.verbunden) await recycling.tick(this, melde);
      }
      /* 7) State speichern + melden (max. 3 Zeilen) */
      this.state.letzterLauf = Date.now();
      this.store.saveBotState(this.state);
      if (zeilen.length && this.onReport) this.onReport(zeilen.slice(0, 3));
      return { ok: true, zeilen: zeilen.slice(0, 3) };
    } catch (e) {
      log.fehler('Lauf-Fehler: ' + e.message);
      this.ereignis?.('fehler','Bot-Lauf fehlgeschlagen. Bitte Live-Protokoll prüfen.');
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
  _aktiveRaids() {
    return raid.lade().filter(r=>r.konto===this.kontoId && r.status==='aktiv');
  }
  _freieFlottenplaetze(sp) {
    const nav = (sp.forschung && sp.forschung.navigationstechnik) || 0;
    return Math.max(0, nav - this._eigeneFlotten().filter(f=>strategie.belegtPlatz(this,f)).length);
  }
  _sondenplatz(sp) {
    return this._eigeneFlotten().filter(f=>['spionage','spionage-rueckflug'].includes(f.zweck)).length <
      (sp.forschung?.navigationstechnik || 0);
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
  _ztpStatus(jetzt = new Date()) {
    const zt = this._ztp();
    if (!zt) return { aktiv: false };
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
  _saveAktiv() {
    return this.client.verbunden && !this.gestoppt && !this.pausiert && this.config.savefluege;
  }

  async notfallTick() {
    if (this._notfallLaeuft || !this._saveAktiv() || !this._spieler()) return;
    this._notfallLaeuft = true;
    const melde = text => { strategie.notiz(this,text); log.aktion(text); };
    try {
      await this._pruefeBedrohungen(melde);
      if (this._saveAktiv()) await this._pruefeRueckfluege(melde);
    } catch (e) { log.fehler('Notfallflug: ' + e.message); }
    finally { this._notfallLaeuft = false; }
  }

  async _pruefeBedrohungen(melde) {
    const jetzt = this.client.jetzt();
    const bedroht = notfall.bedrohungen(this.client, jetzt);
    const vorlauf = this.config.saveVorlaufSekunden * 1000 + notfall.PUFFER;
    const faellig = Object.entries(bedroht).map(([pk, liste]) => [pk, liste.find(f => f.zweck === 'angriff')])
      .filter(([, f]) => f && f.ankunft - jetzt <= vorlauf).sort((a, b) => a[1].ankunft - b[1].ankunft);
    for (const [pk, v] of this._saveVersuche) if (v.impact <= jetzt) this._saveVersuche.delete(pk);
    for (const [planetKey, angriff] of faellig) {
      if (!this._saveAktiv()) return;
      if (this.state.savefluege.some(s => s.notfall && s.planetKey === planetKey && !s.zurueck)) continue;
      const versuch = this._saveVersuche.get(planetKey);
      if (versuch && versuch.retry > jetzt) continue;
      const sp = this._spieler();
      const planet = sp.planeten[planetKey];
      const impactAt = angriff.ankunft;
      if (honig.halten(this,planetKey,angriff.id)) continue;
      if (this.state.stationiert?.[planetKey] === impactAt) continue;
      const fehler = (text, pause = 1000) => {
        this._saveVersuche.set(planetKey, { impact: impactAt, retry: this.client.jetzt() + pause, text });
        if (versuch?.text !== text) melde('⚠️ Notfall-Saveflug ' + planet.name + ': ' + text);
      };
      const daten = this.api.schiffDaten();
      let schiffe = Object.fromEntries(Object.entries(planet.schiffe || {}).filter(([k, n]) => n > 0 && daten[k]?.geschwindigkeit));
      if (!Object.keys(schiffe).length) { fehler('Keine flugfähigen Schiffe vor Ort'); continue; }
      if (this.config.strategie?.schutz==='simulation') {
        let halten = false;
        try { halten = taktik.halten(this,planetKey,bedroht[planetKey].filter(f=>f.zweck==='angriff')); }
        catch { /* fehlende Kampfdaten → retten */ }
        if (halten) {
          strategie.notiz(this,`${planet.name}: Verteidigung hält in 100 Simulationen ohne Verlust.`);
          continue;
        }
      }
      if (this._freieFlottenplaetze(sp) < 1) { fehler('Kein freier Flottenplatz'); continue; }
      const rueckAbTs = notfall.rueckrufZeit(jetzt, impactAt, bedroht[planetKey], this.config);
      let route = notfall.route(this, planetKey, schiffe, rueckAbTs - jetzt, bedroht);
      if (!route && this.config.plus?.wertschutz && !this.config.strategie?.station) {
        const teil=notfall.wertschutz(this,planetKey,schiffe,rueckAbTs-jetzt,bedroht);
        if (teil) { route=teil.route; schiffe=teil.schiffe; melde('Teilschutz: '+planet.name+' · nicht alle Schiffe können mitfliegen.'); }
      }
      if (!route && (!this.config.strategie?.station || this.config.strategie.schutz==='save')) { fehler('Keine ausreichend lange Route mit vorhandenem Tritium'); continue; }
      if (!await this._planetWechseln(planetKey)) { fehler('Planetwechsel fehlgeschlagen', 5000); continue; }
      const startedAt = this.client.jetzt();
      if (!this._saveAktiv() || this._spieler()?.aktiverPlanet !== planetKey ||
          !notfall.bedrohungen(this.client, startedAt)[planetKey]?.some(f => f.zweck === 'angriff' && f.ankunft === impactAt)) continue;
      const vorher = this._eigeneFlotten().map(f => f.id);
      if ((!route || this.config.strategie?.schutz==='station') &&
          await taktik.stationieren(this,planetKey,schiffe,notfall.bedrohungen(this.client,startedAt))) {
        (this.state.stationiert ||= {})[planetKey] = impactAt;
        this.store.saveBotState(this.state);
        melde(`🛟 ${planet.name}: Flotte am Ausweichplaneten stationiert.`);
        continue;
      }
      if (!route) { fehler('Keine sichere Route'); continue; }
      if (!this._saveAktiv() || this._spieler()?.aktiverPlanet!==planetKey || this.client.jetzt()>=impactAt) continue;
      const spielerId = this.client.ich.spielerId;
      const { zielSys, zielPos, prozent, zielKey } = route;
      const r = await this.client.befehl('saveflug', { schiffe, zielSys, zielPos, prozent, startPlanet: planetKey });
      if (!r?.ok) { fehler(r?.grund || 'Keine Bestätigung', 10000); continue; }
      this._saveVersuche.delete(planetKey);
      this.state.savefluege.push({
        notfall: true, spielerId, planetKey, zielKey, schiffe, prozent, startedAt, impactAt, rueckAbTs,
        bestaetigt: this.client.jetzt(), vorher, flugzeit: r.flugzeit || route.flugzeit,
        flotteId: r.flotteId || null, zurueck: false
      });
      this.store.saveBotState(this.state);
      melde(`🛟 ${planet.name}: Notfall-Saveflug gestartet · Rückruf geplant ${new Date(rueckAbTs).toLocaleTimeString('de-DE')}`);
    }
  }

  /* Ein Sammelbefehl je Nacht. Das Spiel erledigt beide Flugabschnitte. */
  async _pruefeSaveflugGeplant(melde, jetzt = new Date()) {
    if (this.client.sammelBis>Date.now()) return;
    if (!this.config.savefluege || !this.client.verbunden) return;
    const ztp = this._ztpStatus(jetzt);
    if (!ztp.saveflug) return;
    const sp = this._spieler();
    if (!sp) return;
    // Lokaler Kalendertag statt +24h: auch bei Zeitumstellung richtig.
    const ende = new Date(jetzt);
    if (ztp.minuten >= ztp.sEnde) ende.setDate(ende.getDate() + 1);
    ende.setHours(Math.floor(ztp.sEnde / 60), ztp.sEnde % 60, 0, 0);
    const bis = ende.getTime();
    const alt = this.state.nachtflug;
    if (alt && alt.bis === bis && !alt.retry) return;
    const merken = (text, retry = 0) => {
      this.state.nachtflug = { bis, text, retry };
      this.store.saveBotState(this.state);
      if (text !== alt?.text) melde(text);
    };
    if (this._eigeneFlotten().some(f => f.sammel ||
        (f.zweck === 'saveflug-rueckflug' && f.startPlanetKey === f.zielPlanetKey && f.ankunft - f.abflug >= 1800000))) {
      merken('🌙 Sammel-Saveflug bereits unterwegs – kein weiterer Nachtstart.');
      return;
    }
    if (alt && alt.bis === bis && jetzt.getTime() < alt.retry) return;
    const restMinuten = Math.ceil((bis - jetzt.getTime()) / 60000);
    const minuten = Math.floor(restMinuten / 10) * 10;
    if (minuten < 60) {
      merken('🌙 Kein Sammel-Saveflug: weniger als 60 Minuten bis zum Ende der Nachtruhe.');
      return;
    }
    // Vor dem ersten await sperren: gleichzeitiger Timer, Neustart oder Antwortverlust.
    const retry = jetzt.getTime() + 10 * 60000;
    this.state.nachtflug = { bis, retry, text: 'Sammel-Saveflug angefragt' };
    this.store.saveBotState(this.state);
    this.client.nachtAnfrage=Date.now()+30000;
    const r = await this.client.befehl('sammelsaveflug', { minuten });
    if (!r?.ok) {
      merken('⚠️ Sammel-Saveflug fehlgeschlagen: ' + (r?.grund || 'keine Bestätigung'), retry);
      return;
    }
    const fehlt = (r.uebersprungen || []).map(k => sp.planeten[k]?.name || k);
    const zeit = new Date(jetzt.getTime() + minuten * 60000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    merken(`🌙 Sammel-Saveflug: ${r.schiffe} Schiffe von ${r.planeten} Planeten, ${minuten} min, zurück ca. ${zeit} Uhr, ${r.tritiumGesamt} Tritium.` +
      (fehlt.length ? ' ⚠️ Zu wenig Tritium: ' + fehlt.join(', ') : ''));
  }

  /* Nie Schiffe vom Zielplaneten abziehen. Nur den bestätigten eigenen Hinflug umkehren. */
  async _pruefeRueckfluege(melde) {
    if (!this._saveAktiv()) return;
    const jetzt = this.client.jetzt();
    const bedroht = notfall.bedrohungen(this.client, jetzt);
    let speichern = false;
    for (const s of this.state.savefluege) {
      if (!s.notfall || s.zurueck || !this._saveAktiv()) continue;
      const treffer = this._eigeneFlotten().filter(f => notfall.passt(s, f));
      if (treffer.length !== 1 || treffer[0].ankunft <= jetzt) {
        if (treffer.length > 1 || jetzt > s.bestaetigt + 30000) {
          s.zurueck = true;
          speichern = true;
          melde(`⚠️ ${s.planetKey}: Kein eindeutiger Notfall-Hinflug mehr – kein Rückruf.`);
        }
        continue;
      }
      const f = treffer[0];
      if (!s.flotteId) { s.flotteId = f.id; speichern = true; }
      const zeit = notfall.rueckrufZeit(f.abflug, s.impactAt, bedroht[s.planetKey] || [], this.config);
      if (zeit > s.rueckAbTs) {
        s.rueckAbTs = zeit;
        speichern = true;
        melde(`🛟 ${s.planetKey}: Rückruf verschoben auf ${new Date(zeit).toLocaleTimeString('de-DE')}`);
      }
      if (jetzt < s.rueckAbTs || jetzt < (s.retry || 0)) continue;
      s.retry = jetzt + 15000;
      const r = await this.client.notfallRueckruf(s);
      speichern = true;
      if (r?.ok) {
        s.zurueck = true;
        melde(`🏠 Notfallflug zu ${s.planetKey} zurückgerufen · Ankunft ca. ${new Date(2 * jetzt - f.abflug).toLocaleTimeString('de-DE')}`);
      } else if (!s.fehler) {
        s.fehler = true;
        melde(`⚠️ Rückruf ${s.planetKey}: ${r?.grund || 'Keine Bestätigung'}`);
      }
    }
    if (speichern) {
      this.state.savefluege = this.state.savefluege.filter(s => s.notfall && !s.zurueck);
      this.store.saveBotState(this.state);
    }
  }

  /* ---------- NPC-Angriffe (genau 10 MFS, Position 4, nur NPC) ---------- */
  _kampfModus() {
    const punkte = this._spieler()?.punkte?.gesamt;
    const modus = this.config.autoFightModus;
    if (modus === 'ki' || modus === 'spieler') return modus;
    if (!Number.isFinite(punkte)) return null;
    if (modus === 'auto' && punkte >= Math.min(35000, this.config.kiAbPunkte)) return 'ki';
    return ['auto', 'npc'].includes(modus) && punkte < 35000 && punkte <= this.config.maxPunkte ? 'npc' : null;
  }

  async _pruefeAngriffe(melde) {
    const z = this.client.zustand;
    const sp = this._spieler();
    if (!z || !z.universum) return;
    const meinePunkte = sp.punkte ? (sp.punkte.gesamt || 0) : 0;
    if (meinePunkte > (this.config.maxPunkte || 35000)) return;
    if (this._freieFlottenplaetze(sp) <= strategie.reserve(this,'Kampf')) return;
    const angriffsPlanetKey = planetenKeyAusName(this.config.angriffsPlanet, sp);
    /* Der Angriffsplaner hat diesen Planeten autorisiert → Plan übernimmt (kein Doppelfeuer) */
    if (angriffsplan.liste(this.kontoId).length) return;
    const planet = sp.planeten[angriffsPlanetKey];
    if (!planet) return;
    const schiffe = { ...this.config.angriffsSchiffe };
    for (const k in schiffe) if (((planet.schiffe || {})[k] || 0) < schiffe[k]) return;
    /* Zeitplaner: nur Angriffsfenster; Hin- UND Rückflug müssen vor Fenster-Ende landen */
    const ztp = this._ztpStatus();
    if (ztp.aktiv && !ztp.angriff) return;
    let maxS = this.config.maxFlugzeitSekunden || 9000;
    if (ztp.aktiv && ztp.minBisEnde != null) {
      maxS = Math.min(maxS, Math.max(0, Math.floor((ztp.minBisEnde * 60) / 2) - 60));
      if (maxS <= 0) return;   // kein Zeitfenster mehr für Roundtrip
    }
    /* Kandidaten: alle NPC-Planeten auf Position 4 */
    const score = chronik.rangfolge(this), filter=regeln.filter(this);
    const exclusions = new Set(this.state.exclusions);
    const unterwegs = new Set(this._eigeneFlotten().filter(f => f.zweck === 'angriff').map(f => f.zielPlanetKey));
    let bestes = null;
    for (const sysKey in z.universum.systeme) {
      const eintrag = z.universum.systeme[sysKey].planeten['4'];
      if (!eintrag || eintrag.besitzer !== 'npc') continue;
      const key = sysKey + ':4';
      if (!filter(key,'npc',angriffsPlanetKey)) continue;
      const wert = score(key,'npc');
      if (wert===-Infinity || (exclusions.has(key) && !(wert>0)) || unterwegs.has(key)) continue;
      const dist = this.api.dist(angriffsPlanetKey, sysKey, 4);
      if (dist === null || dist <= 0) continue;
      const fz = this.api.flugzeit(schiffe, dist, 100, true);
      if (fz.flugzeit > maxS) continue;
      if (!bestes || wert>bestes.wert || (wert===bestes.wert && fz.flugzeit < bestes.fz.flugzeit)) bestes = { sysKey, dist, fz, wert };
    }
    if (!bestes) return;
    if (!await this._planetWechseln(angriffsPlanetKey)) { melde('⚠️ Angriff: Planetwechsel fehlgeschlagen'); return; }
    if (this._kampfModus() !== 'npc' || !this.config.angreifen || this._freieFlottenplaetze(this._spieler()) <= strategie.reserve(this,'Kampf') ||
        this.client.zustand.universum.systeme[bestes.sysKey]?.planeten?.[4]?.besitzer !== 'npc') return;
    if (!regeln.filter(this)(bestes.sysKey+':4','npc',angriffsPlanetKey) || regeln.gebremst(this)) return;
    bestes.fz=regeln.tempo(this,schiffe,bestes.dist,bestes.fz,maxS);
    const r = await this.client.befehl('angriff', { schiffe, zielSys: bestes.sysKey, zielPos: 4,...(bestes.fz.prozent?{geschwindigkeit:bestes.fz.prozent}:{}) });
    if (r && r.ok === true) {
      taktik.vormerken(this,angriffsPlanetKey,bestes.sysKey+':4',this.client.jetzt(),r.flugzeit || bestes.fz.flugzeit,schiffe);
      this.state.exclusions.push(bestes.sysKey + ':4');
      if (this.state.exclusions.length > 400) this.state.exclusions = this.state.exclusions.slice(-400);
      this.store.saveBotState(this.state);
      melde('⚔️ Angriff: ' + schiffe.grosser_frachter + ' MFS → ' + bestes.sysKey + ':4 (Ankunft in ' + Math.round(bestes.fz.flugzeit / 60) + ' min)');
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
    if (this._freieFlottenplaetze(sp) <= strategie.reserve(this,'Kampf')) return;
    let maxS = this.config.maxFlugzeitSekunden || 9000;
    if (ztp.aktiv && ztp.minBisEnde != null) {
      maxS = Math.min(maxS, Math.max(0, Math.floor((ztp.minBisEnde * 60) / 2) - 60));
      if (maxS <= 0) return;                                     // Fenster schließt gleich
    }
    const reif = angriffsplan.reifeEintraege(this.kontoId);
    const score = chronik.rangfolge(this), filter=regeln.filter(this);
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
        if (!filter(key,'npc',e.planetKey)) continue;
        const wert = score(key,'npc');
        if (wert===-Infinity || (exclusions.has(key) && !(wert>0)) || unterwegs.has(key)) continue;
        const dist = this.api.dist(e.planetKey, sysKey, 4);
        if (dist === null || dist <= 0 || dist > e.umkreis) continue;
        const fz = this.api.flugzeit(schiffe, dist, 100, true);
        if (fz.flugzeit > maxS) continue;                        // zu weit für dieses Fenster
        if (!bestes || wert>bestes.wert || (wert===bestes.wert && fz.flugzeit < bestes.fz.flugzeit)) bestes = { sysKey, dist, fz, wert };
      }
      if (!bestes) continue;                                     // kein Ziel im Umkreis — nächster Planet
      if (!await this._planetWechseln(e.planetKey)) { melde('⚠️ Angriffsplaner: Planetwechsel zu ' + (planet.name || e.planetKey) + ' fehlgeschlagen'); return; }
      if (this._kampfModus() !== 'npc' || !this.config.angreifen || this._freieFlottenplaetze(this._spieler()) <= strategie.reserve(this,'Kampf') ||
          this.client.zustand.universum.systeme[bestes.sysKey]?.planeten?.[4]?.besitzer !== 'npc') return;
      if (!regeln.filter(this)(bestes.sysKey+':4','npc',e.planetKey) || regeln.gebremst(this)) return;
      bestes.fz=regeln.tempo(this,schiffe,bestes.dist,bestes.fz,maxS);
      const r = await this.client.befehl('angriff', { schiffe, zielSys: bestes.sysKey, zielPos: 4,...(bestes.fz.prozent?{geschwindigkeit:bestes.fz.prozent}:{}) });
      if (r && r.ok === true) {
        taktik.vormerken(this,e.planetKey,bestes.sysKey+':4',this.client.jetzt(),r.flugzeit || bestes.fz.flugzeit,schiffe);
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
    const katalog = this.api.forschungDaten();
    let bester = null;
    for (const key of this.config.forschungsReihenfolge) {
      const lvl = (sp.forschung && sp.forschung[key]) || 0;
      if (!Object.hasOwn(katalog, key) || lvl >= (katalog[key].maxLevel || Infinity) ||
          lvl >= (this.config.forschungsZiele[key] ?? Infinity)) continue;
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
      const auftrag=queue[0];
      const {key,grund}=wirtschaft.energiePlan(this,pk,auftrag);
      if (grund) strategie.notiz(this,`${planet.name}: ${grund}`);
      if (!key) continue;
      if (!bezahlbar(planet, key, this.api)) {
        this._meldBlocker('ws-bau-' + pk + '-' + key,
          'Gebäude-Warteschlange: ' + key + ' auf ' + (planet.name || pk) + ' unbezahlbar — warte auf Ressourcen', melde);
        continue;
      }
      if (!await this._planetWechseln(pk)) continue;
      if (this.state.warteschlange.gebaeude[pk]?.[0]!==auftrag ||
          wirtschaft.energiePlan(this,pk,auftrag).key!==key || !this._bauFrei(pk,key)) continue;
      const r = await this.client.befehl('bauen', { key });
      if (r && r.ok === true) {
        this._bauGestartet?.add(pk);
        if (key===auftrag && queue[0]===auftrag) queue.shift();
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
        this._werftWartenBis = this.client.jetzt() + 10000;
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
    if (!this._sondenplatz(sp)) return;
    const sonden = Math.max(1, Number(this.config.sondenProZiel) || 3);
    const exclusions = new Set(this.state.exclusions);
    const unterwegs = new Set(this._eigeneFlotten().filter(f => f.zweck === 'spionage').map(f => f.zielPlanetKey));
    const filter=regeln.filter(this);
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
      if (!p || p.besitzer !== 'npc' || !filter(zielKey,'npc',startKey)) continue;
      if (exclusions.has(zielKey) || unterwegs.has(zielKey)) continue;
      if (this.state.gespaht[zielKey] && jetzt - this.state.gespaht[zielKey] < 24 * 3600 * 1000) continue;
      /* Flugzeit-Check */
      const dist = this.api.dist(startKey, sysKey, 4);
      if (dist == null) continue;
      const fz = this.api.flugzeit({ spionagesonde: sonden }, dist, 100, false);
      if (fz.flugzeit > (this.config.maxFlugzeitSekunden || 9000)) continue;
      if (!await this._planetWechseln(startKey)) continue;
      if (this._kampfModus() !== 'npc' || !this.config.spionage || !this._sondenplatz(this._spieler()) ||
          this.client.zustand.universum.systeme[sysKey]?.planeten?.[4]?.besitzer !== 'npc') return;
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
    if (this._freieFlottenplaetze(sp) <= strategie.reserve(this,'Kolonie')) return;
    /* Kolonieschiff finden */
    let startKey = null;
    for (const pk of this._planetenKeys(sp)) {
      if (((sp.planeten[pk].schiffe || {}).kolonieschiff || 0) >= 1) { startKey = pk; break; }
    }
    if (!startKey) return;
    /* Nur vom Spiel unterstützte Positionen außerhalb der NPC-Bahn. */
    const frei = [];
    for (const sysKey in z.universum.systeme) {
      const posObj = z.universum.systeme[sysKey].planeten || {};
      for (let pos = 1; pos <= 12; pos++) {
        if (pos!==4 && !posObj[pos]) frei.push({ sysKey, pos });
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
      const leistung=sp.planeten[pk].minenLeistung || {};
      if (res.minen.some(k=>(leistung[k] ?? 100)!==(aktuell ?? 100))) continue;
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
  _bauFrei(pk,key) {
    const sp=this._spieler(), p=sp?.planeten[pk];
    return p && sp.aktiverPlanet===pk && !p.bauauftrag && !this._bauGestartet?.has(pk) &&
      wirtschaft.energiePlan(this,pk,key).key===key && bezahlbar(p,key,this.api);
  }
  async _pruefeAutoKraftwerke(melde) {
    const sp = this._spieler();
    if (!sp) return;
    let worst = null, worstFaktor = 1;
    for (const pk of this._planetenKeys(sp)) {
      const p = sp.planeten[pk];
      if (p.bauauftrag) continue;                       // Bauplatz belegt — abwarten
      let e = null;
      if (this._bauGestartet?.has(pk) || !bezahlbar(p,'kraftwerk',this.api)) continue;
      try { e = this.api.energieNachBau(pk); } catch (err) { continue; }
      if (e && e.faktor != null && e.faktor < 1 && e.faktor < worstFaktor) { worst = pk; worstFaktor = e.faktor; }
    }
    if (!worst) return;
    const p = sp.planeten[worst];
    if (!bezahlbar(p, 'kraftwerk', this.api)) {
      this._meldBlocker('autokw-' + worst, 'Auto-Kraftwerk: ' + (p.name || worst) + ' kann kein Kraftwerk bezahlen — warte', melde);
      return;
    }
    if (!await this._planetWechseln(worst)) return;
    if (!this.config.autoKraftwerke || !this._bauFrei(worst,'kraftwerk') ||
        !(this.api.energieNachBau(worst)?.faktor<1)) return;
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
    const aktiv = () => this.config.autoSonden && !this.gestoppt && !this.pausiert &&
      this.client.verbunden && this._spieler() && !this._notfallLaeuft;
    if (!aktiv() || this.client.jetzt() < (this._werftWartenBis || 0)) return;
    const eintraege = angriffsplan.liste(this.kontoId);
    const bevorzugt = eintraege.filter(e => e.aktiv).map(e => e.planetKey);
    if (!eintraege.length) bevorzugt.push(planetenKeyAusName(this.config.angriffsPlanet, this._spieler()));
    const vorher = this.sondenStatus = sonden.plan(this, bevorzugt);
    if (!vorher.pk || !await this._planetWechseln(vorher.pk) || !aktiv() || this._spieler().aktiverPlanet !== vorher.pk) return;
    const aktuell = this.sondenStatus = sonden.plan(this, bevorzugt);
    if (aktuell.pk !== vorher.pk) return;
    const menge = Math.min(vorher.menge, aktuell.menge);
    this._werftWartenBis = this.client.jetzt() + 60000;
    const r = await this.client.befehl('schiffeBauen', { key: sonden.TYP, menge });
    aktuell.text = r?.ok ? `${aktuell.name}: Bau gestartet · ${menge}× Spionagesonde` :
      `${aktuell.name}: ${r?.grund || 'Bau nicht bestätigt'}`;
    if (!r?.ok) this._werftWartenBis = this.client.jetzt() + 300000;
    log.aktion('Auto-Sonden: ' + aktuell.text);
    melde('🛰 ' + aktuell.text);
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

  /* ---------- Bau (max. 1 Bezahlbares pro Kolonie pro Lauf; Alpha nur Werft/PA) ---------- */
  async _pruefeBau(melde) {
    const sp = this._spieler();
    const alphaKey = planetenKeyAusName(this.config.angriffsPlanet, sp);
    for (const key of this._planetenKeys(sp)) {
      const planet = sp.planeten[key];
      if (planet.bauauftrag) continue;                       // niemals in laufende Aufträge eingreifen
      let baufehl = null;
      if (this.state.warteschlange.gebaeude[key]?.length) continue;
      const wahl = wirtschaft.ausbau(this,key);
      if (this.state.projekt?.aktiv && this.projektBedarf?.ziel===key && !this.config.bauPlan?.[key]) continue;
      if (wahl.grund) strategie.notiz(this,`${planet.name}: ${wahl.grund}`);
      if (wahl.geplant) {
        baufehl = wahl.key;
        if (Number.isFinite(wahl.stunden)) strategie.notiz(this,`${planet.name}: ${baufehl} · Amortisation ca. ${Math.ceil(wahl.stunden)} h`);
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
        /* Kein expliziter Bau-Plan für diese Kolonie → nichts bauen.
           Der Bot baut NUR, was per Checkbox ausgewählt wurde (Bau & Forschung →
           Gebäude → „Auto-Bau-Plan speichern"). Die frühere automatische
           Minen-Auffüllung („niedrigste Mine") wurde entfernt — sie baute
           ungefragte Gebäude auf Planeten ohne Plan (z. B. Gamma). */
        continue;
      }
      if (!baufehl) continue;
      if (!await this._planetWechseln(key)) continue;
      if (!this.config.bauen || this.state.warteschlange.gebaeude[key]?.length || !this._bauFrei(key,baufehl) ||
          (wahl.geplant && wirtschaft.ausbau(this,key).key!==baufehl)) continue;
      const r = await this.client.befehl('bauen', { key: baufehl });
      if (r && r.ok === true) {
        this._bauGestartet?.add(key);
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
}

/* ---------- kleine Helfer ---------- */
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

module.exports = { Bot };
