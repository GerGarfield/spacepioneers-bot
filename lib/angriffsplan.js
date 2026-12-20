/* angriffsplan.js — explizit geplante Angriffsziele.
   Der Bot führt sie NUR im Angriffsfenster des Zeitplaners aus (Kopplung!):
   Hin- und Rückflug müssen vor Fenster-Ende landen. Pro Ziel: Cooldown
   (abstandMinuten), Priorität, eigener Schiffsmix. */
const fs = require('fs');
const path = require('path');
const log = require('./logger');

const FILE = path.join(process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..'), 'angriffsplan.json');
const TYPEN = ['npc', 'ki', 'spieler'];
const STANDARDS = { schiffe: { grosser_frachter: 10 }, prioritaet: 2, abstandMinuten: 360 };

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
    .filter(e => (e.konto || null) === (kontoId || null))
    .sort((a, b) => (a.prioritaet - b.prioritaet) || ((a.letzterAngriff || 0) - (b.letzterAngriff || 0)));
}

/* Koordinaten aus "sys_42_11:4" oder {zielSys, zielPos} parsen */
function parseZiel(daten) {
  if (daten.zielSys && daten.zielPos) {
    return { zielSys: String(daten.zielSys), zielPos: Number(daten.zielPos) };
  }
  const s = String(daten.koordinate || daten.ziel || '').trim();
  const m = /^(sys_\d+_\d+)\s*:\s*(\d{1,2})$/.exec(s);
  if (!m) throw new Error('Koordinate erwartet — Format: sys_42_11:4');
  return { zielSys: m[1], zielPos: Number(m[2]) };
}

function erstelle(daten, kontoId) {
  const z = parseZiel(daten);
  if (!/^sys_\d+_\d+$/.test(z.zielSys) || !(z.zielPos >= 1 && z.zielPos <= 12)) throw new Error('Ungültiges Ziel');
  const typ = TYPEN.includes(daten.typ) ? daten.typ : 'npc';
  /* Duplikat? → bestehendes zurückgeben statt zweites anzulegen */
  const dup = eintraege.find(e => (e.konto || null) === (kontoId || null)
    && e.zielSys === z.zielSys && e.zielPos === z.zielPos);
  if (dup) return dup;
  const schiffe = {};
  for (const k in (daten.schiffe || STANDARDS.schiffe)) {
    const n = Number((daten.schiffe || STANDARDS.schiffe)[k]);
    if (n > 0) schiffe[k] = n;
  }
  if (!Object.keys(schiffe).length) schiffe.grosser_frachter = 10;
  const e = {
    id: 'ap_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    konto: kontoId || null,
    zielSys: z.zielSys, zielPos: z.zielPos,
    typ,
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
  log.aktion('Angriffsplan: Ziel ' + e.zielSys + ':' + e.zielPos + ' (' + typ + ') hinzugefügt');
  return e;
}

function aktualisiere(id, patch) {
  const e = hole(id);
  if (!e) return null;
  if (patch.aktiv !== undefined) e.aktiv = !!patch.aktiv;
  if (patch.prioritaet !== undefined) e.prioritaet = Math.min(3, Math.max(1, Number(patch.prioritaet) || 2));
  if (patch.abstandMinuten !== undefined) e.abstandMinuten = Math.max(5, Number(patch.abstandMinuten) || 360);
  if (patch.schiffe && typeof patch.schiffe === 'object') {
    const s = {};
    for (const k in patch.schiffe) { const n = Number(patch.schiffe[k]); if (n > 0) s[k] = n; }
    if (Object.keys(s).length) e.schiffe = s;
  }
  if (patch.typ !== undefined && TYPEN.includes(patch.typ)) e.typ = patch.typ;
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

/* Nächstes fälliges Ziel in Prioritäts-Reihenfolge.
   pruefer(e) → null (Ziel passt nicht, weiter probieren) | Objekt (Ziel gefunden).
   Cooldown + 'unterwegs'-Set werden hier schon geprüft. */
function naechstesZiel(kontoId, unterwegsSet, pruefer) {
  const jetzt = Date.now();
  for (const e of liste(kontoId)) {
    if (!e.aktiv) continue;
    const key = e.zielSys + ':' + e.zielPos;
    if (unterwegsSet && unterwegsSet.has(key)) continue;
    if (e.letzterAngriff && jetzt < e.letzterAngriff + e.abstandMinuten * 60000) continue;   // Cooldown
    if (typeof pruefer === 'function') {
      const r = pruefer(e);
      if (r === null) continue;
      return { eintrag: e, pruef: r };
    }
    return { eintrag: e, pruef: null };
  }
  return null;
}

/* Cooldown-Ende eines Ziels (ts) oder null */
function cooldownEnde(e) {
  return e && e.letzterAngriff ? e.letzterAngriff + e.abstandMinuten * 60000 : null;
}

module.exports = { liste, hole, erstelle, aktualisiere, loesche, markiereAngegriffen, naechstesZiel, cooldownEnde, TYPEN, STANDARDS };