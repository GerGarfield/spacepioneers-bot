/* server.js — Lokale Web-Oberfläche + Bot-Steuerung. Lauscht auf allen Schnittstellen
   (localhost + LAN, umsteuerbar per NEBULA_HOST).
   MULTI-Account: beliebig viele Konten, jedes mit eigener Sandbox, eigenem Bot,
   eigenen Dateien (daten/<id>/). Alle Konten laufen parallel.
   Passwörter werden NUR gespeichert wenn der Nutzer 'speichern' aktiviert hat. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const store = require('./lib/store');
const log = require('./lib/logger');
const gameData = require('./lib/game-data');
const { GameClient, anmelden } = require('./lib/game-client');
const { Bot } = require('./lib/bot');
const berichteFactory = require('./lib/berichte');
const flottenEmpfehlung = require('./lib/flotten-empfehlung');
const notfall = require('./lib/notfall');
const kampfConfig = require('./lib/kampf-config');
const spielerziele = require('./lib/spielerziele');
const farm=require('./lib/farm');
const projekt=require('./lib/projekt');
const leitstand=require('./lib/leitstand');
const funk=require('./lib/funk');
const flugbuch = require('./lib/flugbuch');
const raid = require('./lib/raid');
const angriffsplan = require('./lib/angriffsplan');
const updater = require('./lib/updater');

const PORT = 8787;
const PUBLIC = path.join(__dirname, 'public');

/* ---------- Konfiguration (Standard je Account) ---------- */
const transport = require('./lib/transport');
const recycling = require('./lib/recycling');
const fremdfluege = require('./lib/fremdfluege');
const strategie = require('./lib/strategie');
const chronik = require('./lib/chronik');
const moduleRegeln = require('./lib/module');
const meldungen = require('./lib/meldungen');
const einsatz = require('./lib/einsatz');
const tfDiscord = require('./lib/tf-discord');
const inaktivDiscord = require('./lib/inaktiv-discord');
const honigBuch = require('./lib/honig-buch');
const wirtschaft = require('./lib/wirtschaft');
const CONFIG_DEFAULTS = {
  plus: moduleRegeln.standard,
  strategie: strategie.standard,
  transport: transport.standard,
  tf: recycling.standard,
  ...kampfConfig.standard,
  ...notfall.STANDARD,
  spielerName: '',
  intervallSekunden: 60,
  autoStart: false,
  angreifen: true,
  angriffsSchiffe: { grosser_frachter: 10 },
  angriffsPlanet: 'alpha',
  maxPunkte: 35000,
  autoFightModus: 'npc',
  maxFlugzeitSekunden: 9000,
  savefluege: true,
  saveflugStufen: [100, 75, 50, 25, 10, 5],
  forschung: true,
  forschungsReihenfolge: ['waffensystem', 'schildsysteme', 'materialforschung'],
  forschungsZiele: {},
  bauen: true,
  spionage: true,
  sondenProZiel: 3,
  kolonisation: false,
  minenOptimierung: true,
  autoVerteidigung: true,
  verteidigungRegel: { key: 'flak', minimum: 10, ladung: 5 },
  autoKraftwerke: true,
  autoSonden: true,
  sondenZiel: 30,
  autoVerkauf: false,
  verkaufSchwelle: { metall: 1000000, kristall: 500000, tritium: 250000 },
  autoKauf: false,
  kaufSchwelle: { metall: 50000, kristall: 20000, tritium: 10000 },
  autoRecyceln: false,
  recyclerAnzahl: 10,
  recyclerMaxMinuten: 90,
  bauPlan: {},                    /* planetKey → [{ key, bis }] */
  alphaZiel: { raumschiffswerft: 6, produktionsanlage: 6 },
  raid: { kapitulation: false },
  /* Zeitplaner: Angriffsfenster je Wochentag + Nachtpause + geplanter Saveflug */
  zeitplaner: {
    aktiv: false,
    angriff: {
      mo: { start: '17:00', ende: '20:00' },
      di: { start: '17:00', ende: '20:00' },
      mi: { start: '17:00', ende: '20:00' },
      do: { start: '17:00', ende: '20:00' },
      fr: { start: '17:00', ende: '20:00' },
      sa: { start: '17:00', ende: '20:00' },
      so: { start: '17:00', ende: '20:00' }
    },
    saveflug: { start: '22:00', ende: '08:00' }
  },
  zugang: { name: '', passwort: '', speichern: false }
};

/* ---------- Konten-Registrierung ---------- */
const konten = {};          /* id → Konto */
let aktivesKontoId = null;
let kontoZaehler = 1;

function kontoNeu(info) {
  const s = store.kontoStore(info.id);
  const k = {
    id: info.id,
    info,                                  /* { id, name, spielerId?, speichern?, passwort? } */
    sStore: s,
    config: s.loadConfig(CONFIG_DEFAULTS),
    client: new GameClient(),
    apiInst: null,                         /* zusätzliche Sandbox (ab Konto 2) */
    bot: null,
    berichte: berichteFactory(s.pfade.berichte),
    flugbuch: flugbuch(s.pfade.dir),
    startVersuch: null
  };
  konten[info.id] = k;
  /* events des Clients verdrahten */
  k.client.onZustand = (m, typ) => zustandBehandeln(k, m, typ);
  k.client.onSitzungUngueltig = () => {
    log.warn('[' + (k.info.name || k.id) + '] Sitzung ungültig — bitte neu anmelden.');
    k.sStore.clearSession();
  };
  /* Nach jeder (Neu-)Verbindung: offene Bot-Fortsetzungen nachholen, die vor dem
     Update-Neustart wegen fehlender Verbindung nicht möglich waren */
  k.client.onVerbindung = verb => {
    if (verb) fortsetzeNachUpdate();
    else if (!k.client._gestoppt && Date.now()-(k.trennung || 0)>300000) {
      k.trennung = Date.now();
      k.offlineSeit=Date.now();
    }
  };
  return k;
}

function apiVon(k) { return k.apiInst || gameData.api(); }

/* Sandbox-Zugriff für einen Bot (Proxy, damit Updates die Instanz neu auflösen) */
function apiProxyVon(k) {
  const g = () => apiVon(k);
  return {
    aktualisiere: d => g().aktualisiere(d),
    spieler: () => g().spieler(),
    planet: pk => g().planet(pk),
    gebaeudeKosten: (bk, p) => g().gebaeudeKosten(bk, p),
    gebaeudeBauzeit: (bk, p) => g().gebaeudeBauzeit(bk, p),
    gebaeudeKostenBei: (bk, p, l) => g().gebaeudeKostenBei(bk, p, l),
    gebaeudeBauzeitBei: (bk, p, l) => g().gebaeudeBauzeitBei(bk, p, l),
    forschungKosten: (fk,pk) => g().forschungKosten(fk,pk),
    gebaeudeDaten: () => g().gebaeudeDaten(),
    mehrProduktion: (pk,key) => g().mehrProduktion(pk,key),
    forschungDaten: () => g().forschungDaten(),
    schiffDaten: () => g().schiffDaten(),
    schiffKosten: (sk, menge) => g().schiffKosten(sk, menge),
    schiffBauzeit: (sk,n,pk)=>g().schiffBauzeit(sk,n,pk),
    projektEnergie: (pk,d)=>g().projektEnergie(pk,d),
    projektForschung: (key,pk,lvl)=>g().projektForschung(key,pk,lvl),
    verteidigungDaten: () => g().verteidigungDaten(),
    angriffsTypen: () => g().angriffsTypen(),
    beuteRate: () => g().beuteRate(),
    sondenKosten: (n, d) => g().sondenKosten(n, d),
    saveflugKosten: (schiffe, dist, prozent) => g().saveflugKosten(schiffe, dist, prozent),
    forschungBauzeit: fk => g().forschungBauzeit(fk),
    energie: pk => g().energie(pk),
    energieNachBau: (pk,key) => g().energieNachBau(pk,key),
    minenOptimal: pk => g().minenOptimal(pk),
    stundenProduktion: pk => g().stundenProduktion(pk),
    dist: (a, s, p) => g().dist(a, s, p),
    flugzeit: (s, d, p, h, modus) => g().flugzeit(s, d, p, h, modus),
    belegtPlatz: zweck => g().belegtPlatz(zweck),
    ladekapazitaet: s => g().ladekapazitaet(s),
    tfSicht: tf => g().tfSicht(tf),
    transportKosten: (s, d, p) => g().transportKosten(s, d, p),
    verteidigungKosten: (k,n)=>g().verteidigungKosten(k,n),
    postenDaten: () => g().postenDaten(),
    simulieren: (e, d) => g().simulieren(e, d),
    ausSpionage: m => g().ausSpionage(m),
    schiffMaxBaubar: (sk, pk) => g().schiffMaxBaubar(sk, pk)
  };
}

function botErstellen(k) {
  if (k.bot) return k.bot;
  /* Ab dem zweiten Konto braucht jedes eine EIGENE Sandbox (eigener State) */
  if (!k.apiInst) k.apiInst = gameData.neuSandbox().api;
  k.bot = new Bot({
    config: k.config, store: k.sStore, client: k.client,
    api: apiProxyVon(k), berichte: k.berichte, kontoId: k.id
  });
  k.bot.onReport = zeilen => { for (const z of zeilen) log.aktion(z); };
  require('./lib/honig').verbinden(k.bot,k.client);
  k.bot.ereignis=(art,text)=>meldungen.ereignis(k,art,text);
  k.bot.merkeBetrieb=()=>{
    const b=k.bot;
    b.state.wiederanlauf=b.config.plus?.wiederanlauf && !b.gestoppt && !b.pausiert?k.client.ich?.spielerId:null;
    k.sStore.saveBotState(b.state);
  };
  return k.bot;
}

/* ---------- Zustand eines Kontos verarbeiten ---------- */
function zustandBehandeln(k, m, typ) {
  k.letztesPaket = Date.now();
  try {
    apiVon(k).aktualisiere({
      aktuellerSpieler: k.client.ich ? k.client.ich.spielerId : null,
      spieler: m.spieler || {}, flotten: m.flotten || [], universum: m.universum || null, ki: m.ki || null
    });
    const id = k.client.ich && k.client.ich.spielerId;
    const sp = m.spieler && m.spieler[id];
    if (sp) {
      k.berichte.addNeu(sp.nachrichten);
      angriffsplan.migriere(sp, k.id);   /* alte Ziel-Koordinaten-Einträge → Planeten-Auswahl (einmalig, billig) */
    }
    if (k.bot) {
      k.bot.lockPaket=k.client.jetzt();
      if (sp && k.bot.state.honig) {
        try {honigBuch.beobachten(k.bot);} catch {log.fehler('KI-Beobachtung: Daten konnten nicht erfasst werden.');}
      }
      k.bot.notfallTick();
    }
    if (sp) k.flugbuch.erfasse(id, m.flotten);
    if (sp) chronik.erfasse(k,apiVon(k),m,sp,typ);
    if (sp && typ==='voll') farm.beobachten(k);
    if (sp && (typ==='voll' || Date.now()-(k.funkZeit || 0)>5000)) {
      k.funkZeit=Date.now();
      funk.beobachten(k,apiVon(k));
    }
  } catch (e) { /* Sandbox-Fehler sollen die Verbindung nicht killen */ }
}

async function verbindeKonto(k, cookie, spielerName) {
  if (k.startVersuch) return k.startVersuch;
  k.startVersuch = (async () => {
    await k.client.verbinde(cookie);
    const b = botErstellen(k);
    const t0 = Date.now();
    while (!k.client.zustand && Date.now() - t0 < 20000) await new Promise(r => setTimeout(r, 300));
    if (b.gestoppt && k.config.plus?.wiederanlauf && b.state.wiederanlauf && b.state.wiederanlauf===k.client.ich?.spielerId && b._spieler()) b.starte();
    else if (k.config.autoStart && !b.gestoppt && !b.pausiert && !b._laufTimer) {
      b.starte();
      log.info('[' + (k.info.name || k.id) + '] Bot automatisch gestartet (autoStart=true).');
    }
    k.sStore.saveSession({ cookie, name: spielerName || (k.client.ich && k.client.ich.name), savedAt: Date.now() });
    /* spielerId + Namen im Konten-Eintrag merken */
    if (k.client.ich && k.client.ich.spielerId) {
      k.info.spielerId = k.client.ich.spielerId;
      if (!k.info.name) k.info.name = k.client.ich.name || k.info.name;
      speichereKontenListe();
    }
    return true;
  })().finally(() => { k.startVersuch = null; });
  return k.startVersuch;
}

function speichereKontenListe() {
  const liste = Object.values(konten).map(k => {
    const o = { id: k.id, name: k.info.name || '', spielerId: k.info.spielerId || null };
    if (k.info.speichern) { o.speichern = true; o.passwort = k.info.passwort || ''; }
    return o;
  });
  store.speichereKonten(liste);
}

/* Legacy-Migration: alte Einzel-Dateien (config.json, session.json, …) → daten/konto_1/ */
function migriereLegacy() {
  if (store.ladeKonten().length) return;
  const P = store.paths;
  const alt = { config: P.config, botState: P.botState, session: P.session };
  const vorhanden = Object.values(alt).some(f => { try { fs.statSync(f); return true; } catch (e) { return false; } });
  if (!vorhanden) return;
  const id = 'konto_1';
  let name = '';
  let alteCfg = null;
  try {
    alteCfg = JSON.parse(fs.readFileSync(P.config, 'utf8'));
    name = (alteCfg.zugang && alteCfg.zugang.name) || alteCfg.spielerName || '';
  } catch (e) { /* egal */ }
  try {
    const sess = JSON.parse(fs.readFileSync(P.session, 'utf8'));
    if (!name) name = sess.name || '';
  } catch (e) { /* egal */ }
  const ziel = store.kontoStore(id);
  const verschiebe = (von, nach) => { try { if (fs.existsSync(von)) fs.renameSync(von, nach); } catch (e) { /* egal */ } };
  verschiebe(alt.config, ziel.pfade.config);
  verschiebe(alt.botState, ziel.pfade.botState);
  verschiebe(alt.session, ziel.pfade.session);
  try { if (fs.existsSync(berichteFactory.STANDARD_FILE)) fs.renameSync(berichteFactory.STANDARD_FILE, ziel.pfade.berichte); } catch (e) { /* egal */ }
  const speicher = !!(alteCfg && alteCfg.zugang && alteCfg.zugang.speichern && alteCfg.zugang.passwort);
  store.speichereKonten([{ id, name: name || 'Account 1', speichern: speicher, passwort: speicher ? alteCfg.zugang.passwort : undefined }]);
  log.info('Legacy-Daten migriert → Konto "' + (name || 'Account 1') + '"');
}

function ladeKonten() {
  migriereLegacy();
  const liste = store.ladeKonten();
  for (const info of liste) {
    if (!info || !info.id) continue;
    kontoNeu(info);
    kontoZaehler = Math.max(kontoZaehler, Number(String(info.id).replace(/\D/g, '')) + 1 || kontoZaehler);
  }
  if (liste.length) aktivesKontoId = liste[0].id;
}

function naechsteKontoId() {
  let id;
  do { id = 'konto_' + (kontoZaehler++); } while (konten[id]);
  return id;
}

/* ---------- HTTP-Helfer ---------- */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function leseBody(req) {
  return new Promise((erfuellt, abgelehnt) => {
    let data = '';
    req.on('data', d => { data += d; if (data.length > 1e6) { abgelehnt(new Error('zu groß')); req.destroy(); } });
    req.on('end', () => { try { erfuellt(data ? JSON.parse(data) : {}); } catch (e) { abgelehnt(new Error('ungültiges JSON')); } });
    req.on('error', abgelehnt);
  });
}
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function statisch(req, res, url) {
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const datei = path.join(PUBLIC, path.normalize(p));
  if (!datei.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(datei, (e, data) => {
    if (e) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': (MIME[path.extname(datei)] || 'application/octet-stream') + '; charset=utf-8' });
    res.end(data);
  });
}

/* Konfiguration für die UI: Passwort niemals herausschicken */
function configOffen(k) {
  const cfg = k.config;
  const o = JSON.parse(JSON.stringify(cfg));
  if (o.zugang) o.zugang = { name: o.zugang.name || '', speichern: !!o.zugang.speichern, hatPasswort: !!(o.zugang.passwort) };
  return o;
}

/* Konto aus Request auflösen (?konto=id, sonst aktives, sonst erstes) */
function kontoVon(url) {
  const id = url.searchParams.get('konto');
  if (id && konten[id]) return konten[id];
  if (aktivesKontoId && konten[aktivesKontoId]) return konten[aktivesKontoId];
  const erste = Object.values(konten)[0];
  return erste || null;
}

function kontoStatus(k) {
  const id = k.client.ich && k.client.ich.spielerId;
  const sp = k.client.zustand && id ? k.client.zustand.spieler[id] : null;
  return {
    id: k.id,
    name: k.info.name || (k.client.ich && k.client.ich.name) || k.id,
    spielerId: id || k.info.spielerId || null,
    punkte: sp && sp.punkte ? sp.punkte.gesamt : null,
    verbunden: !!k.client.verbunden,
    bot: k.bot ? { gestoppt: k.bot.gestoppt, pausiert: k.bot.pausiert, laeuft: k.bot.laeuft, letzterLauf: k.bot.state.letzterLauf } : null,
    hatPasswort: !!(k.info.passwort || (k.config.zugang && k.config.zugang.passwort)),
    autoStart: !!k.config.autoStart
  };
}

/* Bedrohungen: feindliche Flotten auf eigene Planeten (angriff/spionage) */
function bedrohungenVon(k) {
  return notfall.bedrohungen(k.client, k.client.jetzt());
}

/* ---------- API-Routen ---------- */
async function apiHandler(req, res, url) {
  const p = url.pathname;
  const methode = req.method;

  if (p==='/api/heimnetz' || p==='/api/heimnetz/qr') {
    if (!heimnetz) return json(res,503,{fehler:'Heimnetz nicht verfügbar. Serverprotokoll prüfen.'});
    await heimnetz.bereit;
    const lokal=req.socket.localAddress;
    if (p==='/api/heimnetz/qr') {
      const {ziele,aktiv}=heimnetz.status(lokal);
      const ziel=ziele.find(x=>x.name===url.searchParams.get('host'));
      if (!ziel || methode!=='GET') return json(res,400,{fehler:'Unbekannte Heimnetzadresse.'});
      const link=url.searchParams.get('art')==='cert'?`http://${ziel.name}:8787/nebula-heimnetz.crt`:
        aktiv && ziel.gueltig?`https://${ziel.name}:8788/#ansicht`:`http://${ziel.name}:8787/#ansicht`;
      const svg=await require('./lib/heimnetz').qrCode(link);
      res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});
      return res.end(svg);
    }
    if (methode==='POST') {
      const origin=`${req.socket.encrypted?'https':'http'}://${req.headers.host}`;
      const name=new URL(origin).hostname;
      if (req.headers.origin!==origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '') ||
          !['localhost','127.0.0.1',...heimnetz.status(lokal).ziele.map(z=>z.name)].includes(name))
        return json(res,403,{fehler:'Bitte direkt über die Heimnetzadresse öffnen.'});
      const b=await leseBody(req);
      if (req.socket.encrypted && (b.aktiv===false || b.erneuern)) res.setHeader('Connection','close');
      try {await heimnetz.setzen(b);}
      catch {return json(res,409,{fehler:heimnetz.status(lokal).fehler || 'Änderung fehlgeschlagen. Neu laden und Serverprotokoll prüfen.'});}
    }
    return json(res,200,heimnetz.status(lokal));
  }

  /* ===== Konten (Multi-Account) ===== */
  if (p === '/api/konten' && methode === 'GET') {
    return json(res, 200, {
      konten: Object.values(konten).map(kontoStatus),
      aktivesKonto: aktivesKontoId,
      anzahl: Object.keys(konten).length
    });
  }
  if (p === '/api/konten' && methode === 'POST') {
    /* Neuen Account anlegen + verbinden (oder bestehenden gleichen Namens neu verbinden) */
    const b = await leseBody(req);
    if (!b.name || !b.passwort) return json(res, 400, { fehler: 'Name und Passwort erforderlich' });
    let k = Object.values(konten).find(x => (x.info.name || '').toLowerCase() === String(b.name).toLowerCase());
    let neu = false;
    if (!k) { k = kontoNeu({ id: naechsteKontoId(), name: String(b.name) }); neu = true; }
    try {
      const ergebnis = await anmelden(String(b.name), String(b.passwort));
      await verbindeKonto(k, ergebnis.cookie, b.name);
      aktivesKontoId = k.id;
      if (b.speichern === true) {
        k.info.speichern = true;
        k.info.passwort = String(b.passwort);
        k.config.zugang = { name: String(b.name), passwort: String(b.passwort), speichern: true };
        k.sStore.saveConfig(k.config);
        log.info('Zugangsdaten für ' + b.name + ' lokal gespeichert (konten.json).');
      } else if (b.speichern === false) {
        k.info.speichern = false; k.info.passwort = '';
        k.config.zugang = { name: String(b.name), passwort: '', speichern: false };
        k.sStore.saveConfig(k.config);
      }
      speichereKontenListe();
      log.info('Anmeldung erfolgreich: ' + b.name + (neu ? ' (neues Konto)' : ' (bestehendes Konto)'));
      return json(res, 200, { ok: true, kontoId: k.id, neu, spielerName: b.name });
    } catch (e) {
      if (neu) { k.client.stoppe(); delete konten[k.id]; }
      return json(res, 401, { fehler: e.message });
    }
  }
  const kontoMatch = p.match(/^\/api\/konto\/([\w-]+)(?:\/([\w-]+))?\/?$/);
  if (kontoMatch) {
    const k = konten[kontoMatch[1]];
    const sub = kontoMatch[2];
    if (!k) return json(res, 404, { fehler: 'Konto nicht gefunden' });
    if (!sub && methode === 'GET') return json(res, 200, kontoStatus(k));
    if (sub === 'aktiv' && methode === 'POST') { aktivesKontoId = k.id; return json(res, 200, { ok: true, aktivesKonto: k.id }); }
    if (sub === 'trennen' && methode === 'POST') {
      if (k.bot) k.bot.stoppe();
      k.client.stoppe();
      k.sStore.clearSession();
      return json(res, 200, { ok: true });
    }
    if (sub === 'anmelden' && methode === 'POST') {
      const b = await leseBody(req);
      const pass = b.passwort || k.info.passwort || (k.config.zugang && k.config.zugang.passwort) || '';
      if (!pass) return json(res, 400, { fehler: 'Kein Passwort vorhanden — bitte eingeben' });
      try {
        const ergebnis = await anmelden(k.info.name || b.name, String(pass));
        await verbindeKonto(k, ergebnis.cookie, k.info.name);
        if (b.speichern === true && b.passwort) {
          k.info.speichern = true; k.info.passwort = String(b.passwort);
          k.config.zugang = { name: k.info.name, passwort: String(b.passwort), speichern: true };
          k.sStore.saveConfig(k.config);
        }
        speichereKontenListe();
        return json(res, 200, { ok: true });
      } catch (e) { return json(res, 401, { fehler: e.message }); }
    }
    if (!sub && methode === 'DELETE') {
      const datenLoeschen = url.searchParams.get('datenLoeschen') === '1';
      if (k.bot) k.bot.stoppe();
      k.client.stoppe();
      k.config.plus={...k.config.plus,befehle:false};
      k.gateway?.close();
      delete konten[k.id];
      store.speichereKonten(Object.values(konten).map(x => {
        const o = { id: x.id, name: x.info.name || '', spielerId: x.info.spielerId || null };
        if (x.info.speichern) { o.speichern = true; o.passwort = x.info.passwort || ''; }
        return o;
      }));
      if (aktivesKontoId === k.id) aktivesKontoId = Object.keys(konten)[0] || null;
      if (datenLoeschen) { try { fs.rmSync(k.sStore.pfade.dir, { recursive: true, force: true }); } catch (e) { /* egal */ } }
      return json(res, 200, { ok: true });
    }
  }

  /* ===== Alter Einzel-Login (bleibt abwärtskompatibel → legt Konto an) ===== */
  if (methode === 'POST' && p === '/api/anmelden') {
    const b = await leseBody(req);
    if (!b.name || !b.passwort) return json(res, 400, { fehler: 'Name und Passwort erforderlich' });
    try {
      const ergebnis = await anmelden(String(b.name), String(b.passwort));
      let k = Object.values(konten).find(x => (x.info.name || '').toLowerCase() === String(b.name).toLowerCase());
      if (!k) k = kontoNeu({ id: naechsteKontoId(), name: String(b.name) });
      await verbindeKonto(k, ergebnis.cookie, b.name);
      aktivesKontoId = k.id;
      if (b.speichern === true) {
        k.info.speichern = true; k.info.passwort = String(b.passwort);
        k.config.zugang = { name: String(b.name), passwort: String(b.passwort), speichern: true };
        k.sStore.saveConfig(k.config);
      }
      speichereKontenListe();
      return json(res, 200, { ok: true, kontoId: k.id, spielerName: b.name, gespeichert: b.speichern === true });
    } catch (e) { return json(res, 401, { fehler: e.message }); }
  }

  const k0 = kontoVon(url);
  if (p.startsWith('/api/plus/')) {
    if (!k0 || url.searchParams.get('konto')!==k0.id) return json(res,400,{fehler:'Konto wählen.'});
    const k=k0, gruppe=p.slice('/api/plus/'.length), bot=k.bot, sp=bot?._spieler();
    const basis={konto:k.id};
    if (gruppe==='honig') {
      if (!sp || !k.client.verbunden) return json(res,409,{fehler:'Kein aktueller Spielstand.'});
      if (methode==='POST') {
        const origin=`${req.socket.encrypted?'https':'http'}://${req.headers.host}`;
        if (req.headers.origin!==origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
          return json(res,403,{fehler:'Bitte direkt in der Bot-Oberfläche speichern.'});
        const x=await leseBody(req);
        if (konten[k.id]!==k || bot!==k.bot || x?.ich!==k.client.ich?.spielerId)
          return json(res,409,{fehler:'Konto gewechselt.'});
        if (x.url && tfDiscord.belegt(k,x.url)) return json(res,400,{fehler:'Der TF-Webhook ist für die Rangliste reserviert.'});
        const fehler=honigBuch.einstellen(bot,x);
        if (fehler) return json(res,400,{fehler});
      }
      return json(res,200,{...basis,ich:k.client.ich.spielerId,...honigBuch.status(bot)});
    }
    if (gruppe==='technik') {
      if (methode==='POST') {
        const x=await leseBody(req);
        const fehler=leitstand.wiederherstellen(k,x.datei,x.gruppe);
        if (fehler) return json(res,400,{fehler});
        if (x.gruppe==='pilot') bot?.merkeBetrieb();
      }
      return json(res,200,{...basis,...leitstand.diagnose(k)});
    }
    if (['mission','kolonien','live'].includes(gruppe)) {
      if (!sp || !k.client.verbunden) return json(res,409,{fehler:'Kein aktueller Spielstand.'});
      const g=apiVon(k);
      const orte=Object.entries(sp.planeten).map(([key,p])=>({key,name:p.name}));
      if (gruppe==='live') return json(res,200,{...basis,...leitstand.live(k,g),
        vergleich:Object.values(konten).map(x=>leitstand.bilanz(x,apiVon(x)))});
      if (gruppe==='kolonien') return json(res,200,{...basis,orte,...leitstand.kolonien(k,g,url.searchParams.get('start'))});
      const ich=k.client.ich.spielerId;
      const alt=bot.state.projekt?.ich===ich?bot.state.projekt:null;
      let plan=alt || {aktiv:false,kraft:false,ziele:[],basis:Object.keys(sp.planeten),ich,version:0};
      if (methode==='POST') {
        const b=await leseBody(req);
        if (bot!==k.bot || k.client.ich?.spielerId!==ich || (bot.state.projekt?.ich===ich?bot.state.projekt:null)!==alt ||
            b.version!==plan.version) return json(res,409,{fehler:'Mission wurde geändert. Seite neu öffnen.'});
        if (b.stop===true && alt) {
          const projekt={...alt,aktiv:false,version:alt.version+1};
          k.sStore.saveBotState({...bot.state,projekt});
          bot.state.projekt=projekt;
          bot.projektBedarf=null;
          return json(res,200,{ok:true,...basis});
        }
        const fehler=projekt.pruefe(bot,b);
        if (fehler) return json(res,400,{fehler});
        plan={ich,aktiv:b.aktiv,kraft:b.kraft,version:plan.version,basis:plan.ziele.some(z=>z.planet==='neu')?plan.basis:Object.keys(sp.planeten),
          ziele:b.ziele.map(({art,key,planet,bis})=>({art,key,planet,bis}))};
        if (b.speichern===true) {
          const v=projekt.planen(bot,plan);
          if (plan.aktiv && v.fehler) return json(res,400,{fehler:v.fehler});
          plan.version++;
          k.sStore.saveBotState({...bot.state,projekt:plan});
          bot.state.projekt=plan;
          bot.projektBedarf=null;
        }
      }
      const katalog=Object.fromEntries(Object.entries(projekt.katalog(g)).map(([art,d])=>[art,
        Object.entries(d).filter(([,v])=>!v.klassenLimit || v.klassenLimit.includes(sp.klasse)).map(([key,v])=>({key,name:v.name || key}))]));
      return json(res,200,{...basis,plan,orte,katalog,...projekt.planen(bot,plan)});
    }
    if (gruppe==='farmziel' && methode==='POST') {
      const {key,besitzer,aktion,start}=await leseBody(req);
      if (!bot || !sp || !k.client.verbunden || bot!==k.bot || k!==konten[k.id] ||
          typeof key!=='string' || typeof besitzer!=='string') return json(res,409,{fehler:'Spielstand neu laden.'});
      const liste=k.config.inaktiveZiele || [];
      const vorhanden=liste.some(z=>z.key===key && z.besitzer===besitzer);
      if (aktion!=='entfernen' && !spielerziele.inaktiv(k.client,key,besitzer))
        return json(res,409,{fehler:'Inaktivität oder Besitzer geändert. Liste aktualisieren.'});
      if (aktion==='sonde') {
        if (start!==undefined && (typeof start!=='string' || !Object.hasOwn(sp.planeten,start)))
          return json(res,400,{fehler:'Ungültiger Startplanet.'});
        if (start) {
          const plaene=angriffsplan.liste(k.id), quelle=bot.config.angriffsPlanet;
          const [sys,pos]=key.split(':'), dist=apiVon(k).dist(start,sys,+pos);
          const erlaubt=plaene.length?plaene.some(e=>e.aktiv && e.planetKey===start && dist<=e.umkreis):
            (quelle===start || sp.planeten[start].name?.toLowerCase()===String(quelle).toLowerCase()) && dist<=bot.config.kiRadius;
          if (!erlaubt || !moduleRegeln.filter(bot)(key,besitzer,start))
            return json(res,409,{fehler:'Start oder Ziel nicht freigegeben. Angriffsplan, Umkreis und Farmrouten prüfen.'});
        }
        if (!bot.config.angreifen || bot.pausiert || bot.gestoppt ||
            !['spieler','ki'].includes(bot._kampfModus()) || !strategie.darf(bot,'kampf'))
          return json(res,409,{fehler:'Laufenden Auto-Fight im KI- oder Spielermodus prüfen.'});
        const zeit=k.client.jetzt();
        if (bot.farmSonde?.bis>zeit || bot.state.kiMission?.key===key ||
            zeit-(bot.state.gespaht[key] || 0)<bot.config.kiScanMin*60000)
          return json(res,409,{fehler:'Scanpause oder Auftrag aktiv.'});
        bot.farmSonde={key,besitzer,start,ich:k.client.ich.spielerId,bis:zeit+900000};
      } else {
        if (!['entfernen','freigeben'].includes(aktion) || (aktion==='entfernen' && !vorhanden) ||
            (aktion==='freigeben' && (liste.length>=500 || liste.some(z=>z.key===key))))
          return json(res,409,{fehler:'Freigaben prüfen und aktualisieren.'});
        const inaktiveZiele=aktion==='freigeben'?[...liste,{key,besitzer}]:liste.filter(z=>z.key!==key);
        const config={...k.config,inaktiveZiele};
        k.sStore.saveConfig(config);
        k.config=config;
        bot.config={...bot.config,inaktiveZiele};
        if (bot.farmSonde?.key===key) delete bot.farmSonde;
      }
      return json(res,200,{...basis,ok:true});
    }
    if (gruppe==='farmdaten' && methode==='GET') {
      if (!sp || !k.client.verbunden) return json(res,409,{fehler:'Kein aktueller Spielstand.'});
      return json(res,200,{...basis,...farm.profil(k,apiVon(k),url.searchParams.get('start'))});
    }
    if (gruppe==='suche' && methode==='GET')
      return json(res,200,Object.fromEntries(Object.entries(moduleRegeln.gruppen).map(([k,g])=>[k,Object.values(g).map(v=>v[0])])));
    if (gruppe==='inaktiv-discord') {
      if (methode==='GET') return json(res,200,{...basis,...inaktivDiscord.status(k)});
      const origin=`${req.socket.encrypted?'https':'http'}://${req.headers.host}`;
      if (methode!=='POST' || req.headers.origin!==origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
        return json(res,403,{fehler:'Bitte direkt in der Bot-Oberfläche ausführen.'});
      const b=await leseBody(req);
      if (konten[k.id]!==k) return json(res,409,{fehler:'Konto nicht verfügbar.'});
      let ergebnis={};
      if (b?.aktion==='senden') ergebnis=await inaktivDiscord.senden(k,Object.values(konten));
      else if (b?.aktion==='loeschen') ergebnis.fehler=inaktivDiscord.speichern(k,null);
      else if (b?.aktion==='speichern' && typeof b.url==='string') ergebnis.fehler=inaktivDiscord.speichern(k,b.url.trim());
      else return json(res,400,{fehler:'Ungültige Aktion.'});
      if (ergebnis.fehler) return json(res,400,ergebnis);
      return json(res,200,{...basis,...inaktivDiscord.status(k),...ergebnis});
    }
    if (gruppe==='tf-discord') {
      if (methode==='POST') {
        const body=await leseBody(req);
        if (body?.aktion==='senden') {
          const ok=await tfDiscord.tick(k,apiVon(k),Date.now(),Object.values(konten),true);
          return json(res,ok?200:409,{...basis,...tfDiscord.offen(k),ok:!!ok});
        }
        const fehler=tfDiscord.einstellen(k,body);
        if (fehler) return json(res,400,{fehler});
      }
      return json(res,200,{...basis,...tfDiscord.offen(k)});
    }
    if (gruppe==='push') {
      if (methode==='GET') return json(res,200,{...basis,key:meldungen.lade(k).schluessel.publicKey});
      if (methode==='POST' && meldungen.registriere(k,await leseBody(req))) return json(res,200,{ok:true});
      return json(res,400,{fehler:'Push-Anmeldung nicht möglich.'});
    }
    if (gruppe==='statistik' && methode==='GET') {
      const d=chronik.lade(k);
      const jetzt=k.client.jetzt(), h=3600000;
      const reihe=Array.from({length:24},(_,i)=>({zeit:(Math.floor(jetzt/h)-23+i)*h,netto:0,verlust:0,bergung:0}));
      const angreifer=new Map(), region=new Map();
      for (const e of d.ereignisse) {
        const x=reihe[Math.floor((e.zeit-reihe[0].zeit)/h)];
        if (e.typ==='alarm') {
          const a=angreifer.get(e.besitzer) || {name:k.client.spielerNamen[e.besitzer] || e.besitzer,anzahl:0,stunden:Array(24).fill(0)};
          a.anzahl++; a.stunden[new Date(e.zeit).getHours()]++; a.zeit=Math.max(a.zeit || 0,e.zeit);
          angreifer.set(e.besitzer,a);
        }
        if (e.typ==='raid' && e.key) {
          const sys=e.key.split(':')[0];
          region.set(sys,(region.get(sys) || 0)+e.netto);
        }
        if (!x) continue;
        if (e.typ==='raid') { x.netto+=e.beute-e.verlust; x.verlust+=e.verlust; }
        if (e.typ==='start') x.netto-=e.kosten || 0;
        if (e.typ==='bergung') x.bergung+=e.metall+e.kristall;
      }
      return json(res,200,{...basis,reihe,punkte:d.punkte.slice(-168),region:Object.fromEntries(region),
        angreifer:[...angreifer.values()].sort((a,b)=>b.anzahl-a.anzahl),
        kompakt:Object.values(konten).map(x=>chronik.vergleich(x,apiVon(x)))});
    }
    if (gruppe==='prognose' && methode==='GET') {
      const pk=url.searchParams.get('planet'), key=url.searchParams.get('key'), bis=Number(url.searchParams.get('bis'));
      const g=apiVon(k), pl=sp?.planeten?.[pk], daten=g.gebaeudeDaten();
      if (!pl || !Object.hasOwn(sp.planeten,pk) || !Object.hasOwn(daten,key) || !Number.isInteger(bis) ||
          bis<1 || bis>Math.min(100,daten[key].maxLevel || 100)) return json(res,400,{fehler:'Planet und Zielstufe prüfen.'});
      const kosten={metall:0,kristall:0,tritium:0}, produktion=g.stundenProduktion(pk);
      let sekunden=0, warten=0;
      const stufen=[];
      for (let l=pl.gebaeude[key] || 0;l<bis;l++) {
        const preis=g.gebaeudeKostenBei(key,pk,l), zeit=g.gebaeudeBauzeitBei(key,pk,l);
        for (const r of Object.keys(kosten)) {
          kosten[r]+=preis[r] || 0;
          if (kosten[r]>pl.ressourcen[r]) warten=Math.max(warten,produktion[r]>0?(kosten[r]-pl.ressourcen[r])*3600/produktion[r]:Infinity);
        }
        sekunden=Math.max(sekunden,warten)+zeit;
        stufen.push({stufe:l+1,preis,zeit,sekunden,energie:g.energieNachBau(pk,key,l+1)});
      }
      return json(res,200,{...basis,kosten,sekunden,stufen});
    }
    if (!Object.hasOwn(moduleRegeln.gruppen,gruppe)) return json(res,404,{fehler:'Unbekanntes Modul.'});
    if (methode==='POST') {
      const b=await leseBody(req), fehler=moduleRegeln.pruefe(gruppe,b,sp?.planeten);
      if (fehler) return json(res,400,{fehler});
      const config={...k.config,plus:{...k.config.plus,...b}};
      k.sStore.saveConfig(config);
      k.config=config;
      if (bot) bot.config={...bot.config,plus:config.plus};
      if (gruppe==='pilot') bot?.merkeBetrieb();
      if (gruppe==='funk') funk.verbinden(k,apiVon(k));
      return json(res,200,{...basis,ok:true});
    }
    const schema=moduleRegeln.gruppen[gruppe];
    const daten={...basis,schema,werte:Object.fromEntries(Object.keys(schema).map(key=>[key,k.config.plus[key]])),
      planeten:Object.entries(sp?.planeten || {}).map(([key,p])=>({key,name:p.name}))};
    if (gruppe==='routen' && sp) daten.verluste=moduleRegeln.verluste(bot);
    if (gruppe==='minister' && sp) daten.wirtschaft=leitstand.wirtschaft(k,apiVon(k));
    if (gruppe==='pilot' && sp) daten.lage=strategie.lage(bot)?.text || strategie.profil(k.config.strategie);
    if (gruppe==='funk') daten.funk={bot:funk.eingerichtet(k)?k.gatewayStatus || 'Konfiguriert':'Zugangsdaten fehlen',
      webhook:!!meldungen.webhook(k),aktiv:k.config.plus.discord};
    if (gruppe==='farm' && sp && k.client.verbunden) {
      const d=farm.profil(k,apiVon(k));
      daten.farm={...d,ziele:d.ziele.filter(z=>z.freigabe || z.historie.length)};
    }
    if (gruppe==='bergung' && sp) daten.bedarf=einsatz.bedarf(bot);
    if (gruppe==='wache' && sp) daten.prognose=Object.entries(bedrohungenVon(k)).map(([pk,w])=>({
      name:sp.planeten[pk]?.name,angriffe:w.filter(x=>x.zweck==='angriff').length,
      halten:require('./lib/taktik').halten(bot,pk,w.filter(x=>x.zweck==='angriff'))}));
    if (gruppe==='meldungen') Object.assign(daten,{liste:k.meldungen || [],
      discord:k.discordStatus || (meldungen.webhook(k)?'Eingerichtet':'Webhook fehlt'),push:k.pushStatus || 'Keine Zustellung erfasst'});
    return json(res,200,daten);
  }

  if (p === '/api/strategie') {
    if (!k0 || url.searchParams.get('konto')!==k0.id) return json(res,400,{fehler:'Konto wählen.'});
    const g = apiVon(k0), sp = k0.client.zustand?.spieler?.[k0.client.ich?.spielerId];
    if (methode==='POST') {
      const b = await leseBody(req);
      const fehler = strategie.pruefe(b,sp,g);
      if (fehler) return json(res,400,{fehler});
      if (b.telegram && !chronik.token(k0.id)) return json(res,400,{fehler:'Telegram-Token fehlt auf dem Server.'});
      const aktivieren = b.telegram && (!k0.config.strategie.telegram || b.chat!==k0.config.strategie.chat);
      if (b.entwicklung && b.kolonien.some(x=>x.planet==='neu') &&
          (!k0.config.strategie.entwicklung || !k0.config.strategie.kolonien.some(x=>x.planet==='neu')))
        k0.config.kolonieBasis = Object.keys(sp.planeten);
      k0.config.strategie = b;
      k0.sStore.saveConfig(k0.config);
      if (k0.bot) k0.bot.config = { ...k0.bot.config, strategie:b, kolonieBasis:k0.config.kolonieBasis };
      if (aktivieren) chronik.sende(k0,'Benachrichtigungen aktiviert.');
      return json(res,200,{ok:true});
    }
    const d = chronik.lade(k0), bot = k0.bot, c = k0.config.strategie;
    const ausbau = [], engpaesse = [];
    if (bot && sp) {
      for (const [pk,pl] of Object.entries(sp.planeten)) {
        const x = wirtschaft.ausbau(bot,pk);
        if (x.key) ausbau.push({ planet:pl.name, key:x.key, stunden:x.stunden });
        if (g.energie(pk)?.faktor<1) engpaesse.push(`${pl.name}: Energiemangel · Kraftwerk prüfen`);
      }
      if (bot.sondenStatus?.amBoden < bot.config.sondenProZiel) engpaesse.push('Sondenbestand für den nächsten Scan prüfen.');
      if (bot._freieFlottenplaetze(sp)<=strategie.reserve(bot,'Kampf')) engpaesse.push('Flottenplätze knapp · Rückflüge oder Navigationstechnik prüfen.');
      if (bot.config.transport?.aktiv) for (const e of bot.transportStand || []) engpaesse.push(`${e.name}: ${e.text}`);
    }
    return json(res,200,{ konto:k0.id, config:c, profil:strategie.profil(c), ...chronik.auswertung(d,k0.client.jetzt()),
      punkte:d.punkte.slice(-168), vergleich:Object.values(konten).map(k=>chronik.vergleich(k,apiVon(k))),
      historie:bot?.state.abfangHistorie || [], entscheidungen:(bot?.state.entscheidungen || []).slice().reverse(),
      ausbau, engpaesse, bedarf:bot && sp && bot.config.transport?.aktiv ? wirtschaft.bedarf(bot) : null,
      sicherung:k0.sicherung, telegram:k0.telegramStatus || (chronik.token(k0.id)?'Token eingerichtet':'Token fehlt'),
      planeten:Object.entries(sp?.planeten || {}).map(([key,p])=>({key,name:p.name})) });
  }

  if (p==='/api/recycling' && ['GET','POST'].includes(methode)) {
    if (!k0 || url.searchParams.get('konto')!==k0.id) return json(res,400,{fehler:'Konto wählen.'});
    const bot=k0.bot;
    if (!bot) return json(res,409,{fehler:'Für die Vorschau zuerst mit dem Spiel verbinden.'});
    // Nur rechnen. Der Entwurf darf niemals die laufende Konfiguration verändern.
    const vorschau=Object.create(bot);
    if (methode==='POST') {
      const {tf,recyclerAnzahl,recyclerMaxMinuten,autoRecyceln}=await leseBody(req);
      vorschau.config={...bot.config,tf,recyclerAnzahl,recyclerMaxMinuten,autoRecyceln};
      if (!recycling.gueltig(vorschau.config,bot._spieler()?.planeten))
        return json(res,400,{fehler:'Recycling-Grenzen und eigene Startplaneten prüfen.'});
    }
    const plan=recycling.plan(vorschau);
    return json(res,200,{konto:k0.id,...plan,anzahl:plan.ziele.length,ziele:plan.ziele.slice(0,12)});
  }

  if (methode === 'GET' && p === '/api/status') {
    const k = k0;
    if (!k) return json(res, 200, { leer: true, konten: [], anzahl: 0 });
    const id = k.client.ich && k.client.ich.spielerId;
    const sp = k.client.zustand && id ? k.client.zustand.spieler[id] : null;
    return json(res, 200, {
      angemeldet: !!(k.client.ich && k.client.cookie),
      spielerName: (k.client.ich && k.client.ich.name) || (k.config.spielerName || null),
      spielerId: id,
      spielzeit: k.client.jetzt(),
      ankuenfte:(k.client.zustand?.flotten || []).filter(f=>id && f.besitzer===id).map(f=>({zeit:f.ankunft,art:f.zweck})),
      bedrohungen: bedrohungenVon(k),
      notfallfluege: (k.bot?.state.savefluege || []).filter(s => s.notfall && !s.zurueck)
        .map(s => ({ planetKey: s.planetKey, rueckAbTs: s.rueckAbTs, fehler: s.fehler })),
      saveFehler: Object.fromEntries(Array.from(k.bot?._saveVersuche || [], ([pk, v]) => [pk, v.text])),
      punkte: sp && sp.punkte ? sp.punkte.gesamt : null,
      verbunden: k.client.verbunden,
      version: k.client.version || (k.client.zustand ? k.client.zustand.version : null),
      bot: k.bot ? { gestoppt: k.bot.gestoppt, pausiert: k.bot.pausiert, laeuft: k.bot.laeuft, letzterLauf: k.bot.state.letzterLauf, nachtflug: k.bot.state.nachtflug } : null,
      raidAktiv: raid.lade().filter(r => r.status === 'aktiv' && (r.konto || null) === k.id).length,
      kampfModus: k.bot?._kampfModus() || null,
      kiOperation:k.bot && {plan:k.bot.state.kiKalkulation,bilanz:k.bot.state.kiBilanz,
        abschlag:require('./lib/ki-operation').abschlag(k.bot),aktiv:k.bot.state.kiFluege?.length||0},
      scanZiel: k.bot?.state.kiMission?.key || null,
      sondenStatus: k.config.autoSonden ? k.bot?.sondenStatus : null,
      transportStatus: k.config.transport?.aktiv ? k.bot?.transportStatus : null,
      transportStand: k.config.transport?.aktiv ? k.bot?.transportStand || [] : [],
      abfang: k.config.kiAbfang ? (k.bot?.state.abfang || []).filter(a => a.ich === k.client.ich?.spielerId && a.heim > k.client.jetzt())
        .map(({ key, ziel, besitzer, heim, text, abflug, start, wellen, letzteHeimkehr }) =>
          ({ key, ziel, besitzer, heim, text, abflug, start, wellen, letzteHeimkehr })) : [],
      berichte: k.berichte.anzahl(),
      config: configOffen(k),
      konten: Object.values(konten).map(kontoStatus),
      aktivesKonto: aktivesKontoId
    });
  }

  /* Zugangsdaten-Status/Verwaltung (Passwort wird nie zurückgegeben) */
  if (methode === 'GET' && p === '/api/zugang' && k0) {
    return json(res, 200, {
      name: k0.info.name || '',
      speichern: !!(k0.info.speichern || (k0.config.zugang && k0.config.zugang.speichern)),
      hatPasswort: !!(k0.info.passwort || (k0.config.zugang && k0.config.zugang.passwort)),
      angemeldet: !!(k0.client.ich && k0.client.cookie)
    });
  }
  if (methode === 'POST' && p === '/api/zugang' && k0) {
    const b = await leseBody(req);
    if (typeof b.name === 'string') { k0.info.name = b.name.slice(0, 100); k0.config.zugang.name = k0.info.name; }
    if (typeof b.passwort === 'string' && b.passwort) { k0.config.zugang.passwort = b.passwort; if (k0.info.speichern) k0.info.passwort = b.passwort; }
    if (b.speichern === false) { k0.config.zugang.passwort = ''; k0.config.zugang.speichern = false; k0.info.passwort = ''; k0.info.speichern = false; }
    else if (typeof b.speichern === 'boolean') {
      k0.config.zugang.speichern = b.speichern; k0.info.speichern = b.speichern;
      if (!b.speichern) { k0.config.zugang.passwort = ''; k0.info.passwort = ''; }
      else if (k0.config.zugang.passwort) k0.info.passwort = k0.config.zugang.passwort;
    }
    k0.sStore.saveConfig(k0.config);
    speichereKontenListe();
    log.info('Zugangsdaten aktualisiert' + (k0.info.speichern ? ' (gespeichert)' : ''));
    return json(res, 200, { ok: true, ...configOffen(k0).zugang });
  }

  /* ===== Bot-Steuerung (aktives/gewähltes Konto) ===== */
  if (methode === 'POST' && p === '/api/bot/starten') { if (k0) botErstellen(k0).starte(); return json(res, 200, { ok: true }); }
  if (methode === 'POST' && p === '/api/bot/stoppen') { if (k0 && k0.bot) k0.bot.stoppe(); return json(res, 200, { ok: true }); }
  if (methode === 'POST' && p === '/api/bot/pause') { if (k0 && k0.bot) k0.bot.pausiere(); return json(res, 200, { ok: true }); }
  if (methode === 'POST' && p === '/api/bot/weiter') { if (k0 && k0.bot) k0.bot.weiter(); return json(res, 200, { ok: true }); }
  if (methode === 'POST' && p === '/api/bot/lauf') {
    if (!k0) return json(res, 400, { fehler: 'Kein Konto — bitte zuerst anmelden' });
    if (!k0.bot) return json(res, 400, { fehler: 'Bot nicht initialisiert — bitte anmelden' });
    const r = await k0.bot.einmal('manuell');
    return json(res, 200, r);
  }

  if (methode === 'GET' && p === '/api/log') {
    const seit = Number(url.searchParams.get('seit') || 0);
    return json(res, 200, { eintraege: log.seit(seit) });
  }

  if (methode === 'GET' && p === '/api/spielerziele' && k0) {
    if (!k0.client.verbunden || !k0.client.zustand?.universum?.systeme) return json(res, 409, { fehler: 'Kein aktueller Spielstand.' });
    return json(res, 200, { konto: k0.id, ziele: spielerziele.liste(k0.client) });
  }
  if (methode === 'GET' && p === '/api/flugbuch' && k0) {
    return json(res, 200, { fluege: k0.flugbuch.hole() });
  }
  if (methode === 'GET' && p === '/api/spielstand') {
    if (!k0) return json(res,200,{leer:true});
    const k = k0;
    const id = k.client.ich && k.client.ich.spielerId;
    const sp = k.client.zustand && id ? k.client.zustand.spieler[id] : null;
    if (!sp) return json(res, 200, { leer: true });
    const planeten = (sp.planetenReihenfolge || Object.keys(sp.planeten)).map(kk => {
      const pl = sp.planeten[kk];
      if (!pl) return null;
      const e = (() => { try { return apiVon(k).energie(kk); } catch (err) { return null; } })();
      let produktion = null;
      if (url.searchParams.has('imperium')) {
        try { produktion = apiVon(k).stundenProduktion(kk); } catch { /* noch keine Formeln */ }
      }
      return {
        key: kk, name: pl.name, position: pl.position, sysId: pl.sysId,
        resourcen: pl.ressourcen, schiffe: pl.schiffe, gebaeude: pl.gebaeude,
        verteidigung: pl.verteidigung, produktion,
        bauauftrag: pl.bauauftrag || null, energie: e
      };
    }).filter(Boolean);
    return json(res, 200, {
      spielerName: sp.spielerName, klasse: sp.klasse,
      punkte: sp.punkte ? sp.punkte.gesamt : null, credits: sp.credits,
      forschung: sp.forschung, forschungsauftrag: sp.forschungsauftrag || null,
      aktiverPlanet: sp.aktiverPlanet, planeten,
      flotten: (k.client.zustand.flotten || []).filter(f => f.besitzer === id),
      ...(url.searchParams.has('fremd') ? { fremdfluege: fremdfluege(k.client) } : {}),
      bedrohungen: bedrohungenVon(k)
    });
  }
  /* --- Bau-&-Planungs-Daten: Kosten/Fehlende Ressourcen/Zeiten pro Planet --- */
  if (methode === 'GET' && p === '/api/planung' && k0) {
    const k = k0;
    const id = k.client.ich && k.client.ich.spielerId;
    const sp = k.client.zustand && id ? k.client.zustand.spieler[id] : null;
    if (!sp) return json(res, 200, { leer: true });
    try {
      const g = apiVon(k);
      const gb = g.gebaeudeDaten();
      const fo = g.forschungDaten();
      const sd = g.schiffDaten();
      const resVon = pl => { const r = (pl && pl.ressourcen) || {}; return { metall: r.metall || 0, kristall: r.kristall || 0, tritium: r.tritium || 0 }; };
      const fehlenBerechne = (kosten, besitz) => {
        const out = {};
        for (const r of ['metall', 'kristall', 'tritium']) {
          const f = Math.max(0, Math.ceil((kosten[r] || 0) - (besitz[r] || 0)));
          if (f > 0) out[r] = f;
        }
        return out;
      };
      const planeten = (sp.planetenReihenfolge || Object.keys(sp.planeten)).map(pk => {
        const pl = sp.planeten[pk];
        if (!pl) return null;
        const besitz = resVon(pl);
        /* Auto-Bau-Plan dieses Planeten → offene Ketten (Kosten + Zeit bis Zielstufe) */
        const planRaw = (k.config.bauPlan || {})[pk];
        const plane = Array.isArray(planRaw) ? planRaw : (planRaw && planRaw.key ? [planRaw] : []);
        const autoBau = [];
        for (const plan of plane) {
          if (!plan || !plan.key || !gb[plan.key]) continue;
          const von = (pl.gebaeude || {})[plan.key] || 0;
          const bis = Math.min(Math.max(von + 1, Number(plan.bis) || 1), von + 60);
          if (von >= bis) { autoBau.push({ key: plan.key, bis: plan.bis, stufenOffen: 0 }); continue; }
          let kosten = { metall: 0, kristall: 0, tritium: 0 }, zeit = 0;
          for (let l = von; l < bis; l++) {
            try {
              const kk = g.gebaeudeKostenBei(plan.key, pk, l);
              kosten.metall += kk.metall || 0; kosten.kristall += kk.kristall || 0; kosten.tritium += kk.tritium || 0;
              zeit += g.gebaeudeBauzeitBei(plan.key, pk, l) || 0;
            } catch (e) { break; }
          }
          let erstKosten = null;
          try { erstKosten = g.gebaeudeKosten(plan.key, pk); } catch (e) { /* ignore */ }
          autoBau.push({ key: plan.key, bis: plan.bis, stufenOffen: bis - von, kostenGesamt: kosten, zeitGesamt: zeit, erstKosten, fehlenErst: erstKosten ? fehlenBerechne(erstKosten, besitz) : {} });
        }
        const gebaeude = [];
        for (const key in gb) {
          const b = gb[key];
          if (key === 'planetVergroessern') continue;
          if (b.klassenLimit && !b.klassenLimit.includes(sp.klasse)) continue;
          const stufe = (pl.gebaeude || {})[key] || 0;
          const eintrag = { key, name: b.name || key, icon: b.icon || '', stufe, max: b.maxLevel || null };
          if (b.output && b.energie<0) eintrag.energieDanach=g.energieNachBau(pk,key);
          if (b.maxLevel && stufe >= b.maxLevel) { gebaeude.push(eintrag); continue; }
          let gesperrt = null;
          for (const v of b.voraussetzungen || []) {
            if (v.typ === 'forschung' && ((sp.forschung || {})[v.key] || 0) < (v.level || 1)) {
              gesperrt = 'Benötigt ' + ((fo[v.key] && fo[v.key].name) || v.key) + ' Stufe ' + v.level;
            } else if (v.gebaeude && ((pl.gebaeude || {})[v.gebaeude] || 0) < (v.level || 1)) {
              gesperrt = 'Benötigt ' + ((gb[v.gebaeude] && gb[v.gebaeude].name) || v.gebaeude) + ' Stufe ' + v.level;
            }
            if (gesperrt) break;
          }
          if (gesperrt) { eintrag.gesperrt = gesperrt; gebaeude.push(eintrag); continue; }
          let kosten = null, zeit = null;
          try { kosten = g.gebaeudeKosten(key, pk); zeit = g.gebaeudeBauzeit(key, pk); } catch (e) { /* ignore */ }
          if (kosten) { eintrag.kosten = kosten; eintrag.fehlen = fehlenBerechne(kosten, besitz); }
          if (zeit) eintrag.zeit = zeit;
          gebaeude.push(eintrag);
        }
        let e = null;
        try { e = g.energie(pk); } catch (err) { /* ignore */ }
        return { key: pk, name: pl.name, sysId: pl.sysId, position: pl.position, resourcen: besitz, schiffe: pl.schiffe, gebaeude, energie: e, bauauftrag: pl.bauauftrag || null, autoBau };
      }).filter(Boolean);
      /* Forschung: Kosten/Versatz vom aktiven Planeten aus */
      const aktP = sp.planeten[sp.aktiverPlanet] || null;
      const besitzAktiv = resVon(aktP);
      const forschung = [];
      for (const key in fo) {
        const f = fo[key];
        const stufe = (sp.forschung || {})[key] || 0;
        const eintrag = { key, name: f.name || key, icon: f.icon || '', stufe, max: f.maxLevel || null };
        if (!(f.maxLevel && stufe >= f.maxLevel)) {
          try {
            const kosten = g.forschungKosten(key);
            eintrag.kosten = kosten;
            eintrag.fehlen = fehlenBerechne(kosten, besitzAktiv);
            eintrag.zeit = g.forschungBauzeit(key);
          } catch (e) { /* ignore */ }
        }
        forschung.push(eintrag);
      }
      /* Werft: Kosten/Bauzeit pro Schiff + max. bauare Anzahl je Planet */
      const werft = [];
      for (const key in sd) {
        const s = sd[key];
        const eintrag = { key, name: s.name || key, icon: s.icon || '' };
        try {
          eintrag.kosten = g.schiffKosten(key, 1);
          eintrag.zeit = g.schiffBauzeit(key, 1, sp.aktiverPlanet);
        } catch (e) { /* ignore */ }
        werft.push(eintrag);
      }
      const werftMax = {};
      for (const pk of Object.keys(sp.planeten || {})) {
        werftMax[pk] = {};
        for (const key in sd) {
          try { werftMax[pk][key] = g.schiffMaxBaubar(key, pk); } catch (e) { werftMax[pk][key] = null; }
        }
      }
      return json(res, 200, {
        credits: sp.credits, aktiverPlanet: sp.aktiverPlanet,
        forschungsauftrag: sp.forschungsauftrag || null,
        planeten, forschung, werft, werftMax,
        bedrohungen: bedrohungenVon(k)
      });
    } catch (e) { return json(res, 500, { fehler: e.message }); }
  }

  if (methode === 'GET' && p === '/api/katalog' && k0) {
    try {
      const g = apiVon(k0);
      const schiffe = g.schiffDaten();
      const angriffsTypen = new Set(g.angriffsTypen());
      const out = {};
      for (const kk in schiffe) out[kk] = {
        angriffErlaubt: angriffsTypen.has(kk),
        name: schiffe[kk].name || kk,
        geschwindigkeit: schiffe[kk].geschwindigkeit || null,
        kosten: schiffe[kk].kosten || null,
        lastKapazitaet: schiffe[kk].lastKapazitaet || schiffe[kk].ladeKapazitaet || 0
      };
      const gebaeude = {};
      const gb = g.gebaeudeDaten();
      for (const kk in gb) gebaeude[kk] = { name: gb[kk].name || kk, icon: gb[kk].icon || '' };
      const forschung = {};
      const fo = g.forschungDaten();
      for (const kk in fo) forschung[kk] = { name: fo[kk].name || kk, icon: fo[kk].icon || '' };
      const verteidigung = {};
      const vd = g.verteidigungDaten();
      for (const kk in vd) verteidigung[kk] = { name: vd[kk].name || kk, icon: vd[kk].icon || '' };
      let posten = null;
      try { posten = g.postenDaten(); } catch (e) { /* offline */ }
      return json(res, 200, { schiffe: out, gebaeude, forschung, verteidigung, posten, kampfFelder: kampfConfig.felder });
    } catch (e) { return json(res, 500, { fehler: e.message }); }
  }

  /* --- Automatische Flottenstärke-Empfehlung --- */
  if (methode === 'POST' && p === '/api/simulieren/empfehlung' && k0) {
    const k = k0;
    try {
      const b = await leseBody(req);
      const g = apiVon(k);
      const sp = k.client.zustand?.spieler?.[k.client.ich?.spielerId];
      const planetKey = b.planetKey || sp?.aktiverPlanet;
      if (!k.client.verbunden || !sp?.planeten || !Object.hasOwn(sp.planeten, planetKey)) {
        return json(res, 400, { fehler: 'Kein aktueller Bestand – bitte verbinden und eigenen Startplaneten wählen.' });
      }
      const planet = sp.planeten[planetKey];
      let verteidiger = b.verteidiger, dist = null, fehlt = [];
      if (b.ausBerichtId && !verteidiger) {
        const liste = k.berichte.hole('spionage', 200);
        const msg = liste.find(x => x.id === b.ausBerichtId);
        if (!msg) return json(res, 404, { fehler: 'Bericht nicht gefunden' });
        verteidiger = g.ausSpionage(msg);
        fehlt = Object.keys(verteidiger.fehlt || {}).filter(key => verteidiger.fehlt[key]);
        if (msg.zielSys && msg.zielPos) dist = g.dist(planetKey, msg.zielSys, msg.zielPos);
      }
      if (!verteidiger) return json(res, 400, { fehler: 'verteidiger oder ausBerichtId erforderlich' });
      const f = sp.forschung || {};
      const tech = { waffen: f.waffensystem || 0, schild: f.schildsysteme || 0, panzerung: f.materialforschung || 0 };
      if (k.simuliert) return json(res, 409, { fehler: 'Flottenberechnung läuft bereits.' });
      k.simuliert = true;
      try {
        const r = await flottenEmpfehlung(g, { verteidiger, tech, krieger: sp.klasse === 'krieger',
          planet, dist: Number.isFinite(dist) ? dist : null, durchlaeufe: b.durchlaeufe });
        const aktuell = k.client.zustand?.spieler?.[k.client.ich?.spielerId]?.planeten?.[planetKey];
        if (r.ok && (!k.client.verbunden || !aktuell ||
            Object.entries(r.schiffe).some(([key, n]) => n > (aktuell.schiffe?.[key] || 0)) ||
            r.flug?.tritium > (aktuell.ressourcen?.tritium || 0))) {
          return json(res, 409, { fehler: 'Bestand hat sich geändert. Bitte neu berechnen.' });
        }
        if (r.ok && fehlt.length) {
          r.sicher = false;
          r.hinweis = 'Unvollständige Spionage – als 0 angenommen: ' + fehlt.join(', ');
        }
        return json(res, 200, { ...r, planetKey, planetName: planet.name });
      } finally { k.simuliert = false; }
    } catch (e) { return json(res, 500, { fehler: e.message }); }
  }

  if (methode === 'GET' && p === '/api/berichte' && k0) {
    const typ = url.searchParams.get('typ') || null;
    const limit = Math.min(200, Number(url.searchParams.get('limit') || 60));
    const ids = typ ? k0.berichte.hole(typ, Infinity).map(b => b.id) : undefined;
    return json(res, 200, { konto: k0.id, ids, berichte: k0.berichte.hole(typ, limit) });
  }

  if (methode === 'POST' && p === '/api/berichte/loeschen' && k0) {
    const { konto, typ, ids } = await leseBody(req);
    if (konto !== k0.id || url.searchParams.get('konto') !== konto) {
      return json(res, 409, { fehler: 'Konto gewechselt – bitte Berichte neu laden.' });
    }
    if (!['kampf', 'spionage'].includes(typ) || !Array.isArray(ids) || !ids.length || ids.length > 400) {
      return json(res, 400, { fehler: 'Ungültige Berichtsauswahl.' });
    }
    const aktiv = raid.lade().filter(r => r.konto === konto && r.status === 'aktiv' && r.ablauf === 'spionage');
    const belegt = b => typ === 'spionage' && aktiv.some(r =>
      (r.phase === 'siegcheck' && r.spionageBerichtId === b.id) ||
      (r.phase === 'bericht' && r.zielSys === b.zielSys && r.zielPos === b.zielPos &&
        (b.zeit || b.gespeichert || 0) >= (r.sondenGesendetAm || 0) - 120000));
    return json(res, 200, k0.berichte.loesche(typ, ids, belegt));
  }

  if (methode === 'POST' && p === '/api/simulieren' && k0) {
    const k = k0;
    const b = await leseBody(req);
    let berichtId = b.ausBerichtId || (b.eingabe && b.eingabe.ausBerichtId) || null;
    let angreifer = (b.eingabe && b.eingabe.angreifer) || b.angreifer || null;
    let eingabe = b.eingabe;
    if (berichtId) {
      const liste = k.berichte.hole('spionage', 200);
      const msg = liste.find(x => x.id === berichtId);
      if (!msg) return json(res, 404, { fehler: 'Bericht nicht gefunden' });
      const v = apiVon(k).ausSpionage({ typ: 'spionage', zielBesitzer: msg.zielBesitzer, bericht: msg.bericht });
      eingabe = {
        verteidiger: { schiffe: v.schiffe, verteidigung: v.verteidigung, tech: v.tech || { waffen: 0, schild: 0, panzerung: 0 }, krieger: !!v.krieger, ressourcen: v.ressourcen },
        angreifer: angreifer || { schiffe: {}, tech: b.eigeneTech || null, krieger: true }
      };
      if (angreifer) eingabe.angreifer = angreifer;
    }
    if (!eingabe || !eingabe.angreifer) return json(res, 400, { fehler: 'eingabe.angreifer erforderlich' });
    if (eingabe.angreifer.tech === null || eingabe.angreifer.tech === undefined) {
      const id = k.client.ich && k.client.ich.spielerId;
      const sp = id && k.client.zustand ? k.client.zustand.spieler[id] : null;
      const f = (sp && sp.forschung) || {};
      eingabe.angreifer.tech = { waffen: f.waffensystem || 0, schild: f.schildsysteme || 0, panzerung: f.materialforschung || 0 };
      eingabe.angreifer.krieger = sp ? sp.klasse === 'krieger' : true;
    }
    try {
      const ergebnis = apiVon(k).simulieren(eingabe, b.durchlaeufe || 50);
      return json(res, 200, ergebnis);
    } catch (e) { return json(res, 500, { fehler: 'Simulation fehlgeschlagen: ' + e.message }); }
  }

  /* --- Raids (je Konto) --- */
  if (p === '/api/raid' && methode === 'GET' && k0) {
    const raids = raid.lade()
      .filter(r => (r.konto || null) === k0.id && r.status!=='fertig')
      .map(r => {
        /* Zeitplan-Info: nächster Start + ob der Raid ins aktuelle Fenster passt */
        let zeitplanInfo = { passt: null };
        try {
          const api = apiVon(k0);
          const chk = raid.zeitplanerPasst(r, api, k0.config);
          zeitplanInfo = {
            passt: chk.ok, grund: chk.grund || null, warten: !!chk.warten,
            wartenBis: chk.wartenBis || null,
            label: raid.zeitplanLabel(r)
          };
        } catch (e) { zeitplanInfo = { passt: null, grund: null, fehler: e.message }; }
        return { ...r, zeitplanInfo };
      });
    return json(res, 200, { raids });
  }
  if (p === '/api/raid' && methode === 'POST' && k0) {
    const b = await leseBody(req);
    try {
      const r = await raid.erstelle(b, apiVon(k0), k0.id);
      return json(res, 200, { ok: true, raid: r });
    } catch (e) { return json(res, 400, { fehler: e.message }); }
  }
  const raidMatch = p.match(/^\/api\/raid\/([\w]+)\/?(.*)$/);
  if (raidMatch) {
    const id = raidMatch[1], sub = raidMatch[2];
    if (!k0 || raid.hole(id)?.konto!==k0.id) return json(res,404,{fehler:'Raid nicht gefunden'});
    if (sub === 'starten' && methode === 'POST' && k0) {
      try { return json(res, 200, { ok: true, raid: raid.starte(id, apiVon(k0)) }); }
      catch (e) { return json(res, 400, { fehler: e.message }); }
    }
    if (sub === 'stopp' && methode === 'POST' && k0) {
      const p = raid.stoppe(id);
      return p ? json(res, 200, { ok: true, raid: p }) : json(res, 404, { fehler: 'nicht gefunden' });
    }
    if (sub === '' && methode === 'DELETE') {
      return raid.loesche(id) ? json(res, 200, { ok: true }) : json(res, 400, { fehler: 'Nicht löschbar (läuft vielleicht?)' });
    }
    if (sub === '' && methode === 'POST' && k0) {
      const b = await leseBody(req);
      const r = raid.aktualisiere(id, b);
      return r ? json(res, 200, { ok: true, raid: r }) : json(res, 404, { fehler: 'nicht gefunden' });
    }
  }
  /* --- Angriffsplan: explizit geplante Angriffsziele (Zeitplaner-gekoppelt) --- */
  if (p === '/api/angriffsplan' && methode === 'GET' && k0) {
    return json(res, 200, { eintraege: angriffsplan.liste(k0.id) });
  }
  if (p === '/api/angriffsplan' && methode === 'POST' && k0) {
    const b = await leseBody(req);
    try { return json(res, 200, { ok: true, eintrag: angriffsplan.erstelle(b, k0.id) }); }
    catch (e) { return json(res, 400, { fehler: e.message }); }
  }
  const apMatch = p.match(/^\/api\/angriffsplan\/([\w]+)$/);
  if (apMatch) {
    if (!k0 || angriffsplan.hole(apMatch[1])?.konto !== k0.id) return json(res, 404, { fehler: 'Plan nicht gefunden' });
    if (methode === 'DELETE' && k0) {
      return angriffsplan.loesche(apMatch[1]) ? json(res, 200, { ok: true }) : json(res, 404, { fehler: 'nicht gefunden' });
    }
    if (methode === 'POST' && k0) {
      const b = await leseBody(req);
      const e = angriffsplan.aktualisiere(apMatch[1], b);
      return e ? json(res, 200, { ok: true, eintrag: e }) : json(res, 404, { fehler: 'nicht gefunden' });
    }
  }
  /* --- Warteschlangen (Forschung / Gebäude / Schiffe) je Konto --- */
  if (p === '/api/warteschlange' && methode === 'GET' && k0) {
    const w = (k0.bot && k0.bot.state.warteschlange) || { forschung: [], gebaeude: {}, schiffe: {} };
    return json(res, 200, w);
  }
  if (p === '/api/warteschlange' && methode === 'POST' && k0) {
    const k = k0;
    const b = await leseBody(req);
    const bo = botErstellen(k);
    const w = bo.state.warteschlange || (bo.state.warteschlange = { forschung: [], gebaeude: {}, schiffe: {} });
    const g = (() => { try { return apiVon(k); } catch (e) { return null; } })();
    const gbKeys = g ? Object.keys(g.gebaeudeDaten()) : null;
    const foKeys = g ? Object.keys(g.forschungDaten()) : null;
    const shKeys = g ? Object.keys(g.schiffDaten()) : null;
    const vtKeys = g ? Object.keys(g.verteidigungDaten()) : null;
    const id = k.client.ich && k.client.ich.spielerId;
    const sp = id && k.client.zustand ? k.client.zustand.spieler[id] : null;
    const planetKeys = sp ? Object.keys(sp.planeten || {}) : null;

    if (Array.isArray(b.forschung)) {
      for (const kk of b.forschung) {
        if (foKeys && !foKeys.includes(kk)) return json(res, 400, { fehler: 'Unbekannte Forschung: ' + kk });
      }
      w.forschung = b.forschung.slice(0, 30);
    }
    if (b.gebaeude && typeof b.gebaeude === 'object') {
      const neu = {};
      for (const pk in b.gebaeude) {
        if (planetKeys && !planetKeys.includes(pk)) return json(res, 400, { fehler: 'Unbekannter Planet: ' + pk });
        const listen = (b.gebaeude[pk] || []).slice(0, 30);
        for (const kk of listen) {
          if (gbKeys && !gbKeys.includes(kk)) return json(res, 400, { fehler: 'Unbekanntes Gebäude: ' + kk });
        }
        neu[pk] = listen;
      }
      w.gebaeude = neu;
    }
    if (b.schiffe && typeof b.schiffe === 'object') {
      const neu = {};
      for (const pk in b.schiffe) {
        if (planetKeys && !planetKeys.includes(pk)) return json(res, 400, { fehler: 'Unbekannter Planet: ' + pk });
        const auftraege = (b.schiffe[pk] || []).slice(0, 30);
        for (const a of auftraege) {
          if (!a || !a.key || !(shKeys ? shKeys.includes(a.key) : true)) return json(res, 400, { fehler: 'Unbekanntes Schiff: ' + ((a && a.key) || '?') });
          const menge = Math.max(1, Math.min(9999, Number(a.menge) || 1));
          neu[pk] = (neu[pk] || []).concat([{ key: a.key, menge }]);
        }
      }
      w.schiffe = neu;
    }
    if (b.verteidigung && typeof b.verteidigung === 'object') {
      const neu = {};
      for (const pk in b.verteidigung) {
        if (planetKeys && !planetKeys.includes(pk)) return json(res, 400, { fehler: 'Unbekannter Planet: ' + pk });
        const auftraege = (b.verteidigung[pk] || []).slice(0, 30);
        for (const a of auftraege) {
          if (!a || !a.key || !(vtKeys ? vtKeys.includes(a.key) : true)) return json(res, 400, { fehler: 'Unbekannte Verteidigung: ' + ((a && a.key) || '?') });
          const menge = Math.max(1, Math.min(99999, Number(a.menge) || 1));
          neu[pk] = (neu[pk] || []).concat([{ key: a.key, menge }]);
        }
      }
      w.verteidigung = neu;
    }
    k.sStore.saveBotState(bo.state);
    log.info('Warteschlange aktualisiert (Forschung: ' + w.forschung.length + ')');
    return json(res, 200, { ok: true, warteschlange: w });
  }

  /* --- Manuelle Flottenbefehle (Whitelist erzwingt game-client) --- */
  if (methode === 'POST' && p === '/api/flotte' && k0) {
    const b = await leseBody(req);
    if (!b || !b.typ || !b.daten) return json(res, 400, { fehler: 'typ + daten erforderlich' });
    try {
      const r = await k0.client.befehl(b.typ, b.daten);
      return json(res, 200, r);
    } catch (e) { return json(res, 400, { fehler: e.message }); }
  }

  /* --- Schnellaktionen --- */
  if (k0) {
    const k = k0;
    async function _wechsleUndFuehre(planetKey, typ, daten) {
      if (!k.client.verbunden) return { ok: false, grund: 'Nicht verbunden' };
      if (!k.client.ich || !k.client.zustand) return { ok: false, grund: 'Kein Spielstand' };
      const id = k.client.ich.spielerId;
      const sp = k.client.zustand.spieler[id];
      if (!sp) return { ok: false, grund: 'Spielerdaten fehlen' };
      if (planetKey && sp.planeten[planetKey]) {
        const w = await k.client.befehl('planetWechseln', { planet: planetKey });
        if (!w || w.ok !== true) return w || { ok: false, grund: 'Planetwechsel fehlgeschlagen' };
        await new Promise(r => setTimeout(r, 400));
      }
      return k.client.befehl(typ, daten);
    }

    if (methode === 'POST' && p === '/api/aktion/sammel-saveflug') {
      const b = await leseBody(req);
      const minuten = Number(b.minuten);
      if (!Number.isInteger(minuten) || minuten < 60 || minuten > 2880 || minuten % 10 !== 0) {
        return json(res, 400, { fehler: '60 bis 2880 Minuten in 10-Minuten-Schritten angeben.' });
      }
      if (k.sammelt || k.bot?._eigeneFlotten().some(f=>f.sammel) || k.client.sammelBis>Date.now() || k.client.nachtAnfrage>Date.now())
        return json(res,409,{fehler:'Sammel-Saveflug bereits aktiv oder angefordert.'});
      k.sammelt=true;
      k.client.sammelBis=Date.now()+30000;
      try {
        const r = await k.client.befehl('sammelsaveflug', { minuten });
        return json(res, 200, r);
      } catch (e) { return json(res, 400, { fehler: e.message }); }
      finally { k.sammelt=false; }
    }

    if (methode === 'POST' && p === '/api/aktion/spionage') {
      const b = await leseBody(req);
      const sonden = Math.max(1, Math.min(9999, Number(b.sonden) || 3));
      try {
        let zielSys = b.zielSys, zielPos = Number(b.zielPos) || 4;
        if (!zielSys) {
          const z = k.client.zustand;
          const id2 = k.client.ich && k.client.ich.spielerId;
          const sp2 = z && z.spieler ? z.spieler[id2] : null;
          if (!sp2 || !z.universum) return json(res, 400, { fehler: 'Kein Spielstand' });
          let bester = null, besteDist = null;
          for (const pk in sp2.planeten) {
            for (const sysKey in z.universum.systeme) {
              const posObj = z.universum.systeme[sysKey].planeten || {};
              const t = posObj[zielPos];
              if (!t || t.besitzer !== 'npc') continue;
              const d = apiVon(k).dist(pk, sysKey, zielPos);
              if (d != null && (besteDist == null || d < besteDist)) { bester = sysKey; besteDist = d; }
            }
          }
          if (!bester) return json(res, 400, { fehler: 'Kein NPC-Ziel gefunden' });
          zielSys = bester;
        }
        const r = await _wechsleUndFuehre(b.startPlanet, 'spionage', { zielSys, zielPos, sonden });
        return json(res, 200, r);
      } catch (e) { return json(res, 400, { fehler: e.message }); }
    }

    /* Schnellaktion NPC-Raid: genau 10× Mittlerer Frachter (grosser_frachter) vom
       gewählten EIGENEN Planeten → nächster NPC-Planet auf Position 4.
       Manuelle Aktion — bewusst OHNE Flottenplatz-/Zeitfenster-Gating. */
    if (methode === 'POST' && p === '/api/aktion/npc-raid') {
      const b = await leseBody(req);
      const startPlanet = String(b.startPlanet || '').trim();
      if (!/^sys_\d+_\d+:\d{1,2}$/.test(startPlanet)) return json(res, 400, { fehler: 'startPlanet erforderlich (eigener Planet, z. B. sys_X_Y:Position)' });
      try {
        const z = k.client.zustand;
        const id2 = k.client.ich && k.client.ich.spielerId;
        const sp2 = z && z.spieler ? z.spieler[id2] : null;
        if (!sp2 || !z.universum) return json(res, 400, { fehler: 'Kein Spielstand' });
        if (sp2.punkte?.gesamt >= 35000) return json(res, 400, { fehler: 'NPC-Angriffe sind ab 35.000 Punkten gesperrt.' });
        if (!sp2.planeten[startPlanet]) return json(res, 400, { fehler: 'Startplanet gehört nicht dir' });
        const planet = sp2.planeten[startPlanet];
        const schiffe = { grosser_frachter: 10 };
        const vorhanden = ((planet.schiffe || {}).grosser_frachter) || 0;
        if (vorhanden < 10) return json(res, 400, { fehler: 'Nicht genug Mittlere Frachter am Startplaneten (' + vorhanden + '/10)' });
        let bester = null, besteDist = null;
        for (const sysKey in z.universum.systeme) {
          const t = z.universum.systeme[sysKey].planeten['4'];
          if (!t || t.besitzer !== 'npc') continue;
          const d = apiVon(k).dist(startPlanet, sysKey, 4);
          if (d != null && (besteDist == null || d < besteDist)) { bester = sysKey; besteDist = d; }
        }
        if (!bester) return json(res, 400, { fehler: 'Kein NPC-Ziel (Position 4) gefunden' });
        const r = await _wechsleUndFuehre(startPlanet, 'angriff', { schiffe, zielSys: bester, zielPos: 4 });
        return json(res, 200, r);
      } catch (e) { return json(res, 400, { fehler: e.message }); }
    }

    if (methode === 'POST' && p === '/api/aktion/kolonisation') {
      const b = await leseBody(req);
      if (!b.zielSys || !b.zielPos) return json(res, 400, { fehler: 'zielSys + zielPos erforderlich' });
      const daten = { zielSys: b.zielSys, zielPos: b.zielPos };
      if (b.fracht && typeof b.fracht === 'object') daten.fracht = b.fracht;
      try {
        const r = await _wechsleUndFuehre(b.startPlanet, 'kolonisieren', daten);
        return json(res, 200, r);
      } catch (e) { return json(res, 400, { fehler: e.message }); }
    }
  }

  /* --- Universum-Scanner: ganzes Universum auf Befehl scannen, Spieler + Planeten + Trümmerfelder speichern --- */
  if (methode === 'POST' && p === '/api/universum/scan' && k0) {
    const k = k0;
    const z = k.client.zustand;
    const id = k.client.ich && k.client.ich.spielerId;
    if (!z || !z.universum || !z.universum.systeme) return json(res, 400, { fehler: 'Kein Universum-Datenstand — bitte erst verbinden' });
    try {
      const sysMap = z.universum.systeme;
      const spielerMap = {};   /* besitzer → { besitzer, name, punkte?, planeten: [] } */
      let npcAnzahl = 0, leerAnzahl = 0, planetGesamt = 0;
      for (const sysKey in sysMap) {
        const sys = sysMap[sysKey];
        const posObj = sys.planeten || {};
        for (const pos in posObj) {
          const pl = posObj[pos];
          planetGesamt++;
          const b = pl && pl.besitzer;
          if (!b) { leerAnzahl++; continue; }
          if (b === 'npc') { npcAnzahl++; continue; }
          if (!spielerMap[b]) {
            spielerMap[b] = { besitzer: b, name: b, ki: String(b).startsWith('ki:'), punkte: null, planeten: [] };
          }
          const tf = (z.universum.truemmerfelder || {})[sysKey + ':' + pos] || null;
          spielerMap[b].planeten.push({
            sysKey, pos: Number(pos),
            name: pl.name || null,
            typ: pl.typ || null,
            besitzer: b,
            truemmerfeld: tf ? { metall: tf.metall || 0, kristall: tf.kristall || 0 } : null
          });
        }
      }
      /* Namen bekannter Spieler ergänzen (eigener Spieler + im Zustand gesehene
         + dauerhaft gecachte Namen aus 'voll'-Nachrichten) */
      const namen = k.client.spielerNamen || {};
      const nameVon = bid => (z.spieler[bid] && z.spieler[bid].spielerName) || namen[bid] || null;
      for (const bid in spielerMap) {
        const n = nameVon(bid);
        if (n) spielerMap[bid].name = n;
      }
      const spSelbst = id ? (z.spieler[id] || null) : null;
      if (spSelbst && spielerMap[id] && spSelbst.spielerName) spielerMap[id].name = spSelbst.spielerName;
      const truemmerfelder = {};
      for (const tfKey in z.universum.truemmerfelder || {}) {
        const tf = z.universum.truemmerfelder[tfKey];
        if ((tf.metall || 0) > 0 || (tf.kristall || 0) > 0) truemmerfelder[tfKey] = { metall: tf.metall || 0, kristall: tf.kristall || 0 };
      }
      const ergebnis = {
        zeit: Date.now(),
        npcSysteme:Object.entries(sysMap).filter(([,s])=>s.planeten?.[4]?.besitzer==='npc').map(([key])=>key),
        eigeneId: id || null,
        systeme: Object.keys(sysMap).length,
        planetenGesamt: planetGesamt,
        npcPlaneten: npcAnzahl,
        unbewohntePlaneten: leerAnzahl,
        spieler: Object.values(spielerMap).sort((a, b) => b.planeten.length - a.planeten.length),
        truemmerfelder
      };
      /* dauerhaft speichern ( neben der exe ) */
      try {
        const file = path.join(k.sStore.pfade.dir, 'universum-scan.json');
        fs.writeFileSync(file, JSON.stringify(ergebnis), 'utf8');
      } catch (e) { /* egal */ }
      log.info('Universum-Scan: ' + ergebnis.spieler.length + ' Spieler, ' + planetGesamt + ' Planeten, ' + Object.keys(truemmerfelder).length + ' Trümmerfelder');
      return json(res, 200, { ok: true, ...ergebnis });
    } catch (e) { return json(res, 500, { fehler: e.message }); }
  }
  if (methode === 'GET' && p === '/api/universum/scan' && k0) {
    /* gespeicherten Scan anzeigen (falls vorhanden) */
    try {
      let file = path.join(k0.sStore.pfade.dir, 'universum-scan.json');
      if (!fs.existsSync(file)) file = path.join(process.pkg ? path.dirname(process.execPath) : __dirname, 'universum-scan.json');
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!d.eigeneId || d.eigeneId !== (k0.client.ich?.spielerId || k0.info.spielerId)) return json(res, 200, { ok: false, gespeichert: false });
      return json(res, 200, { ok: true, gespeichert: true, ...d });
    } catch (e) { return json(res, 200, { ok: false, gespeichert: false }); }
  }

  /* --- Update: Spieldaten frisch laden + Sandbox neu aufbauen --- */
  if (methode === 'GET' && p === '/api/update/status') {
    return json(res, 200, gameData.updateStatus());
  }
  if (methode === 'POST' && p === '/api/update') {
    try {
      const r = await gameData.updateDaten();
      log.info('Spieldaten aktualisiert: ' + r.geladen + ' geladen' +
        (r.fehlgeschlagen.length ? ', ' + r.fehlgeschlagen.length + ' fehlgeschlagen (offline)' : ''));
      return json(res, 200, { ok: true, ...r });
    } catch (e) {
      log.fehler('Spieldaten-Update fehlgeschlagen: ' + e.message);
      return json(res, 400, { ok: false, fehler: e.message });
    }
  }

  if (methode === 'GET' && p === '/api/minenstatus' && k0) {
    try {
      const id = k0.client.ich && k0.client.ich.spielerId;
      const sp = id && k0.client.zustand ? k0.client.zustand.spieler[id] : null;
      if (!sp) return json(res, 200, { planeten: [] });
      const g = apiVon(k0);
      const planeten = [];
      for (const pk in sp.planeten) {
        try {
          const r = g.minenOptimal(pk);
          if (r) planeten.push({ planetKey: pk, name: sp.planeten[pk].name || pk, ...r });
        } catch (e) { /* ignorieren */ }
      }
      return json(res, 200, { planeten });
    } catch (e) { return json(res, 400, { fehler: e.message }); }
  }

  /* ---------- Selbst-Update (GitHub) ---------- */
  if (p === '/api/bot-update/status' && methode === 'GET') {
    return json(res, 200, await updater.status());
  }
  if (p === '/api/bot-update/auto' && methode === 'POST') {
    const b = await leseBody(req);
    return json(res, 200, Object.assign({ ok: true }, updater.autoSetzt(b.auto)));
  }
  if (p === '/api/bot-update/pruefen' && methode === 'POST') {
    return json(res, 200, Object.assign({ ok: true }, await updater.status()));
  }
  if (p === '/api/bot-update/ausfuehren' && methode === 'POST') {
    try { return json(res, 200, Object.assign({ ok: true }, await updater.ausfuehren())); }
    catch (e) { return json(res, 400, { ok: false, fehler: e.message }); }
  }

  if (methode === 'GET' || methode === 'POST') {
    if (p === '/api/config' && k0) {
      if (methode === 'GET') return json(res, 200, configOffen(k0));
      const b = await leseBody(req);
      const kampfFehler = kampfConfig.pruefe(b, apiVon(k0).angriffsTypen());
      if ((b.kiFrachtMin ?? k0.config.kiFrachtMin)>(b.kiFrachtMax ?? k0.config.kiFrachtMax))
        return json(res,400,{fehler:'Frachterminimum liegt über dem Maximum.'});
      if (['tf','autoRecyceln','recyclerAnzahl','recyclerMaxMinuten'].some(key=>Object.hasOwn(b,key)) &&
          (url.searchParams.get('konto')!==k0.id || !recycling.gueltig({...k0.config,...b},
            k0.client.zustand?.spieler?.[k0.client.ich?.spielerId]?.planeten)))
        return json(res,400,{fehler:'Recycling-Grenzen und eigene Startplaneten prüfen.'});
      if (b.transport !== undefined && !transport.gueltig(b.transport, k0.client.zustand?.spieler?.[k0.client.ich?.spielerId]?.planeten)) {
        return json(res, 400, { fehler: 'Eigene Lieferplaneten und ein separates Ziel wählen. Intervall: 5–10080 Minuten. Mengen und Reserven prüfen.' });
      }
      if (kampfFehler) return json(res, 400, { fehler: kampfFehler });
      if (b.autoFightModus !== undefined && !['npc', 'ki', 'auto', 'spieler'].includes(b.autoFightModus)) {
        return json(res, 400, { fehler: 'Ungültiger Auto-Fight-Modus.' });
      }
      if (b.spielerZiele !== undefined) {
        if (!spielerziele.gueltig(k0.client, b.spielerZiele)) {
          return json(res, 400, { fehler: 'Spielerziel ungültig oder Besitzer gewechselt. Bitte Ziele neu laden.' });
        }
        b.spielerZiele = b.spielerZiele.map(({ key, besitzer }) => ({ key, besitzer }));
      }
      if (b.inaktiveZiele!==undefined) {
        if (url.searchParams.get('konto')!==k0.id || !spielerziele.gueltig(k0.client,b.inaktiveZiele) ||
            !b.inaktiveZiele.every(z=>spielerziele.inaktiv(k0.client,z.key,z.besitzer)))
          return json(res,400,{fehler:'Inaktivität oder Besitzer geändert. Liste neu laden.'});
        b.inaktiveZiele=b.inaktiveZiele.map(({key,besitzer})=>({key,besitzer}));
      }
      if (b.saveVorlaufSekunden !== undefined && (!Number.isInteger(b.saveVorlaufSekunden) ||
          b.saveVorlaufSekunden < 1 || b.saveVorlaufSekunden > 3600)) {
        return json(res, 400, { fehler: 'Startvorlauf: 1 bis 3600 ganze Sekunden eingeben.' });
      }
      if (b.saveRueckrufMinuten !== undefined && (!Number.isInteger(b.saveRueckrufMinuten) ||
          b.saveRueckrufMinuten < 0 || b.saveRueckrufMinuten > 1440)) {
        return json(res, 400, { fehler: 'Rückruf: 0 bis 1440 ganze Minuten eingeben.' });
      }
      if (b.forschungsZiele !== undefined) {
        const ziele = b.forschungsZiele;
        const katalog = apiVon(k0).forschungDaten();
        if (!ziele || typeof ziele !== 'object' || Array.isArray(ziele) ||
            Object.entries(ziele).some(([key, bis]) => !Object.hasOwn(katalog, key) ||
              !Number.isSafeInteger(bis) || bis < 1 || bis > (katalog[key].maxLevel || Infinity))) {
          return json(res, 400, { fehler: 'Ungültige Zielstufe im Forschungsplan.' });
        }
      }
      if (b.modulOptionen !== undefined) {
        const erlaubt = ['bedarf','schutz','station','synchron','farmer','recycling','nachlauf'];
        if (url.searchParams.get('konto')!==k0.id || !b.modulOptionen || typeof b.modulOptionen!=='object' ||
            Object.keys(b.modulOptionen).some(k=>!erlaubt.includes(k))) return json(res,400,{fehler:'Ungültige Moduloptionen.'});
        const neu = { ...k0.config.strategie, ...b.modulOptionen };
        const fehler = strategie.pruefe(neu,k0.client.zustand?.spieler?.[k0.client.ich?.spielerId],apiVon(k0));
        if (fehler) return json(res,400,{fehler});
        k0.config.strategie = neu;
      }
      for (const kk in CONFIG_DEFAULTS) if (!['zugang','strategie','plus'].includes(kk) && b[kk] !== undefined) k0.config[kk] = b[kk];
      k0.sStore.saveConfig(k0.config);
      if (k0.bot) k0.bot.config = Object.assign({}, k0.bot.config, k0.config);
      log.info('Konfiguration aktualisiert');
      return json(res, 200, { ok: true, config: configOffen(k0) });
    }
  }

  return json(res, 404, { fehler: 'Unbekannter API-Pfad' });
}

/* ---------- Server ---------- */
let heimnetz;
function webAnfrage(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname==='/nebula-heimnetz.crt' && heimnetz) {
    if (url.searchParams.has('speichern')) res.setHeader('Content-Disposition','attachment; filename="nebula-heimnetz.crt"');
    res.writeHead(200,{'Content-Type':'application/x-x509-ca-cert','Cache-Control':'no-store'});
    return res.end(heimnetz.ca.raw);
  }
  if (url.pathname.startsWith('/api/')) {
    apiHandler(req, res, url).catch(e => { log.fehler('API: ' + e.message); json(res, 500, { fehler: e.message }); });
  } else {
    statisch(req, res, url);
  }
}
const server = http.createServer(webAnfrage);

/* Alle Schnittstellen (LAN): http://192.168.178.11:8787 bzw. http://127.0.0.1:8787 */
const HOST = process.env.NEBULA_HOST || '0.0.0.0';
/* Zweite Instanz / Port belegt → klare Meldung statt stillem Absturz */
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') log.fehler('Port ' + PORT + ' ist bereits belegt — läuft NEBULA-KOMMANDO schon? Es kann nur eine Instanz geben.');
  else log.fehler('Server-Fehler: ' + (e && e.message));
  process.exit(1);
});
/* Nie spurlos verschwinden: alle ungefangenen Fehler ins Log schreiben */
process.on('uncaughtException', (e) => { log.fehler('Unerwarteter Fehler: ' + ((e && e.stack) || e)); });
process.on('unhandledRejection', (e) => { log.fehler('Unerwartete Fehlerablehnung: ' + ((e && e.message) || e)); });
server.listen(PORT, HOST, async () => {
  log.info('Nebula-Kommando auf http://' + HOST + ':' + PORT + ' (localhost + LAN)');
  try { heimnetz=require('./lib/heimnetz').starten(HOST,webAnfrage,log); }
  catch { log.fehler('Heimnetz-HTTPS konnte nicht eingerichtet werden.'); }
  try {
    await gameData.init();
    log.info('Spieldaten + Kampf-Simulation geladen');
    ladeKonten();
    const liste = Object.values(konten);
    log.info('Konten geladen: ' + liste.length);
    /* Gespeicherte Sitzungen + Zugangsdaten je Konto versuchen (parallel) */
    for (const k of liste) {
      const sess = k.sStore.loadSession();
      if (sess && sess.cookie) {
        try {
          await verbindeKonto(k, sess.cookie, sess.name);
          log.info('Sitzung wiederhergestellt: ' + (k.info.name || sess.name || k.id));
        } catch (e) {
          log.warn('Sitzung abgelaufen (' + (k.info.name || k.id) + ') — bitte neu anmelden: ' + e.message);
          k.sStore.clearSession();
        }
      }
      if (!k.client.verbunden) {
        const pass = k.info.passwort || (k.config.zugang && k.config.zugang.passwort);
        const name = k.info.name || (k.config.zugang && k.config.zugang.name);
        const speichern = k.info.speichern || (k.config.zugang && k.config.zugang.speichern);
        if (speichern && pass && name) {
          try {
            log.info('Auto-Login (' + name + ')…');
            const erg = await anmelden(name, pass);
            await verbindeKonto(k, erg.cookie, name);
            log.info('Auto-Login erfolgreich: ' + name);
          } catch (e) { log.warn('Auto-Login fehlgeschlagen (' + name + '): ' + e.message); }
        }
      }
    }
    /* Nach einem Selbst-Update: Bots, die vorher liefen, automatisch fortsetzen */
    fortsetzeNachUpdate();
  } catch (e) {
    log.fehler('game-data Init fehlgeschlagen: ' + e.message);
  }
});

/* ---------- Auto-Update: alle 30 Min auf neuen GitHub-Build prüfen ---------- */
/* Vor jedem Neustart (Update) merken, welche Bots liefen — danach automatisch fortsetzen */
const BOT_FLAG = path.join(process.pkg ? path.dirname(process.execPath) : __dirname, 'bot-lief.json');
updater.setzeHook(() => {
  try {
    const aktiv = Object.values(konten).filter(k => k.bot && !k.bot.gestoppt && !k.bot.pausiert).map(k => k.id);
    fs.writeFileSync(BOT_FLAG, JSON.stringify(aktiv));
    if (aktiv.length) log.info('📌 Bot-Flag geschrieben: ' + aktiv.join(', ') + ' — wird nach dem Neustart fortgesetzt');
  } catch (e) { /* egal */ }
});
function fortsetzeNachUpdate() {
  try {
    if (!fs.existsSync(BOT_FLAG)) return;
    const ids = JSON.parse(fs.readFileSync(BOT_FLAG, 'utf8'));
    if (!Array.isArray(ids) || !ids.length) { fs.unlinkSync(BOT_FLAG); return; }
    const offen = [];
    for (const id of ids) {
      const k = konten[id];
      if (!k) continue;                                 /* Konto inzwischen gelöscht → verwerfen */
      if (k.client && k.client.verbunden) {
        try { const b=botErstellen(k); if (b.gestoppt) b.starte(); log.info('🔄 Bot nach Update automatisch fortgesetzt: ' + (k.info.name || id)); }
        catch (e) { log.warn('Bot-Fortsetzung fehlgeschlagen (' + id + '): ' + e.message); }
      } else offen.push(id);                            /* noch nicht verbunden — später erneut versuchen */
    }
    if (offen.length) fs.writeFileSync(BOT_FLAG, JSON.stringify(offen));
    else fs.unlinkSync(BOT_FLAG);
  } catch (e) { /* egal */ }
}
async function autoUpdatePruefe() {
  try {
    const s = await updater.status();
    if (s.auto && s.ok && !s.laeuft && !s.aktuell) {
      log.info('🔄 Auto-Update: neuer Build auf GitHub (' + s.remoteSha + ') wird eingespielt');
      await updater.ausfuehren();
    }
  } catch (e) { /* offline o. ä. — beim nächsten Versuch wieder */ }
}
function tfTermine(vorlauf=false) {
  if (!vorlauf) {
    const jetzt=Date.now(), rest=60000-jetzt%60000;
    const naechsteMinute=new Date(jetzt+rest);
    if (rest>15000 && naechsteMinute.getMinutes()===0 && naechsteMinute.getHours()%4===0)
      setTimeout(()=>tfTermine(true),rest-15000);
    setTimeout(tfTermine,rest);
  }
  for (const k of Object.values(konten)) {
    if (k.bot) tfDiscord.tick(k,apiVon(k),Date.now(),Object.values(konten))
      .catch(()=>log.fehler('TF-Rangliste nicht zugestellt.'));
    if (!vorlauf) try {funk.verbinden(k,apiVon(k));funk.beobachten(k,apiVon(k));} catch {log.fehler('Discord-Dienst prüfen.');}
  }
}
tfTermine();
setInterval(() => {
  for (const k of Object.values(konten)) {
    try {
      meldungen.pruefe(k);
      chronik.wartung(k);
      if (k.bot) {
        recycling.alarm(k.bot);
      }
    } catch { log.fehler('Wartung fehlgeschlagen: '+k.id); }
  }
},60000);
setInterval(() => { autoUpdatePruefe().catch(() => {}); }, 30 * 60 * 1000);
setTimeout(() => { autoUpdatePruefe().catch(() => {}); }, 90 * 1000);

process.on('SIGINT', () => {
  log.info('Beende…');
  heimnetz?.aus();
  for (const k of Object.values(konten)) { try { if (k.bot) k.bot.stoppe(true); k.client.stoppe(); } catch (e) { /* egal */ } }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000);
});
