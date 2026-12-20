/* =========================================================
   data-ki.js — KI-Konstanten und KI-Profile
   Takt, Bernd, Alarm, Wellen, Kolonien, Aufklärung, PvP, Raids, Recycler, Profile.
   Geladen nach data-universum.js.
   ========================================================= */

/* 5 s statt 2 s: die Entscheidungsrunden aller KIs sind der teuerste Teil des Spieltakts */
const KI_TICK_INTERVALL = 5000;

const KI_INAKTIV_STAERKE_FAKTOR = 1.5;         /* KI greift nur an, wenn ihre Flotte so viel stärker ist als die sichtbare Abwehr */
const KI_INAKTIV_BEUTE_FAKTOR = 2;             /* … und die erwartete Beute mindestens so viel mal den Tritiumverbrauch bringt */

/* Bernd (stärkste KI): normale KI-Logik plus diese Verstärkungen (ki/ki-bernd.js) */
const BERND_NPC_RAID_MAX_PARALLEL = 4;              // andere KIs: 2 (KI_NPC_RAID_MAX_PARALLEL)
const BERND_RAID_LOHNT_SICH_SCHWELLE = 0.5;         // andere KIs: 0.75 (Anteil der Ladung, die Beute füllen muss)
const BERND_PVP_VERSUCH_COOLDOWN_MS = 5 * 60 * 1000; // andere KIs: 10 Minuten

const KI_FRACHTER_KEYS = ['frachtschiff', 'grosser_frachter', 'riesenfrachter'];

const KI_ALARM_SPEICHER_MAX_MS = 3600 * 1000;
const KI_ALARM_DAUER_MS = 10 * 60 * 1000;

const KI_WELLE_VERZOEGERUNG_MS = 5 * 60 * 1000;
const KI_WELLE_MIN_SCHIFFE = 15;
const KI_WELLE_ANTEIL_1 = 0.6;

/* KI-Kolonien: Werft + Transporter für Alarm-Saveflüge (ki-flotte.js) */
const KI_KOLONIE_TRANSPORTER = 4;          /* so viele Transporter hält jede Kolonie vor */
const KI_KOLONIE_WERFT_AB_MINE = 8;        /* Werft (und dafür Produktionsanlage 2) erst ab Metall- und Kristallmine Stufe 8 */

/* Save-Transporter (kiSollteSaveTransporterBauen, ki-flotte.js): Laderaum aller Frachter eines
   Planeten ≥ Rohstoffe × Puffer; gebaut werden mittlere Frachter bzw. Große Transporter (Händler) */
const KI_SAVE_LADERAUM_PUFFER = 1.1;
const KI_SAVE_TRANSPORTER_JE_AUFTRAG = 10;  /* höchstens so viele in einem Werftauftrag */

const KI_AUFKLAERUNG_INTERVALL_MS = 15 * 60 * 1000;
const KI_AUFKLAERUNG_VERFALL_MS = 2 * 3600 * 1000;
const KI_AUFKLAERUNG_MAX_SONDEN = 5;        /* Richtwert: so viele Sonden braucht ein vollständiger Bericht bei gleicher Spionagetechnik (genau: kiSondenFuerVolleSicht) */
const KI_PVP_SPIONAGE_RESERVE = 5;          /* Sonden, die die Aufklärung für die Spionage vor einem Angriff zu Hause lässt */
const KI_AUFKLAERUNG_GLEICHZEITIG = 5;      /* so viele Ziele pro Runde gleichzeitig (vorher 1) */
const KI_AUFKLAERUNG_SONDEN_ZIEL = 30;      /* Sondenbestand, den die KI dafür nachbaut (5 × 5 + 5 für den Angriff) */
const KI_AUFKLAERUNG_RADIUS = 10;   /* Parsec (Entfernung der Systeme, Kreis); vorher Quadrat ±5 Systeme */
const KI_AUFKLAERUNG_MAX_ZIELE = 20;   /* die nächsten Ziele im Radius, reihum ausspioniert (vorher 8) */

const KI_PVP_COOLDOWN_PRO_ZIEL_MS = 6 * 3600 * 1000;
const KI_PVP_OPFER_SPEICHER_MS = 24 * 3600 * 1000;
/* Test (ab 03.12.2026): höchstens so viele Raids pro KI in 24 Stunden, je Klasse.
   Ein Raid = ein gestarteter Angriff (NPC-Raid mit Frachtern, Flottenangriff, PvP; Wellen zählen einmal).
   Ist das Limit erreicht, plant die KI auch keine Angriffs-Spionage mehr. Klasse fehlt → kein Limit.
   Bernd (stärkste KI) ist ausgenommen (kiRaidErlaubt in ki/ki-raid.js). */
const KI_RAIDS_PRO_24H = { krieger: 14, forscher: 11, haendler: 9 };
const KI_PVP_PUNKTE_MIN_FAKTOR = 0.5;
const KI_PVP_PUNKTE_MAX_FAKTOR = 2.0;
/* Berichte dürfen so alt sein: ein Durchlauf über 20 Ziele mit 5 pro 15 Min. dauert 1 Stunde (vorher 30 Min.) */
const KI_PVP_MAX_AUFKLAERUNG_ALTER_MS = 75 * 60 * 1000;
const KI_PVP_MINDEST_RESSOURCEN_ZIEL = 20000;
/* KIs greifen Spieler und andere KIs erst an, wenn mindestens so viel Beute möglich ist
   (Hälfte der Ressourcen, höchstens der Laderaum der Flotte); NPC-Raids sind nicht betroffen */
const KI_PVP_MINDEST_BEUTE = 150000; /* vorher 100.000 */
const KI_PVP_ANGRIFFS_VERSUCH_COOLDOWN_MS = 10 * 60 * 1000;
/* KI greift auch aktive Spieler nur an, wenn ihre Flotte so viel stärker ist als die im Spionagebericht
   sichtbare Flotte + Verteidigung (wie KI_INAKTIV_STAERKE_FAKTOR bei inaktiven Spielern) */
const KI_PVP_STAERKE_FAKTOR = 1.5;

const KI_MINEN_ZIEL_LEVEL = 15;

/* KIs bauen Recycler (ab Phase 9) und bergen Trümmerfelder in der Nähe
   (kiRecyclerBauen / kiRecyclenEntscheidung in ki/ki-flotte.js) */
const KI_RECYCLER_RADIUS = 5;                /* Trümmerfelder bis so viele Systeme entfernt (Luftlinie) */
const KI_RECYCLER_MIN_TRUEMMER = 20000;      /* kleinere Felder lohnen den Flug nicht */
const KI_RECYCLER_MAX = 10;                  /* höchstens so viele Recycler je KI */
const KI_MEGARECYCLER_MAX = 3;               /* Krieger: höchstens so viele Megarecycler (bauen sie, sobald möglich, statt Recyclern) */

const KI_PROFILE = {
  guenther: {
    name: 'G\u00FCnther',
    persoenlichkeit: 'passiv-wirtschaft',
    amortAnteile: { forschung: 0.25, schiffe: 0.2 }, /* Budget-Anteile der Produktion für die Amortisation (ki-amortisation.js) */
    gebaeudePrio: ['metallmine','kristallmine','kraftwerk','forschungslabor','tritiummine','androidenfabrik','universitaet','raumschiffswerft'],
    /* Kolonisierung: Impuls + Nav in die Hauptprio */
    forschungPrio: ['geologie', 'statik', 'energietechnik', 'impulstriebwerk', 'navigationstechnik'],
    forschungPrio2: ['materialforschung', 'lasertechnik', 'ionentechnik'],
    forschungPrio2KostenSchwelle: 0.3,
    forschungAntriebe: ['impulstriebwerk', 'triebwerkstechnik', 'hyperraumantrieb'],
    forschungAntriebeJedeN: 3,
    bautWerft: true, bautPA: true, kolonisierung: true,
    bautFrachter: true, frachterStrategie: 'verteilen', frachterMax: 5,
    mittlererFrachterMax: 0,
    greiftAn: true, angriffRadius: 0, /* alle KIs greifen an (vorher false) */
    /* Nav-Ziel hoch, damit Kolonisierung greift */
    navForschung: { zielHohePrio: 4, zielMittelPrio: 10, maxZiel: 10 }
  },
  dieter: {
    name: 'Dieter',
    persoenlichkeit: 'forscher',
    amortAnteile: { forschung: 0.4, schiffe: 0.25 }, /* Budget-Anteile der Produktion für die Amortisation (ki-amortisation.js) */
    gebaeudePrio: ['metallmine','kristallmine','kraftwerk','forschungslabor','universitaet','tritiummine','produktionsanlage','androidenfabrik','raumschiffswerft'],
    forschungPfade: {
      aggressiv: ['waffensystem', 'schildsysteme', 'materialforschung', 'impulstriebwerk', 'triebwerkstechnik', 'hyperraumantrieb', 'energietechnik', 'lasertechnik', 'ionentechnik', 'plasmatechnik', 'hyperraumtechnik'],
      passiv:    ['geologie', 'statik', 'energietechnik', 'robotik']
    },
    bautWerft: true, bautPA: true, kolonisierung: true,
    bautFrachter: true, frachterStrategie: 'sammeln', frachterMax: 10,
    mittlererFrachterMax: 2,
    greiftAn: true, angriffRadius: 3,
    navForschung: { zielHohePrio: 3, zielMittelPrio: 20, maxZiel: 20 }
  },
  kurt: {
    name: 'Kurt',
    persoenlichkeit: 'ausgewogen',
    amortAnteile: { forschung: 0.25, schiffe: 0.4 }, /* Budget-Anteile der Produktion für die Amortisation (ki-amortisation.js) */
    gebaeudePrio: ['metallmine','kristallmine','forschungslabor','kraftwerk','produktionsanlage','androidenfabrik','universitaet','tritiummine','raumschiffswerft'],
    forschungPrio: ['waffensystem','schildsysteme','materialforschung','impulstriebwerk','triebwerkstechnik','hyperraumantrieb','energietechnik','lasertechnik','ionentechnik','plasmatechnik','hyperraumtechnik'],
    forschungPrio2: ['geologie','statik','robotik','oekologie'],
    forschungPrio2KostenSchwelle: 0.5,
    bautWerft: true, bautPA: true, kolonisierung: true,
    bautFrachter: true, frachterStrategie: 'sammeln', frachterMax: 10,
    mittlererFrachterMax: 4,
    greiftAn: true, angriffRadius: 4,
    navForschung: { zielHohePrio: 3, zielMittelPrio: 20, maxZiel: 20 }
  },
  bernd: {
    name: 'Bernd',
    persoenlichkeit: 'extrem-aggressiv',
    amortAnteile: { forschung: 0.15, schiffe: 0.5 }, /* Budget-Anteile der Produktion für die Amortisation (ki-amortisation.js) */
    gebaeudePrio: [
      'metallmine','kristallmine','tritiummine','kraftwerk',
      'raumschiffswerft','forschungslabor','produktionsanlage',
      'androidenfabrik','universitaet'
    ],
    forschungPrio: [
      'waffensystem','schildsysteme','materialforschung',
      'impulstriebwerk','triebwerkstechnik','hyperraumantrieb',
      'energietechnik','lasertechnik','ionentechnik',
      'plasmatechnik','hyperraumtechnik'
    ],
    forschungPrio2: [],
    forschungPrio2KostenSchwelle: 0.5,
    bautWerft: true, bautPA: true,
    kolonisierung: true,
    bautFrachter: true, frachterStrategie: 'sammeln',
    frachterMax: 4, mittlererFrachterMax: 10,
    greiftAn: true, angriffRadius: 8,
    navForschung: { zielHohePrio: 10, zielMittelPrio: 20, maxZiel: 20 }
  },
  /* =========================================================
     - Bertram: strategisch-ausgewogen, expansionsorientiert
     Idee: klare, geradlinige Prioritaeten (kein Zufallspfad wie Dieter).
     - Nav 6 -> 6 gleichzeitige Fluege -> schnelle Kolonisierung
     - Uni frueh -> -15% Forschungskosten ab Uni 6
     - Industriekomplex am Ende -> Reihen 2-10 freischalten
     - Frachter-Raids auf NPCs in 2,5 Parsec (Auswertung in ki-kampf.js)
     - Klassenabhaengige Aggressivitaet (Krieger aggressiv) -> ki-kampf.js
     ========================================================= */
  bertram: {
    name: 'Bertram',
    persoenlichkeit: 'strategisch-ausgewogen',
    amortAnteile: { forschung: 0.3, schiffe: 0.3 }, /* Budget-Anteile der Produktion für die Amortisation (ki-amortisation.js) */
    gebaeudePrio: [
      'metallmine','kristallmine','kraftwerk','forschungslabor',
      'universitaet','produktionsanlage','tritiummine',
      'androidenfabrik','raumschiffswerft','industriekompakt'
    ],
    forschungPrio: [
      'navigationstechnik','impulstriebwerk','geologie','statik',
      'energietechnik','robotik','materialforschung'
    ],
    forschungPrio2: ['waffensystem','schildsysteme','lasertechnik','ionentechnik','oekologie'],
    forschungPrio2KostenSchwelle: 0.4,
    bautWerft: true, bautPA: true, kolonisierung: true,
    bautFrachter: true, frachterStrategie: 'verteilen',
    frachterMax: 8, mittlererFrachterMax: 4,
    greiftAn: true, angriffRadius: 0,
    /* Frachter-Raid-Radius (Auswertung in ki-kampf.js, P2) */
    raidRadiusParsec: 2.5,
    /* Klassenabhaengige Aggressivitaet (Auswertung in ki-kampf.js, P2)
       - alle Klassen machen PvP (alle Angriffe freigeschaltet);
       Wellenangriffe nur Krieger */
    klassenAggressivitaet: {
      haendler: { pvp: true,  raid: true,  wellen: false },
      forscher: { pvp: true,  raid: true,  wellen: false },
      krieger:  { pvp: true,  raid: true,  wellen: true  }
    },
    navForschung: { zielHohePrio: 6, zielMittelPrio: 15, maxZiel: 20 }
  }
};
