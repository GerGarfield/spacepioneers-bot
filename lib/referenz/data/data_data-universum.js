/* =========================================================
   data-universum.js — Universum und Grundwerte
   Versionsname, Speed-Variante, Speicher-Schlüssel, Baufelder, Klassen,
   Planetenlimit, Größe des Universums, KI-Anzahl, Heimatsysteme, NPC-Planeten.
   Weitere Konstanten: data-regeln.js (Spielregeln), data-flug.js (Flüge),
   data-ki.js (KI).
   ========================================================= */

/* Versionsname, wie ihn die Spieler sehen (Kopfzeile, Info-Kasten, Wiki,
   Startseite, Patchnotes ohne eigene Angabe). NUR HIER ändern. */
const SPIEL_VERSION_NAME = 'Alpha 1.13';

/* Speed-Variante (vorerst nur lokal: index.html?speed).
   10 × Produktion, Bau-/Forschungs-/Werftzeiten −90 %, Flugzeiten −50 %.
   Gilt für Spieler, KIs und NPC-Planeten; eigener Spielstand. Ohne ?speed
   (und auf dem Server) bleibt alles bei 1. */
const SPEED_MODUS = (() => {
  try { return typeof location !== 'undefined' && !!location.search && new URLSearchParams(location.search).has('speed'); }
  catch (e) { return false; }
})();
const SPEED = SPEED_MODUS
  ? { produktion: 10, bauzeit: 0.1, flugzeit: 0.5 }
  : { produktion: 1, bauzeit: 1, flugzeit: 1 };

const SPEICHER_KEY = SPEED_MODUS ? 'spacepioneers_speed_v1' : 'spacepioneers_mini_v10';
const SPEICHER_KEY_ALT = SPEED_MODUS ? 'spacepioneers_speed_alt' : 'spacepioneers_mini_v9';

/* =========================================================
   Baufelder (Terraforming-Vorbereitung)
   ========================================================= */
const BAUFELDER_MIN = 144;
const BAUFELDER_MAX = 289;
const BAUFELDER_MITTE_BIAS = 50;

const KLASSEN = {
  haendler: {
    name: 'H\u00E4ndler',
    icon: '\uD83D\uDCB0',
    farbe: '#ffd166',
    beschreibung: '+10 % Rohstoffproduktion, Statik bis Stufe 15, exklusiver Gro\u00DFer Transporter',
    vorteile: [
      '+10 % Rohstoffproduktion auf alle Minen',
      'Statik bis Stufe 15 statt 10 (bis \u221230 % Geb\u00E4udekosten)',
      'Exklusiver Gro\u00DFer Transporter',
      'H\u00F6chstes Planetenlimit: 13 Planeten'
    ]
  },
  forscher: {
    name: 'Forscher',
    icon: '\uD83D\uDCDA',
    farbe: '#4fd1c5',
    beschreibung: '\u221210 % Forschungskosten, +1 Antriebsstufe (Geschwindigkeit), exklusive Forschung Frachterweiterung',
    vorteile: [
      '\u221210 % Forschungskosten (au\u00DFer Frachterweiterung)',
      '+1 effektive Stufe auf alle Antriebe (Impuls, Triebwerk, Hyperraum)',
      'Schnellere Flotten durch h\u00F6here Antriebsstufe',
      'Exklusive Forschung Frachterweiterung: Laderaum der Kriegsschiffe \u00D72 je Stufe (max. 5 Stufen)',
      'Mittleres Planetenlimit: 11 Planeten'
    ]
  },
  krieger: {
    name: 'Krieger',
    icon: '\u2694\uFE0F',
    farbe: '#ff6b6b',
    beschreibung: '+1 Stufe auf Waffen/Material/Schild, +5 % Pl\u00FCnderbonus, exklusiver Megarecycler + Mutterschiff',
    pluenderBonus: 0.05,
    vorteile: [
      '+1 effektive Stufe auf Waffensystem, Materialforschung, Schildsysteme',
      '+5 % Pl\u00FCnderbonus auf erbeutete Ressourcen',
      'Exklusiver Megarecycler (gro\u00DFer Recycler)',
      'Exklusives Mutterschiff + Wurmlochsensor (Wurmlochfl\u00FCge)',
      'Niedrigstes Planetenlimit: 9 Planeten'
    ]
  }
};

const PLANETEN_LIMIT = { haendler: 13, forscher: 11, krieger: 9 };

/* Universum auf 50x50 erweitert (Torus) */
const UNIVERSUM_BREITE = 50;
const UNIVERSUM_HOEHE = 50;
const PLANETEN_PRO_SYSTEM = 12;
const HEIMAT_POSITION = 6;
/* 147 Zusatz-KIs = je 49 Guenther/Dieter/Kurt
   (+ die drei festen = je 50 pro Profil) */
const ANZAHL_ZUSATZ_KI = 147;

/* Bertram-KIs (strategisch-ausgewogen, 50 St\u00FCck) */
const ANZAHL_BERTRAM_KI = 50;

const SPIELER_HEIMAT_SYSTEME = {
  'spieler':     { x: 5,  y: 5,  id: 'sys_5_5'  },
  'ki:guenther': { x: 30, y: 12, id: 'sys_30_12' },
  'ki:dieter':   { x: 12, y: 32, id: 'sys_12_32' },
  'ki:kurt':     { x: 38, y: 38, id: 'sys_38_38' },
  'ki:bernd':    { x: 24, y: 24, id: 'sys_24_24' }
};

const NPC_POSITION = 4;
const NPC_RESSOURCEN_PRO_STUNDE = { metall: 2500 * SPEED.produktion, kristall: 1250 * SPEED.produktion, tritium: 625 * SPEED.produktion }; /* +25 % · × Speed */
const NPC_CAP = { metall: 200000 * SPEED.produktion, kristall: 100000 * SPEED.produktion, tritium: 50000 * SPEED.produktion };
const NPC_FARBE = '#a78bfa';
