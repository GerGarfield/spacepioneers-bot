/* =========================================================
   data-handel.js — Konstanten für den Handelsposten
   - +Krisenverkauf (Ressourcen-Umverteilung)
   ========================================================= */

/* Maximale Anzahl eigener Angebote pro Spieler */
const HANDEL_MAX_ANGEBOTE_PRO_SPIELER = 5;

/* Maximale Anzahl eigener Kaufgesuche pro Spieler */
const HANDEL_MAX_KAUFGESUCHE_PRO_SPIELER = 5;

/* Mindestmenge pro Posten-Transaktion (Ankauf/Verkauf) */
const POSTEN_MINDESTMENGE = 1000;

/* Posten-Kurse pro 1.000 Einheiten
   kauf    = Posten kauft VOM Spieler (Spieler bekommt Credits)
   verkauf = Posten verkauft AN Spieler (Spieler zahlt Credits) */
const POSTEN_KURSE = {
  metall:   { kauf: 850,  verkauf: 1150 },
  kristall: { kauf: 1700, verkauf: 2300 },
  tritium:  { kauf: 2500, verkauf: 3500 }
};

/* Ressourcen-Icons für den Handel (Unicode-Escapes) */
const HANDEL_RESSOURCEN = {
  metall:   { name: 'Metall',   icon: '\u26CF\uFE0F' },
  kristall: { name: 'Kristall', icon: '\uD83D\uDC8E' },
  tritium:  { name: 'Tritium',  icon: '\u2622\uFE0F' }
};

/* Maximale Länge der Verkaufshistorie (Sicherheitsnetz) */
const HANDEL_HISTORIE_MAX = 100;

/* Historie-Einträge älter als 24h werden automatisch gelöscht */
const HANDEL_HISTORIE_MAX_ALTER_MS = 24 * 60 * 60 * 1000;

/* =========================================================
   Phase 3 — KI-Handel
   ========================================================= */

const KI_HANDEL_COOLDOWN_MS = 3 * 60 * 1000;

/* Wie oft eine KI prüft, ob eigene Angebote preislich noch aktuell sind */
const KI_HANDEL_PREIS_PRUEFUNG_MS = 30 * 60 * 1000;

/* Preisabweichung in %, ab der eine KI ihr Angebot anpasst */
const KI_HANDEL_PREIS_ANPASSUNG_SCHWELLE = 0.05;

const KI_HANDEL_SCHWELLE = {
  metall:   500000,
  kristall: 250000,
  tritium:  100000
};

const KI_HANDEL_MINIMUM = {
  metall:   50000,
  kristall: 25000,
  tritium:  10000
};

const KI_HANDEL_CREDITS_ZIEL = 50000;
const KI_HANDEL_MAX_ANGEBOTE = 3;
const KI_HANDEL_MAX_ANGEBOTE_GLOBAL = 20;

const KI_HANDEL_ANGEBOT_AUFSCHLAG = 1.25;
const KI_HANDEL_MINDEST_AUFSCHLAG = 1.05;
const KI_HANDEL_UNTERBIETUNG = 0.02;

/* =========================================================
   - Krisenverkauf (Ressourcen-Umverteilung)
   Wenn eine Ressource kritisch knapp ist (< Schwelle), verkauft
   die KI die Ressource mit Überschuss an den Posten, um Credits
   für den Nachkauf der knappen Ressource zu beschaffen.
   ========================================================= */

/* Unter diesen Werten gilt eine Ressource als "kritisch knapp" */
const KI_KRISEN_SCHWELLE = { metall: 5000, kristall: 5000, tritium: 2000 };

/* Mindestens so viel Überschuss muss vorhanden sein, um zu verkaufen */
const KI_KRISEN_VERKAUF_MIN = { metall: 15000, kristall: 10000, tritium: 3000 };

/* So viel wird pro Verkauf abgegeben */
const KI_KRISEN_VERKAUF_MENGE = { metall: 8000, kristall: 5000, tritium: 2000 };

/* Cooldown zwischen zwei Krisenverkäufen pro KI */
const KI_KRISEN_COOLDOWN_MS = 60 * 1000;

/* Recycler-Verleih (handel/recyclerverleih.js): verleihbare Schiffe und Gebühr der Krieger in % */
const VERLEIH_SCHIFFE = ['recycler', 'megarecycler'];
const VERLEIH_GEBUEHR_MIN = 1;
const VERLEIH_GEBUEHR_MAX = 10;

/* Handelsposten gestört: auf einem angegriffenen Planeten geht kein Handel, solange ein Angriff auf
   ihn unterwegs ist und bis 2 Minuten nach der Ankunft (handelGestoert, handel.js) */
const HANDEL_STOERUNG_NACH_ANGRIFF_MS = 2 * 60 * 1000;
const HANDEL_STOERUNG_TEXT = '📡 Der Kontakt zum Handelsposten ist gerade gestört. Versuche es später noch einmal.';
