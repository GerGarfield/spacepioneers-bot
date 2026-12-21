/* =========================================================
   data-regeln.js — Spielregeln für Spieler
   Offline-Zeit, Urlaub, Noobschutz, Angriffslimits, inaktive Spieler,
   Spionage-/Werft-Einstellungen, Startressourcen, Terraforming, Spionageabwehr.
   Geladen nach data-universum.js.
   ========================================================= */

const OFFLINE_MAX_STUNDEN = 72;                /* vorher 24 */

/* Urlaubsmodus (siehe urlaub.js) */
const URLAUB_MAX_TAGE = 30;                    /* endet danach automatisch */
const URLAUB_MIN_STUNDEN = 48;                 /* fruehestens dann beendbar */
const URLAUB_PRODUKTION_ABNAHME_PRO_TAG = 0.10; /* -10 % vom Restwert je 24 h */

/* Noobschutz für neue Spieler (siehe noobschutz.js) */
const NOOBSCHUTZ_TAGE = 7;                     /* endet spätestens nach 1 Woche */
const NOOBSCHUTZ_MAX_PUNKTE = 1000;            /* endet ab so vielen Gesamtpunkten */
const NOOBSCHUTZ_ALTSPIELER_UNTER_PUNKTE = 100; /* bei Einführung: bestehende Spieler darunter bekommen ihn */

/* ab so vielen Gesamtpunkten können Spieler und KIs keine NPC-Planeten mehr angreifen (npcAngriffGesperrt) */
const NPC_ANGRIFF_MAX_PUNKTE = 35000;

/* Tageslimits für Angriffe auf Spieler und KIs (siehe angriffslimit.js) */
const ANGRIFFE_PRO_OPFER_24H = 10;             /* so oft kann ein Spieler/eine KI insgesamt angegriffen werden */
const ANGRIFFE_PRO_ANGREIFER_OPFER_24H = 5;    /* so oft darf man denselben Spieler/dieselbe KI angreifen */
const ANGRIFFSLIMIT_ZEITRAUM_MS = 24 * 3600 * 1000;

/* inaktive Spieler (siehe inaktiv.js): KIs greifen sie ohne Punktegrenze an,
   Admins können sie löschen */
const INAKTIV_TAGE = 7;                        /* so viele Tage ohne Aktivität (Urlaub zählt nicht) */
/* wer inaktiv wird, bekommt (i) und auf allen Planeten genau diese Stufen; nach weiteren
   INAKTIV_LOESCHEN_TAGE wird er automatisch gelöscht (Admins und der ursprüngliche Spieler nie) */
const INAKTIV_MINEN_STUFE = 15;                /* Metall-, Kristall- und Tritiummine */
const INAKTIV_KRAFTWERK_STUFE = 17;            /* nur das normale Kraftwerk */
const INAKTIV_LOESCHEN_TAGE = 21;              /* Tage nach dem Inaktivwerden bis zur Löschung */

/* Spionage-Einstellung (Konfiguration) */
const SPIONAGE_SONDEN_STANDARD = 1;
const SPIONAGE_SONDEN_MAX = 999;

/* Werft-Auslieferung (Konfiguration): wann fertige Schiffe
   eines Auftrags verfuegbar werden. block 0 = erst wenn alle fertig sind. */
const WERFT_LIEFER_MODI = {
  einzeln:  { name: 'Einzeln (jedes Schiff sofort)', block: 1 },
  block10:  { name: 'In 10er-Blöcken',               block: 10 },
  block100: { name: 'In 100er-Blöcken',              block: 100 },
  komplett: { name: 'Erst bei kompletter Fertigstellung', block: 0 }
};
const WERFT_LIEFER_STANDARD = 'komplett';

/* Startressourcen des Heimatplaneten (Spieler und KIs, nur Neustart) */
const HEIMAT_START_RESSOURCEN = { metall: 2000, kristall: 1200, tritium: 500 };
const KOLONIE_START_RESSOURCEN ={ metall: 1000, kristall: 500, tritium: 250 };

/* Terraforming (Flug und Handelsposten). BAUFELDER_MIN/MAX oben gelten nur für
   neu entstehende Planeten; vergrößert werden kann bis TERRAFORMING_BAUFELDER_MAX. */
const TERRAFORMING_BAUFELDER_MAX = 999;
const TERRAFORMING_KOSTEN_BASIS = { metall: 2500000, tritium: 500000 }; /* × 2^bisherige Vergrößerungen des Planeten */
const TERRAFORMING_FELDER_START = 13;   /* 1. Vergrößerung eines Planeten */
const TERRAFORMING_FELDER_ZUWACHS = 4;  /* jede weitere +4: 13, 17, 21, 25 … */
const TERRAFORMING_RABATT_PRO_STUFE = 0.06; /* Forschung Terraforming: ab Stufe 2 je 6 % günstiger (Stufe 5: −24 %) */

const SPIONAGE_BEREICHE = ['gebaeude', 'flotte', 'verteidigung', 'forschung'];
/* Spionageabwehr: jedes Schiff und jede Verteidigungsanlage auf dem Zielplaneten erhöht die
   Chance, die Sonden zu entdecken, um 2 % (höchstens 90 % – Sonden weichen immer zu 10 % aus).
   Entdeckte Sonden werden bekämpft. */
const SPIONAGEABWEHR_PRO_EINHEIT = 0.02;
const SPIONAGEABWEHR_MAX = 0.9;
const SPIONAGE_BEREICHE_LABEL = {
  ressourcen: 'Rohstoffe',
  gebaeude: 'Geb\u00E4ude',
  flotte: 'Stationierte Flotte',
  verteidigung: 'Verteidigungsanlagen',
  forschung: 'Forschung'
};
