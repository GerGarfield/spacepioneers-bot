/* berichte.js — Kampf- und Spionageberichte dauerhaft ablegen (FACTORY: pro Account eine Datei).
   Dedupe über Nachrichten-ID, Ringpuffer (max. 400). */
const fs = require('fs');
const path = require('path');

const BASIS = process.pkg ? path.dirname(process.execPath) : path.join(__dirname, '..');
const STANDARD_FILE = path.join(BASIS, 'berichte.json');
const MAX = 400;

/* Rohnachrichten- Felder, die immer übernommen werden */
const FEST_FIELDS = ['zielSys', 'zielPos', 'zielBesitzer', 'eigenerAngriff', 'sieger', 'beute', 'kriegerBonus', 'truemmerfeld', 'bericht', 'flugId'];

function erzeuge(datei) {
  const FILE = datei || STANDARD_FILE;
  const daten = lade();
  let berichte = daten.berichte;
  const geloescht = new Set(daten.geloescht);

  function lade() {
    try {
      const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      if (Array.isArray(d)) return { berichte: d };
      if (Array.isArray(d.berichte)) return d;
    } catch (e) { /* leer */ }
    return { berichte: [] };
  }
  function speichere(liste = berichte, ids = geloescht) {
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ berichte: liste, geloescht: [...ids] }), 'utf8');
    fs.renameSync(tmp, FILE);
  }

  /* Neue Berichte (typ kampf|spionage) übernehmen. Gibt die neu hinzugefügten zurück. */
  function addNeu(nachrichten) {
    const bekannt = new Set(berichte.map(b => b.id));
    const neu = [];
    for (const n of nachrichten || []) {
      if (!n || !n.id) continue;
      if (n.typ !== 'kampf' && n.typ !== 'spionage') continue;
      if (bekannt.has(n.id) || geloescht.has(n.id)) continue;
      bekannt.add(n.id);
      const eintrag = {
        id: n.id, typ: n.typ, zeit: n.zeit || Date.now(),
        titel: n.titel || '',
        zielBesitzer: n.zielBesitzer || null,
        eigenerAngriff: !!n.eigenerAngriff,
        truemmerfeld: n.truemmerfeld || null,
        flugId: n.flugId || null,
        gespeichert: Date.now()
      };
      for (const f of FEST_FIELDS) eintrag[f] = n[f] !== undefined ? n[f] : (f === 'bericht' || f === 'flugId' ? null : undefined);
      /* ALLE übrigen Rohfelder mitnehmen (verluste, Teilnehmer, Details …) */
      for (const k in n) {
        if (eintrag[k] === undefined && !['id', 'typ', 'zeit', 'titel'].includes(k)) eintrag[k] = n[k];
      }
      berichte.push(eintrag);
      neu.push(eintrag);
    }
    if (neu.length) {
      if (berichte.length > MAX) berichte = berichte.slice(-MAX);
      speichere();
    }
    return neu;
  }

  function hole(typ, limit) {
    const liste = typ ? berichte.filter(b => b.typ === typ) : berichte;
    return liste.slice(-(limit || 100)).reverse();
  }

  // Nur IDs aus der angezeigten Momentaufnahme löschen, nie neu eingetroffene Berichte.
  function loesche(typ, ids, geschuetzt = () => false) {
    const auswahl = new Set(ids);
    const entfernt = [];
    let belegt = 0;
    const rest = berichte.filter(b => {
      if (b.typ !== typ || !auswahl.has(b.id)) return true;
      if (geschuetzt(b)) { belegt++; return true; }
      entfernt.push(b.id);
      return false;
    });
    if (entfernt.length) {
      speichere(rest, [...geloescht, ...entfernt]);
      berichte = rest;
      for (const id of entfernt) geloescht.add(id);
    }
    return { geloescht: entfernt.length, belegt };
  }

  return { addNeu, hole, loesche, anzahl: () => berichte.length, datei: FILE };
}

/* Standard-Instanz (abwärtskompatibel, Legacy-Datei berichte.json) */
const standard = erzeuge(STANDARD_FILE);
module.exports = erzeuge;
module.exports.standard = standard;
module.exports.STANDARD_FILE = STANDARD_FILE;
