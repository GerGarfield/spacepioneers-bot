/* updater.js — Selbst-Update über GitHub Releases:
   vergleicht den beim Build eingebetteten Commit-SHA (lib/build-info.js) mit dem
   neuesten Release, lädt bei Bedarf die fertige .exe herunter, tauscht sie und
   startet das Programm neu. Läuft auf JEDER Windows-Maschine — ohne Git, ohne
   Node.js. Quelle: https://github.com/GerGarfield/spacepioneers-bot */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn } = require('child_process');
const log = require('./logger');

const REPO = 'GerGarfield/spacepioneers-bot';
const APP_DIR = process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..');
const STATUS_DATEI = path.join(APP_DIR, 'update.json');
const EXE_NAME = 'NEBULA-KOMMANDO.exe';

/* Phasen für die UI */
const PHASEN = { pruefe: '🔍 Prüfe GitHub auf neue Version…', lade: '⬇ Lade neue Version…', swap: '🔄 Starte neu…' };
let lauf = { laeuft: false, phase: null, meldung: '' };

/* Hook, den der Server registriert: wird direkt vor dem Neustart aufgerufen,
   damit dort noch gemerkt werden kann, was gerade läuft (z. B. aktive Bots). */
let hook = null;
function setzeHook(fn) { hook = fn; }

/* ---------- update.json (global: Auto-Flag + letztes Ergebnis) ---------- */
function ladeStatusDatei() {
  try { return JSON.parse(fs.readFileSync(STATUS_DATEI, 'utf8')); } catch (e) { return {}; }
}
function speichereStatusDatei(patch) {
  const s = Object.assign(ladeStatusDatei(), patch);
  try { fs.writeFileSync(STATUS_DATEI, JSON.stringify(s, null, 2)); } catch (e) { /* egal */ }
  return s;
}

/* ---------- Lokaler Stand (beim Build eingebettet) ---------- */
function holeLokalSha() {
  try { return require('./build-info').sha; } catch (e) { return null; }
}

/* ---------- HTTP mit Redirect-Verfolgung ---------- */
function holeUrl(url, opts, depth) {
  return new Promise((resolve, reject) => {
    if ((depth || 0) > 6) return reject(new Error('Zu viele Weiterleitungen'));
    https.get(url, { headers: { 'User-Agent': 'NEBULA-KOMMANDO-Updater', 'Accept': opts && opts.json ? 'application/vnd.github+json' : '*/*' } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        res.resume();
        return resolve(holeUrl(res.headers.location, opts, (depth || 0) + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      if (opts && opts.stream) return resolve(res);
      let daten = '';
      res.on('data', c => daten += c);
      res.on('end', () => { try { resolve(JSON.parse(daten)); } catch (e) { reject(new Error('Antwort keine gültige JSON')); } });
    }).on('error', reject);
  });
}

/* ---------- Neuestes Release ermitteln ---------- */
async function holeLatestRelease() {
  try {
    const r = await holeUrl('https://api.github.com/repos/' + REPO + '/releases/latest', { json: true });
    const asset = (r.assets || []).find(a => a.name === EXE_NAME) || (r.assets || [])[0];
    if (!asset) return { ok: false, fehler: 'Neuestes Release enthält keine .exe' };
    const remoteSha = String(r.tag_name || '').startsWith('build-') ? String(r.tag_name).slice(6) : String(r.tag_name);
    return { ok: true, tag: r.tag_name, name: r.name || r.tag_name, datum: r.published_at, remoteSha, assetUrl: asset.browser_download_url, groesse: asset.size };
  } catch (e) {
    if (/404/.test(e.message)) return { ok: false, fehler: 'Noch kein Release auf GitHub (erster automatischer Build läuft?)' };
    return { ok: false, fehler: 'GitHub nicht erreichbar: ' + e.message };
  }
}

/* ---------- Öffentlicher Stand für UI + Auto-Check ---------- */
async function status() {
  const s = ladeStatusDatei();
  const lokalSha = holeLokalSha();
  const basis = {
    ok: false, repo: REPO, appDir: APP_DIR, lokalSha,
    auto: !!s.auto, letztesErgebnis: s.letztesErgebnis || null,
    laeuft: lauf.laeuft, phase: lauf.phase, phaseLabel: PHASEN[lauf.phase] || null, meldung: lauf.meldung
  };
  if (lauf.laeuft) return Object.assign(basis, { ok: true });
  try {
    const rel = await holeLatestRelease();
    if (!rel.ok) return Object.assign(basis, { fehler: rel.fehler });
    return Object.assign(basis, {
      ok: true, remoteSha: rel.remoteSha, tag: rel.tag, releaseName: rel.name,
      releaseDatum: rel.datum, assetGroesse: rel.groesse,
      aktuell: !!lokalSha && lokalSha === rel.remoteSha
    });
  } catch (e) {
    return Object.assign(basis, { fehler: e.message });
  }
}

/* ---------- Auto-Flag ---------- */
function autoSetzt(bool) {
  speichereStatusDatei({ auto: !!bool });
  log.info('Auto-Update ' + (bool ? 'EIN' : 'AUS'));
  return { auto: !!bool };
}

/* ---------- Update: prüfen → laden → tauschen → neu starten ---------- */
async function ausfuehren() {
  if (lauf.laeuft) throw new Error('Update läuft bereits');
  const lokalSha = holeLokalSha();
  lauf = { laeuft: true, phase: 'pruefe', meldung: '' };
  try {
    const rel = await holeLatestRelease();
    if (!rel.ok) throw new Error(rel.fehler);
    if (lokalSha && lokalSha === rel.remoteSha) {
      speichereStatusDatei({ auto: ladeStatusDatei().auto, letztesErgebnis: { zeit: Date.now(), ok: true, meldung: 'Bereits aktuell (' + rel.remoteSha + ')' } });
      return { gestartet: false, meldung: 'Bereits aktuell (' + rel.remoteSha + ')' };
    }
    /* Neue .exe laden */
    lauf.phase = 'lade';
    lauf.meldung = 'Lade ' + (rel.groesse ? Math.round(rel.groesse / 1048576) + ' MB' : '…') + ' (' + rel.remoteSha + ')…';
    const ziel = path.join(APP_DIR, EXE_NAME + '.neu');
    await new Promise((resolve, reject) => {
      holeUrl(rel.assetUrl, { stream: true }).then(res => {
        const ws = fs.createWriteStream(ziel);
        res.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
      }).catch(reject);
    });
    const st = fs.statSync(ziel);
    if (st.size < 5 * 1024 * 1024) {
      try { fs.unlinkSync(ziel); } catch (e) { /* egal */ }
      throw new Error('Download zu klein (' + st.size + ' Bytes) — abgebrochen');
    }
    /* Tauschen + Neustart: Bat wartet, bis dieser Prozess endet, tauscht die Exe
       und startet sie neu. Danach beenden wir hier sauber. */
    lauf.phase = 'swap';
    lauf.meldung = 'Neustart in wenigen Sekunden…';
    /* Sicherheits-Backup der alten Exe: startet die neue Version nicht,
       rollt die Bat automatisch auf diese Datei zurück. */
    let backupOk = false;
    try {
      const quell = process.pkg ? process.execPath : path.join(APP_DIR, EXE_NAME);
      if (fs.existsSync(quell)) {
        fs.copyFileSync(quell, path.join(APP_DIR, EXE_NAME + '.alt'));
        backupOk = true;
      }
    } catch (e) { /* kein Backup möglich — Update läuft trotzdem */ }
    const swapDatei = path.join(APP_DIR, '_update-swap-' + Date.now() + '.bat');
    /* WICHTIG: keine Pipes (tasklist|find) — find.exe kann sich unter Windows
       mit versteckter Konsole aufhängen. Stattdessen: move scheitert solang die
       alte Exe noch läuft (Dateisperre) → Retry-Schleife, max. ~3 Minuten.
       Danach: Health-Check per HTTP; keine Antwort → Rollback auf die .alt. */
    const rollback = backupOk
      ? '>>"_update-fehler.log" echo %DATE% %TIME% Neue Version antwortete nicht — Rollback\r\n' +
        'move /y "' + EXE_NAME + '.alt" "' + EXE_NAME + '" >nul 2>&1\r\n' +
        'start "" "' + EXE_NAME + '"\r\n'
      : '';
    fs.writeFileSync(swapDatei,
      '@echo off\r\n' +
      'cd /d "' + APP_DIR + '"\r\n' +
      'set /a VERSUCH=0\r\n' +
      ':warten\r\n' +
      'ping -n 3 127.0.0.1 >nul\r\n' +
      'move /y "' + EXE_NAME + '.neu" "' + EXE_NAME + '" >nul 2>&1\r\n' +
      'if not errorlevel 1 goto swap-ok\r\n' +
      'set /a VERSUCH+=1\r\n' +
      'if %VERSUCH% lss 60 goto warten\r\n' +
      '>>"_update-fehler.log" echo %DATE% %TIME% Update-Swap fehlgeschlagen: altes Programm lief noch?\r\n' +
      'exit /b 1\r\n' +
      ':swap-ok\r\n' +
      'start "" "' + EXE_NAME + '"\r\n' +
      'set /a PRUEFEN=0\r\n' +
      ':pruefe\r\n' +
      'ping -n 4 127.0.0.1 >nul\r\n' +
      'curl -s -m 3 -o nul http://127.0.0.1:8787/api/status >nul 2>&1\r\n' +
      'if not errorlevel 1 goto gesund\r\n' +
      'set /a PRUEFEN+=1\r\n' +
      'if %PRUEFEN% lss 15 goto pruefe\r\n' +
      rollback +
      'del "%~f0"\r\n' +
      'exit /b 1\r\n' +
      ':gesund\r\n' +
      'del "' + EXE_NAME + '.alt" >nul 2>&1\r\n' +
      'del "%~f0"\r\n', 'utf8');
    const kind = spawn('cmd.exe', ['/c', swapDatei], { cwd: APP_DIR, detached: true, stdio: 'ignore', windowsHide: true });
    kind.unref();
    /* Dem Server die letzte Chance geben, den aktuellen Zustand zu sichern
       (z. B. welche Bots liefen → nach dem Neustart automatisch fortsetzen) */
    try { if (hook) hook(); } catch (e) { /* egal */ }
    speichereStatusDatei({ auto: ladeStatusDatei().auto, letztesErgebnis: { zeit: Date.now(), ok: true, meldung: 'Update ' + rel.remoteSha + ' geladen — startet neu' } });
    log.aktion('✅ Update auf Build ' + rel.remoteSha + ' geladen — Neustart in wenigen Sekunden');
    setTimeout(() => process.exit(0), 800);
    return { gestartet: true, meldung: 'Update auf ' + rel.remoteSha + ' läuft — Programm startet gleich neu' };
  } catch (e) {
    speichereStatusDatei({ auto: ladeStatusDatei().auto, letztesErgebnis: { zeit: Date.now(), ok: false, meldung: e.message } });
    log.fehler('🔄 Update fehlgeschlagen: ' + e.message);
    throw e;
  } finally {
    lauf = { laeuft: false, phase: null, meldung: '' };
  }
}

module.exports = { REPO, APP_DIR, status, autoSetzt, ausfuehren, setzeHook };