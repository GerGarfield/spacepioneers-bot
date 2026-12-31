/* game-client.js — Anmeldung + WebSocket zum SpacePioneers-Server.
   Hard-Regel: ES KÖNEN NUR die Befehle der ALLOWLIST gesendet werden.
   Passwörter werden nie gespeichert oder geloggt. */
const https = require('https');
const WebSocket = require('ws');
const log = require('./logger');
const notfall = require('./notfall');
const RUECKRUF = Symbol('Notfall-Rückruf');

const BASE = 'spacepioneers.net';

/* Harte Befehls-Whitelist — nichts anderes verlässt diesen Client. */
const ALLOWLIST = new Set(['planetWechseln', 'angriff', 'transport', 'saveflug', 'recyclen', 'bauen', 'forschen', 'spionage', 'kolonisieren', 'verteidigungBauen', 'schiffeBauen', 'minenLeistung', 'sammelsaveflug', 'anPostenVerkaufen', 'vomPostenKaufen']);

/* POST /api/anmelden {name, passwort} → Session-Cookie */
function anmelden(name, passwort) {
  return new Promise((erfuellt, abgelehnt) => {
    const body = JSON.stringify({ name, passwort });
    const req = https.request({
      hostname: BASE, path: '/api/anmelden', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, res => {
      let data = '';
      res.on('data', d => { data += d; });
      res.on('end', () => {
        const cookies = res.headers['set-cookie'] || [];
        const session = cookies.map(c => c.split(';')[0]).join('; ');
        let json = {};
        try { json = JSON.parse(data); } catch (e) { /* leer */ }
        if (res.statusCode === 200 && session) erfuellt({ cookie: session, ok: true });
        else abgelehnt(new Error((json.fehler || json.grund || 'Anmeldung fehlgeschlagen (HTTP ' + res.statusCode + ')')));
      });
    });
    req.on('error', abgelehnt);
    req.setTimeout(15000, () => { req.destroy(); abgelehnt(new Error('Zeitüberschreitung bei der Anmeldung')); });
    req.end(body);
  });
}

/* GET /api/ich mit Cookie → {angemeldet, name, spielerId, admin} */
function werBinIch(cookie) {
  return new Promise((erfuellt, abgelehnt) => {
    const req = https.get({ hostname: BASE, path: '/api/ich', headers: { Cookie: cookie } }, res => {
      let data = '';
      res.on('data', d => { data += d; });
      res.on('end', () => {
        try { erfuellt(JSON.parse(data)); } catch (e) { abgelehnt(new Error('/api/ich ungültige Antwort')); }
      });
    });
    req.on('error', abgelehnt);
    req.setTimeout(10000, () => { req.destroy(); abgelehnt(new Error('Zeitüberschreitung bei /api/ich')); });
  });
}

class GameClient {
  constructor() {
    this.ws = null;
    this.cookie = null;
    this.ich = null;            // { spielerId, name, admin }
    this.verbunden = false;
    this.wiederversuche = 0;
    this.zeitversatz = 0;       // Serverzeit - lokale Zeit
    this.version = null;        // Spielversion (aus 'voll')
    this.zustand = null;        // letzter {voll|takt}-Snapshot (roh)
    this.spielerNamen = {};     // spielerId → spielerName (aus 'voll'-Nachrichten gecacht)
    this._offen = new Map();    // befehl-id → {erfuellt, abgelehnt, gesendet}
    this._naechsteId = 1;
    this._timer = null;
    this._gestoppt = false;
    this.onZustand = null;      // (zustand, typ) => {}
    this.onSitzungUngueltig = null;
    this.onVerbindung = null;
  }

  async verbinde(cookie) {
    const versuch=this._anmeldung=Symbol();
    const ich = await werBinIch(cookie);
    if (this._anmeldung!==versuch) throw new Error('Anmeldung abgebrochen');
    if (!ich?.spielerId || ich.angemeldet === false) throw new Error('Sitzung ist nicht gültig');
    this.stoppe();
    this._gestoppt=false;
    this.cookie = cookie;
    this.ich = ich;
    this.wiederversuche=0;
    this._offenWs();
  }

  _spielSocket() {
    return new WebSocket('wss://' + BASE + '/spiel?client=2', {
      handshakeTimeout:15000,
      headers: { Cookie: this.cookie, Origin: 'https://' + BASE }
    });
  }

  // Einmalig das initiale Vollbild lesen, ohne die laufende Spielverbindung
  // oder deren offene Befehle und Zustandsdaten anzufassen.
  async tfAbrufen() {
    const id=this.ich?.spielerId;
    if (!id || !this.cookie || this._gestoppt) return null;
    const ws=this._spielSocket();
    return new Promise(resolve=>{
      let fertig=false;
      const ende=daten=>{
        if (fertig) return;
        fertig=true;
        clearTimeout(timer);
        resolve(daten);
        if (ws.readyState===WebSocket.OPEN) ws.close();
        else if (ws.readyState===WebSocket.CONNECTING) ws.terminate();
      };
      const timer=setTimeout(()=>ende(null),10000);
      ws.on('error',()=>ende(null));
      ws.once('close',()=>ende(null));
      ws.on('message',raw=>{
        let m;
        try { m=JSON.parse(raw); } catch { return; }
        if (m.typ!=='voll') return;
        const felder=m.universum?.truemmerfelder;
        if (this._gestoppt || this.ich?.spielerId!==id || !m.spieler?.[id]?.planeten ||
            !felder || typeof felder!=='object' || !Object.keys(felder).length) return ende(null);
        ende({felder,stand:Date.now(),planeten:Object.keys(m.spieler[id].planeten)});
      });
    });
  }

  _offenWs() {
    if (this._gestoppt || this.ws) return;
    clearTimeout(this._timer);
    this._timer=null;
    const ws = this._spielSocket();
    this.ws = ws;
    const aktuell=()=>this.ws===ws && !this._gestoppt;
    // Ein offener Socket ohne Spieldaten darf keine alte Momentaufnahme weiterliefern.
    const frist=()=>{
      clearTimeout(this._datenTimer);
      this._datenTimer=setTimeout(()=>{
        if (!aktuell()) return;
        log.warn('WS: 45 s ohne aktuellen Spielstand – Verbindung wird erneuert.');
        this.verbunden=false;
        ws.terminate();
      },45000);
    };
    ws.on('open',()=>{if (aktuell()) frist();});
    ws.on('message', raw => {
      if (!aktuell()) return;
      let m;
      try { m = JSON.parse(raw); } catch (e) { return; }
      if (m.typ === 'voll' || m.typ === 'takt') {
        /* takt enthält NUR den eigenen Spieler als Objekt (kein ID-Map) —
           normalisieren, damit zustand.spieler[id] immer funktioniert */
        if (m.typ === 'takt' && m.spieler && !Array.isArray(m.spieler) && !m.spieler[this.ich ? this.ich.spielerId : '']) {
          if (m.spieler.spielerName || m.spieler.planeten) m.spieler = { [this.ich.spielerId]: m.spieler };
        }
        if (!m.spieler?.[this.ich?.spielerId]?.planeten) return;
        if (!this.verbunden && m.typ!=='voll') return;
        frist();
        if (typeof m.version === 'string') this.version = m.version;
        /* Spielernamen dauerhaft cachen — 'voll' enthält alle Spieler,
           'takt' nur den eigenen; der Scanner braucht die Namen aller IDs */
        if (m.spieler && !Array.isArray(m.spieler) && typeof m.spieler === 'object') {
          if (m.typ==='voll') this.spielerMeta={};
          for (const sid in m.spieler) {
            const p = m.spieler[sid];
            if (p && p.spielerName) this.spielerNamen[sid] = p.spielerName;
            if (p && m.typ==='voll') {
              const allianz=p.allianzId ?? p.allianz;
              this.spielerMeta[sid]={stand:Date.now(),name:p.spielerName,
                aktivBestaetigt:p.inaktiv===false || p.istInaktiv===false,
                bekannt:allianz!==undefined,allianz:typeof allianz==='object'?allianz?.tag || allianz?.id:allianz,
                inaktiv:p.inaktiv===true || p.istInaktiv===true || Number(p.inaktivSeit)>0,
                urlaub:!!(p.urlaub || p.urlaubsmodus || p.urlaubAktiv)};
            }
          }
        }
        if (m.universum?.truemmerfelder) this.tfStand = Date.now();
        /* 'takt' enthält kein Universum/KI → vom letzten 'voll' übernehmen,
           damit z. B. der Universum-Scanner immer Daten hat */
        if (m.typ === 'takt' && this.zustand) {
          if (m.universum === undefined) m.universum = this.zustand.universum;
          if (m.ki === undefined) m.ki = this.zustand.ki;
        }
        this.zustand = m;
        if (typeof m.zeit === 'number') this.zeitversatz = m.zeit - Date.now();
        const neu=!this.verbunden;
        this.verbunden=true;
        this.wiederversuche=0;
        if (this.onZustand) this.onZustand(m, m.typ);
        if (neu && aktuell()) {
          log.info('WS verbunden als ' + this.ich.name);
          if (this.onVerbindung) this.onVerbindung(true);
        }
      } else if (m.typ === 'antwort') {
        const offen = this._offen.get(m.id);
        if (offen) {
          this.laufzeiten=[...(this.laufzeiten || []).slice(-29),Math.max(0,Date.now()-offen.gesendet)];
          this._offen.delete(m.id);
          clearTimeout(offen.timer);
          offen.erfuellt(m.ergebnis || { ok: false });
        }
      }
    });
    ws.on('close', code => {
      if (!aktuell()) return;
      this._getrennt();
      if (this.onVerbindung) this.onVerbindung(false);
      if (code === 4001) {
        log.warn('Server: Sitzung ungültig (4001).');
        if (this.onSitzungUngueltig) this.onSitzungUngueltig();
        return;
      }
      /* Neu verbinden mit Backoff (max. 30 s) */
      const warte = Math.min(30000, 1000 * Math.pow(2, this.wiederversuche++));
      log.info('WS getrennt ('+code+') – neuer Versuch in ' + Math.round(warte / 1000) + ' s');
      this._timer = setTimeout(() => this._offenWs(), warte);
    });
    ws.on('error', () => { /* close folgt automatisch */ });
  }

  /* Serverzeit (ms) */
  jetzt() { return Date.now() + this.zeitversatz; }

  // Kein allgemeiner Abbruch über /api/flotte. Prüfung unmittelbar vor Versand.
  notfallRueckruf(s) {
    const f = this.zustand?.flotten?.find(f => f.id === s.flotteId);
    if (!f || s.spielerId !== this.ich?.spielerId || !notfall.passt(s, f) || f.ankunft <= this.jetzt()) {
      return Promise.resolve({ ok: false, grund: 'Notfallflug nicht eindeutig bestätigt' });
    }
    return this.befehl(RUECKRUF, { flotteId: s.flotteId });
  }

  // Wie beim Notfallflug: kein frei zugänglicher Abbruch beliebiger Flotten.
  kiRueckruf(x) {
    const fl=this.zustand?.flotten?.filter(f=>require('./ki-operation').passt(f,x,'angriff')) || [];
    if (!this.verbunden || !x.bestaetigteId || x.id!==x.bestaetigteId || x.ich!==this.ich?.spielerId ||
        fl.length!==1 || fl[0].abflug!==x.abflug || fl[0].ankunft!==x.ankunft || x.ankunft<=this.jetzt()+2000)
      return Promise.resolve({ok:false,grund:'KI-Angriff nicht eindeutig bestätigt'});
    return this.befehl(RUECKRUF,{flotteId:x.id});
  }

  lockRueckruf(s) {
    const treffer=this.zustand?.flotten?.filter(f=>require('./honig-plan').passt(s,f)) || [];
    if (!this.verbunden || s?.ich!==this.ich?.spielerId || !s?.id || treffer.length!==1 ||
        treffer[0].ankunft<=this.jetzt() || s.abflug!==treffer[0].abflug)
      return Promise.resolve({ok:false,grund:'Lockflug nicht eindeutig bestätigt'});
    return this.befehl(RUECKRUF,{flotteId:s.id});
  }

  /* Einziger Zugang zu Spiel-Befehlen. Whitelist-Härtung + Timeout. */
  befehl(typ, daten) {
    return new Promise((erfuellt, abgelehnt) => {
      if (typ === RUECKRUF) typ = 'flugAbbrechen';
      else if (!ALLOWLIST.has(typ)) return abgelehnt(new Error('Befehl nicht erlaubt (Whitelist): ' + typ));
      if (!this.verbunden || !this.ws || this.ws.readyState !== WebSocket.OPEN) return erfuellt({ ok: false, grund: 'Keine Verbindung zum Server.' });
      const id = this._naechsteId++;
      const timer = setTimeout(() => {
        if (this._offen.has(id)) { this._offen.delete(id); erfuellt({ ok: false, grund: 'Server antwortet nicht (Timeout).' }); }
      }, 15000);
      this._offen.set(id, { erfuellt, abgelehnt, timer, gesendet:Date.now() });
      this.ws.send(JSON.stringify({ typ: 'befehl', id, befehl: { typ, daten: daten || {} } }));
    });
  }

  _getrennt() {
    clearTimeout(this._datenTimer);
    clearTimeout(this._timer);
    this._datenTimer=this._timer=null;
    this.ws = null;
    this.verbunden = false;
    this.zustand=null;
    this.tfStand=0;
    this.spielerMeta={};
    for (const offen of this._offen.values()) {
      clearTimeout(offen.timer);
      offen.erfuellt({ok:false,grund:'Keine Verbindung zum Server.'});
    }
    this._offen.clear();
  }
  stoppe() {
    this._anmeldung=null;
    this._gestoppt = true;
    const ws=this.ws;
    this._getrennt();
    ws?.terminate();
  }
}

module.exports = { GameClient, anmelden, werBinIch, ALLOWLIST };
