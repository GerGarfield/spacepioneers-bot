/* angriffsplan.js — Angriffsplan: EIGENE Planeten, die angreifen dürfen.
   Angekreuzte Planeten fliegen automatisch den nächsten NPC-Ziel-Planeten
   (Position 4) im eigenen Umkreis (Radius) — nur im Angriffsfenster des
   Zeitplaners, mit Reserve-Flottenplatz für Saveflüge.
   Pro Planet: Umkreis, Priorität, Cooldown (abstandMinuten), Schiffsmix.
   Alt-Form (Eintrags-Ziele "zielSys/zielPos") wird beim ersten Spielstand
   automatisch auf Planeten-Einträge migriert (siehe migriere()). */
const fs = require('fs');
const path = require('path');
const log = require('./logger');

const FILE = path.join(process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'angriffsplan.json');
const STANDARDS = { schiffe: { grosser_frachter: 10 }, prioritaet: 2, abstandMinuten: 360, umkreis: 15 };

let eintraege = lade();

function lade() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { return []; }
}
function speichere() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(eintraege, null, 1), 'utf8');
  fs.renameSync(tmp, FILE);
}

function hole(id) { return eintraege.find(e => e.id === id) || null; }
function liste(kontoId) {
  return eintraege
    .filter(e => e.planetKey && (e.konto || null) === (kontoId || null))
    .sort((a, b) => (a.prioritaet - b.prioritaet) || ((a.letzterAngriff || 0) - (b.letzterAngriff || 0)));
}

/* Alt-Einträge (manuelle Ziel-Koordinaten) → Planeten-Auswahl:
   Liegt das Ziel auf einem EIGENEN Planeten → wird "darf angreifen"-Eintrag.
   Fremde Ziele (NPC/KI/Spieler) kann der neue Plan nicht mehr fliegen → raus. */
function migriere(sp, kontoId) {
  let umgewandelt = 0, entfernt = 0;
  const weglassen = [];
  for (const e of eintraege) {
    if (e.planetKey) continue;                       /* neues Format — unberührt */
    if (kontoId && e.konto && e.konto !== kontoId) continue;   /* fremdes Konto — unberührt */
    const key = (e.zielSys || '') + ':' + (e.zielPos || '');
    if (sp && sp.planeten && sp.planeten[key]) {
      e.planetKey = key;
      delete e.zielSys; delete e.zielPos; delete e.typ;
      e.umkreis = Number(e.umkreis) || STANDARDS.umkreis;
      umgewandelt++;
    } else weglassen.push(e);
  }
  for (const e of weglassen) {
    const i = eintraege.indexOf(e);
    if (i >= 0) eintraege.splice(i, 1);
    entfernt++;
  }
  if (umgewandelt || entfernt) {
    speichere();
    log.aktion('Angriffsplan umgestellt: ' + umgewandelt + ' Einträge → Planeten-Auswahl'
      + (entfernt ? ', ' + entfernt + ' alte Ziel-Einträge entfernt' : ''));
  }
  return umgewandelt;
}

function erstelle(daten, kontoId) {
  const pk = String(daten.planetKey || '').trim();
  if (!/^sys_\d+_\d+:\d{1,2}$/.test(pk)) throw new Error('Ungültiger Planet — erwartet z. B. sys_X_Y:Position');
  /* Planet schon im Plan? → bestehend aktivieren/zurückgeben statt Duplikat */
  const dup = eintraege.find(e => e.planetKey === pk && (e.konto || null) === (kontoId || null));
  if (dup) {
    if (daten.aktiv !== false && !dup.aktiv) { dup.aktiv = true; speichere(); }
    return dup;
  }
  const src = (daten.schiffe && typeof daten.schiffe === 'object') ? daten.schiffe : STANDARDS.schiffe;
  const schiffe = {};
  for (const k in src) { const n = Number(src[k]); if (n > 0) schiffe[k] = n; }
  if (!Object.keys(schiffe).length) schiffe.grosser_frachter = 10;
  const e = {
    id: 'ap_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    konto: kontoId || null,
    planetKey: pk,
    umkreis: Math.min(100, Math.max(1, Number(daten.umkreis) || STANDARDS.umkreis)),
    schiffe,
    prioritaet: Math.min(3, Math.max(1, Number(daten.prioritaet) || STANDARDS.prioritaet)),
    abstandMinuten: Math.max(5, Number(daten.abstandMinuten) || STANDARDS.abstandMinuten),
    aktiv: daten.aktiv !== false,
    letzterAngriff: null,
    angriffe: 0,
    erstellt: Date.now()
  };
  eintraege.push(e);
  speichere();
  log.aktion('Angriffsplan: ' + pk + ' darf jetzt angreifen (Umkreis ' + e.umkreis + ' Systeme)');
  return e;
}

function aktualisiere(id, patch) {
  const e = hole(id);
  if (!e) return null;
  if (patch.aktiv !== undefined) e.aktiv = !!patch.aktiv;
  if (patch.umkreis !== undefined) e.umkreis = Math.min(100, Math.max(1, Number(patch.umkreis) || STANDARDS.umkreis));
  if (patch.prioritaet !== undefined) e.prioritaet = Math.min(3, Math.max(1, Number(patch.prioritaet) || 2));
  if (patch.abstandMinuten !== undefined) e.abstandMinuten = Math.max(5, Number(patch.abstandMinuten) || 360);
  if (patch.schiffe && typeof patch.schiffe === 'object') {
    const s = {};
    for (const k in patch.schiffe) { const n = Number(patch.schiffe[k]); if (n > 0) s[k] = n; }
    if (Object.keys(s).length) e.schiffe = s;
  }
  /* Ziel manuell wieder freischalten */
  if (patch.zuruecksetzen) { e.letzterAngriff = null; e.angriffe = 0; }
  speichere();
  return e;
}

function loesche(id) {
  const i = eintraege.findIndex(e => e.id === id);
  if (i < 0) return false;
  eintraege.splice(i, 1);
  speichere();
  return true;
}

/* Nach erfolgreichem Abschuss: Cooldown starten */
function markiereAngegriffen(id) {
  const e = hole(id);
  if (!e) return null;
  e.letzterAngriff = Date.now();
  e.angriffe = (e.angriffe || 0) + 1;
  speichere();
  return e;
}

/* Fällige Einträge (aktiv + Cooldown abgelaufen) in Prioritäts-Reihenfolge */
function reifeEintraege(kontoId) {
  const jetzt = Date.now();
  return liste(kontoId).filter(e => e.aktiv
    && !(e.letzterAngriff && jetzt < e.letzterAngriff + e.abstandMinuten * 60000));
}

/* Cooldown-Ende eines Eintrags (ts) oder null */
function cooldownEnde(e) {
  return e && e.letzterAngriff ? e.letzterAngriff + e.abstandMinuten * 60000 : null;
}

module.exports = { liste, hole, erstelle, aktualisiere, loesche, markiereAngegriffen, reifeEintraege, cooldownEnde, migriere, STANDARDS };