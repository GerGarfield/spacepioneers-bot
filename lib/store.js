/* store.js — persistentes Speichern von Config, Bot-State und Sitzungs-Cookie.
   WICHTIG: Nie Passwoerter speichern! Nur die Sitzungs-Cookie (session.json). */
const fs = require('fs');
const path = require('path');

/* Bei gepackter exe (pkg): Dateiben neben der exe, im Snapshot ist __dirname read-only */
const BASIS = process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..');
const DIR = BASIS;
const P = {
  config: path.join(DIR, 'config.json'),
  botState: path.join(DIR, 'bot-state.json'),
  session: path.join(DIR, 'session.json'),
  dataCache: path.join(DIR, 'lib', 'gamedata-cache')
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

const store = {
  paths: P,

  loadConfig(defaults) {
    const cfg = readJson(P.config, null);
    if (!cfg) {
      writeJson(P.config, defaults);
      return JSON.parse(JSON.stringify(defaults));
    }
    // tief mergen: Defaults fuellen fehlende Felder, vorhandene Werte bleiben
    return deepMerge(defaults, cfg);
  },

  saveConfig(cfg) {
    writeJson(P.config, cfg);
  },

  loadBotState(defaults) {
    const s = readJson(P.botState, null);
    if (!s) {
      writeJson(P.botState, defaults);
      return JSON.parse(JSON.stringify(defaults));
    }
    return deepMerge(defaults, s);
  },

  saveBotState(s) {
    writeJson(P.botState, s);
  },

  loadSession() {
    return readJson(P.session, null); // { cookie, name, savedAt } — kein Passwort!
  },

  saveSession(s) {
    writeJson(P.session, s);
  },

  clearSession() {
    try { fs.unlinkSync(P.session); } catch (e) { /* egal */ }
  },

  /* ---------- Multi-Account: Kontenliste + pro-Account-Dateien ---------- */

  ladeKonten() {
    return readJson(path.join(DIR, 'konten.json'), []) || [];
  },
  speichereKonten(liste) {
    writeJson(path.join(DIR, 'konten.json'), liste);
  },

  /* Datei-Set eines Kontos: daten/<id>/{config,bot-state,session,berichte,raids}.json */
  kontoStore(id) {
    const dir = path.join(DIR, 'daten', id);
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* existiert schon */ }
    const p = {
      dir,
      config: path.join(dir, 'config.json'),
      botState: path.join(dir, 'bot-state.json'),
      session: path.join(dir, 'session.json'),
      berichte: path.join(dir, 'berichte.json'),
      raids: path.join(dir, 'raids.json')
    };
    return {
      pfade: p,
      loadConfig(defaults) {
        const cfg = readJson(p.config, null);
        if (!cfg) { writeJson(p.config, defaults); return JSON.parse(JSON.stringify(defaults)); }
        return deepMerge(defaults, cfg);
      },
      saveConfig(cfg) { writeJson(p.config, cfg); },
      loadBotState(defaults) {
        const s = readJson(p.botState, null);
        if (!s) { writeJson(p.botState, defaults); return JSON.parse(JSON.stringify(defaults)); }
        return deepMerge(defaults, s);
      },
      saveBotState(s) { writeJson(p.botState, s); },
      loadSession() { return readJson(p.session, null); },
      saveSession(s) { writeJson(p.session, s); },
      clearSession() { try { fs.unlinkSync(p.session); } catch (e) { /* egal */ } }
    };
  }
};

function deepMerge(base, override) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k in override) {
    const v = override[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

module.exports = store;
