/* =========================================================
   data-verteidigung.js — Alle Verteidigungsanlagen
   ========================================================= */

const VERTEIDIGUNG = {
  flak: {
    name: 'Flak',
    icon: '\uD83D\uDCA5',
    beschreibung: 'Die erste Verteidigungsanlage. G\u00FCnstig, aber schwach und schnell zerst\u00F6rt.',
    kosten: { metall: 2000, kristall: 0, tritium: 0 },
    struktur: 2000, angriff: 600, anzahlWaffen: 1, schild: 75,
    bauzeitBasis: 600,
    wiederaufbauChance: 0.7,
    voraussetzungen: [{ typ: 'gebaeude', key: 'raumschiffswerft', level: 1 }]
  },
  gattlinggeschuetz: {
    name: 'Gattlinggesch\u00FCtz',
    icon: '\uD83D\uDD2B',
    beschreibung: 'Zwei Waffensysteme, doppelte Schusskraft. Solide Grundverteidigung.',
    kosten: { metall: 4000, kristall: 0, tritium: 0 },
    struktur: 4000, angriff: 600, anzahlWaffen: 2, schild: 150,
    bauzeitBasis: 900,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 2 },
      { typ: 'gebaeude', key: 'produktionsanlage', level: 2 }
    ]
  },
  ionengeschuetz: {
    name: 'Ionengesch\u00FCtz',
    icon: '\u269B\uFE0F',
    beschreibung: 'Ionengesch\u00FCtze mit starkem Schild und mittlerer Schusskraft.',
    kosten: { metall: 5000, kristall: 1500, tritium: 0 },
    struktur: 8500, angriff: 365, anzahlWaffen: 2, schild: 350,
    bauzeitBasis: 1200,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 4 },
      { typ: 'forschung', key: 'ionentechnik', level: 4 }
    ]
  },
  emp: {
    name: 'EMP-Gesch\u00FCtz',
    icon: '\uD83C\uDF29\uFE0F',
    beschreibung: 'Elektromagnetischer Impuls. F\u00FCnf Waffensysteme mit hoher Schusskraft.',
    kosten: { metall: 16000, kristall: 8000, tritium: 3000 },
    struktur: 24000, angriff: 1700, anzahlWaffen: 5, schild: 800,
    bauzeitBasis: 2400,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 6 },
      { typ: 'forschung', key: 'ionentechnik', level: 6 },
      { typ: 'forschung', key: 'energietechnik', level: 6 },
      { typ: 'forschung', key: 'waffensystem', level: 3 }
    ]
  },
  lasergeschuetz: {
    name: 'Lasergesch\u00FCtz',
    icon: '\uD83D\uDD34',
    beschreibung: 'Pr\u00E4ziser Laser mit h\u00F6herer Schusskraft als die Flak.',
    kosten: { metall: 1600, kristall: 400, tritium: 0 },
    struktur: 2000, angriff: 660, anzahlWaffen: 1, schild: 80,
    bauzeitBasis: 600,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 2 },
      { typ: 'forschung', key: 'lasertechnik', level: 3 },
      { typ: 'forschung', key: 'energietechnik', level: 1 }
    ]
  },
  laserphalanx: {
    name: 'Laserphalanx',
    icon: '\uD83D\uDD3A',
    beschreibung: 'Zwei gekoppelte Lasergesch\u00FCtze mit st\u00E4rkerem Schild.',
    kosten: { metall: 3200, kristall: 1800, tritium: 0 },
    struktur: 5000, angriff: 850, anzahlWaffen: 2, schild: 180,
    bauzeitBasis: 1200,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 4 },
      { typ: 'forschung', key: 'lasertechnik', level: 4 },
      { typ: 'forschung', key: 'energietechnik', level: 3 }
    ]
  },
  teslaspule: {
    name: 'Teslaspule',
    icon: '\u26A1',
    beschreibung: 'Acht Waffensysteme mit enormer Schusskraft. Schwere Verteidigung.',
    kosten: { metall: 42000, kristall: 18000, tritium: 10000 },
    struktur: 60000, angriff: 3025, anzahlWaffen: 8, schild: 1200,
    bauzeitBasis: 4800,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 8 },
      { typ: 'forschung', key: 'plasmatechnik', level: 7 }
    ]
  },
  teslakugelwerfer: {
    name: 'Teslakugelwerfer',
    icon: '\uD83C\uDF10',
    beschreibung: 'Zw\u00F6lf Waffensysteme mit verheerender Schusskraft. Elite-Verteidigung.',
    kosten: { metall: 70000, kristall: 30000, tritium: 12000 },
    struktur: 100000, angriff: 4150, anzahlWaffen: 12, schild: 2400,
    bauzeitBasis: 7200,
    wiederaufbauChance: 0.7,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 10 },
      { typ: 'forschung', key: 'plasmatechnik', level: 10 },
      { typ: 'forschung', key: 'energietechnik', level: 9 }
    ]
  },
  kleiner_schildgenerator: {
    name: 'Kleiner Schildgenerator',
    icon: '\uD83D\uDEE1\uFE0F',
    beschreibung: 'Erh\u00F6ht im Kampf den Gesamtschild aller Verteidigungsanlagen um seinen Schildwert. <em>Kein eigener Angriff. H\u00F6chstens so viele je Planet wie deine Stufe Schildsysteme.</em>',
    kosten: { metall: 10000, kristall: 10000, tritium: 0 },
    struktur: 20000, angriff: 0, anzahlWaffen: 0, schild: 5000,
    bauzeitBasis: 1800,
    wiederaufbauChance: 0.7,
    istSchildgenerator: true,
    maxJeForschung: { key: 'schildsysteme', teiler: 1 }, /* höchstens Stufe Schildsysteme je Planet */
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 1 },
      { typ: 'forschung', key: 'schildsysteme', level: 2 }
    ]
  },
  grosser_schildgenerator: {
    name: 'Gro\u00DFer Schildgenerator',
    icon: '\uD83D\uDD30',
    beschreibung: 'Erh\u00F6ht im Kampf den Gesamtschild aller Verteidigungsanlagen um seinen Schildwert. <em>Kein eigener Angriff. H\u00F6chstens halb so viele je Planet wie deine Stufe Schildsysteme (abgerundet).</em>',
    kosten: { metall: 50000, kristall: 50000, tritium: 0 },
    struktur: 100000, angriff: 0, anzahlWaffen: 0, schild: 30000,
    bauzeitBasis: 5400,
    wiederaufbauChance: 0.7,
    istSchildgenerator: true,
    maxJeForschung: { key: 'schildsysteme', teiler: 2 }, /* höchstens Stufe Schildsysteme / 2 (abgerundet) je Planet */
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 6 },
      { typ: 'forschung', key: 'schildsysteme', level: 6 }
    ]
  }
};