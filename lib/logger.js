/* logger.js — Ringpuffer für die Web-UI + simple Datei-Logs.
   Sicherheitsregel: niemals Passwörter oder Cookies loggen. */
const fs = require('fs');
const path = require('path');

const LOG_FILE = path.join(process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'bot.log');
const MAX_RING = 300;
const MAX_DATEI_BYTES = 512 * 1024;

const ring = [];
let seq = 0;

function rotateIfNeeded() {
  try {
    const st = fs.statSync(LOG_FILE);
    if (st.size > MAX_DATEI_BYTES) {
      const alt = LOG_FILE.replace(/\.log$/, '-' + Date.now() + '.log');
      fs.renameSync(LOG_FILE, alt);
    }
  } catch (e) { /* Datei existiert nicht → egal */ }
}

const KONSOLE = { info: 'ℹ', warn: '⚠', fehler: '✖', aktion: '▶' };

function push(level, msg) {
  const eintrag = { id: ++seq, zeit: Date.now(), level, msg: String(msg) };
  ring.push(eintrag);
  if (ring.length > MAX_RING) ring.shift();
  /* Konsole/CMD-Fenster: Aktionen live anzeigen */
  try {
    const zeit = new Date(eintrag.zeit).toLocaleTimeString('de-DE');
    console.log('[' + zeit + '] ' + (KONSOLE[level] || '·') + ' ' + eintrag.msg);
  } catch (e) { /* egal */ }
  try {
    rotateIfNeeded();
    fs.appendFileSync(LOG_FILE, new Date(eintrag.zeit).toISOString() + ' [' + level + '] ' + eintrag.msg + '\n');
  } catch (e) { /* Logging darf nie den Bot stoppen */ }
  return eintrag;
}

module.exports = {
  info: m => push('info', m),
  warn: m => push('warn', m),
  fehler: m => push('fehler', m),
  aktion: m => push('aktion', m),
  alle: () => ring.slice(),
  seit: id => ring.filter(e => e.id > (id || 0))
};