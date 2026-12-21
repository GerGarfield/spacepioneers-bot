/* =========================================================
   data-flug.js — Flugkonstanten
   Geschwindigkeit/Flugzeit, Flugzwecke, Sammelsaveflug, Jet-Stream, Wurmloch.
   Geladen nach data-universum.js.
   ========================================================= */

const PARADEC_SONNE_ZU_PLANET_12 = 1.0;
const PARADEC_PRO_PLANET = PARADEC_SONNE_ZU_PLANET_12 / 12;
const BASIS_GESCHWINDIGKEIT = 9000; /* mit dieser Geschwindigkeit dauert 1 Parsec 1 Stunde (vorher 10000) */
const FLUGZEIT_FAKTOR = 3600 * BASIS_GESCHWINDIGKEIT;
/* Flugzeit-Entfernung in Stufen ohne Sprünge (formeln-flotten.js, flugEffektiveEntfernung):
   bis 5 Parsec zählt Entfernung^0,75, die Strecke von 5 bis 10 mit 0,7, alles darüber mit 0,65 */
const FLUG_ENTFERNUNG_STUFEN = [{ bis: 5, potenz: 0.75 }, { bis: 10, potenz: 0.7 }, { bis: Infinity, potenz: 0.65 }];

const HINFLUG_ZWECKE = ['kolonie', 'transport', 'lieferung', 'stationieren', 'angriff', 'spionage', 'recyclen', 'saveflug']; /* lieferung: Transport an andere Spieler */
const RUECKFLUG_ZWECKE = [
  'transport-rueckflug',
  'angriff-rueckflug',
  'spionage-rueckflug',
  'recyclen-rueckflug',
  'saveflug-rueckflug',
  'abbruch-rueckflug',
  'kolonie-rueckflug'
];
const FLUG_AKTIVE_ZWECKE = [...HINFLUG_ZWECKE, ...RUECKFLUG_ZWECKE];
/* Spionageflüge haben ein eigenes Limit (je Stufe Navigationstechnik 1 Spionageflug zusätzlich
   zu 1 Flottenflug) und zählen nicht zu den Flottenflügen (formeln-flotten.js) */
const SPIONAGE_FLUG_ZWECKE = ['spionage', 'spionage-rueckflug'];

/* Sammelsaveflug: alle Schiffe aller Planeten für eine feste Dauer weg (halb hin, halb zurück).
   Tritium pro Schiff: 10 bei 1 Stunde, linear bis 1 % (0,1) bei 48 Stunden. */
const SAMMELSAVEFLUG = { minMinuten: 60, maxMinuten: 2880, schrittMinuten: 10, tritiumProSchiff: 10, minProzent: 1 };

/* Jet-Stream: Transporte eines Spielers zum eigenen Planeten (nur Zweck „Transport“,
   kein Wurmloch, keine KIs) brauchen nur diesen Anteil der Flugzeit und des Flug-Tritiums */
const JETSTREAM_ZEIT_FAKTOR = 0.3;
const JETSTREAM_TRITIUM_FAKTOR = 0.3;

const WURMLOCH_BASIS_SEK = 45 * 60;
const WURMLOCH_REDUKTION_PRO_STUFE = 70;
const WURMLOCH_TRITIUM_KOSTEN = 100000;
