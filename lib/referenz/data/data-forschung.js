/* =========================================================
   data-forschung.js — Alle Forschungen
   - +terraforming (Händler-only, Voraussetzung für Terraformer)
   - Forschungszeit verdoppelt: Energietechnik, Navigationstechnik,
     Waffensystem, Materialforschung, Schildsysteme
   ========================================================= */

const FORSCHUNGEN = {
  energietechnik: { name: 'Energietechnik', icon: '\u26A1', beschreibung: 'Erh\u00F6ht die Energieproduktion um 2 % pro Stufe.', kosten: { metall: 0, kristall: 800, tritium: 400 }, kostenFaktor: 2.0, zeitBasis: 240, zeitFaktor: 2.0, maxLevel: 10, effektProStufe: 0.02, effektLabel: 'Energie', voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 2 }] },
  geologie: { name: 'Geologie', icon: '\u26F0\uFE0F', beschreibung: 'Erh\u00F6ht die Produktion aller Minen um 2 % pro Stufe.', kosten: { metall: 2000, kristall: 1000, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 180, zeitFaktor: 2.0, maxLevel: 10, effektProStufe: 0.02, effektLabel: 'Produktion', voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 3 }] },
  /* Ökologie: Trümmerfelder erscheinen dem Forscher je Stufe 2 % größer und er birgt entsprechend mehr (oekologieFaktor) */
  oekologie: { name: 'Ökologie', icon: '🌿', beschreibung: 'Vergrößert die Trümmerfelder, die du abbaust, um 2 % pro Stufe. Du siehst die größere Menge bereits beim Anklicken des Trümmerfelds, und deine Recycler bergen entsprechend mehr.', kosten: { metall: 1000, kristall: 2000, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 180, zeitFaktor: 2.0, maxLevel: 10, effektProStufe: 0.02, effektLabel: 'Trümmerfeld', voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 3 }] },
  waffensystem: { name: 'Waffensystem', icon: '\u2694\uFE0F', beschreibung: 'Erh\u00F6ht die Schusskraft von Schiffen und Verteidigung um 10 % pro Stufe (vom Basiswert).', kosten: { metall: 1600, kristall: 400, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 360, zeitFaktor: 2.0, maxLevel: 20, effektProStufe: 0.10, effektLabel: 'Angriff', voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 2 }], kriegerBonus: true },
  materialforschung: { name: 'Materialforschung', icon: '\uD83D\uDD29', beschreibung: 'Erh\u00F6ht die Strukturpunkte von Schiffen und Verteidigung um 10 % pro Stufe (vom Basiswert).', kosten: { metall: 2000, kristall: 0, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 360, zeitFaktor: 2.0, maxLevel: 20, effektProStufe: 0.10, effektLabel: 'Struktur', voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 2 }], kriegerBonus: true },
  schildsysteme: { name: 'Schildsysteme', icon: '\uD83D\uDEE1\uFE0F', beschreibung: 'Erh\u00F6ht die Schilde von Schiffen und Verteidigung um 10 % pro Stufe (vom Basiswert).', kosten: { metall: 500, kristall: 1500, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 360, zeitFaktor: 2.0, maxLevel: 20, effektProStufe: 0.10, effektLabel: 'Schilde', voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 3 }], kriegerBonus: true },
  statik: { name: 'Statik', icon: '\uD83D\uDCD0', beschreibung: 'Reduziert die Kosten f\u00FCr Geb\u00E4ude um 2 % pro Stufe. <em>H\u00E4ndler k\u00F6nnen bis Stufe 15 forschen.</em>', kosten: { metall: 1500, kristall: 500, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 180, zeitFaktor: 2.0, maxLevel: 10, maxLevelKlasse: { haendler: 15 }, effektProStufe: 0.02, effektLabel: 'Geb\u00E4udekosten', effektInvertiert: true, voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 4 }] },
  robotik: { name: 'Robotik', icon: '\uD83E\uDD16', beschreibung: 'Reduziert die Kosten f\u00FCr Schiffe und Verteidigung um 2 % pro Stufe.', kosten: { metall: 1200, kristall: 800, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 180, zeitFaktor: 2.0, maxLevel: 10, effektProStufe: 0.02, effektLabel: 'Schiffskosten', effektInvertiert: true, voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 4 }] },
  impulstriebwerk: { name: 'Impulstriebwerk', icon: '\uD83D\uDE80', beschreibung: 'Erh\u00F6ht die Geschwindigkeit von Schiffen mit Impuls-Antrieb. Forscher erhalten +1 effektive Stufe.', kosten: { metall: 2000, kristall: 4000, tritium: 600 }, kostenFaktor: 2.0, zeitBasis: 1920, zeitFaktor: 2.0, maxLevel: 20, effektProStufe: 0.10, effektLabel: 'Geschwindigkeit', effektAnzeigeFlugzeit: true, voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 4 }] },
  triebwerkstechnik: { name: 'Triebwerkstechnik', icon: '\u2699\uFE0F', beschreibung: 'Erh\u00F6ht die Geschwindigkeit von Schiffen mit Triebwerkstechnik-Antrieb. Forscher erhalten +1 effektive Stufe.', kosten: { metall: 400, kristall: 600, tritium: 0 }, kostenFaktor: 2.0, zeitBasis: 960, zeitFaktor: 2.0, maxLevel: 20, effektProStufe: 0.10, effektLabel: 'Geschwindigkeit', effektAnzeigeFlugzeit: true, voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 2 }] },
  hyperraumantrieb: { name: 'Hyperraumantrieb', icon: '\uD83C\uDF0C', beschreibung: 'Erh\u00F6ht die Geschwindigkeit von Schiffen mit Hyperraum-Antrieb. Forscher erhalten +1 effektive Stufe.', kosten: { metall: 10000, kristall: 20000, tritium: 6000 }, kostenFaktor: 2.0, zeitBasis: 5400, zeitFaktor: 2.0, maxLevel: 20, effektProStufe: 0.10, effektLabel: 'Geschwindigkeit', effektAnzeigeFlugzeit: true, voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 5 }] },
  navigationstechnik: {
    name: 'Navigationstechnik',
    icon: '\uD83E\uDDED',
    beschreibung: 'Erlaubt die gleichzeitige Steuerung von Fl\u00FCgen. Je Stufe 1 Flottenflug und zus\u00E4tzlich 1 Spionageflug gleichzeitig.',
    kosten: { metall: 0, kristall: 400, tritium: 600 },
    kostenFaktor: 2.0,
    zeitBasis: 600,
    zeitFaktor: 2.0,
    maxLevel: 20,
    effektTyp: 'absolut',
    effektProStufe: 1,
    effektLabel: 'gleichzeitige Fl\u00FCge',
    voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 2 }]
  },
  spionagetechnik: {
    name: 'Spionagetechnik',
    icon: '\uD83D\uDD0D',
    beschreibung: 'Erm\u00F6glicht Spionagefl\u00FCge und bestimmt, wie viele Sonden ben\u00F6tigt werden, um einen vollst\u00E4ndigen Bericht zu erhalten.',
    kosten: { metall: 200, kristall: 1000, tritium: 200 },
    kostenFaktor: 2.0,
    zeitBasis: 600,
    zeitFaktor: 2.0,
    maxLevel: 20,
    effektTyp: 'absolut',
    effektProStufe: 1,
    effektLabel: 'Spionage-Stufe',
    voraussetzungen: [{ typ: 'gebaeude', key: 'forschungslabor', level: 1 }]
  },
  lasertechnik: {
    name: 'Lasertechnik',
    icon: '\uD83D\uDD26',
    beschreibung: 'Grundlagenforschung f\u00FCr Laserwaffen. <em>Kein direkter Effekt \u2013 schaltet Laser-Verteidigung und Ionentechnik frei.</em>',
    kosten: { metall: 200, kristall: 100, tritium: 0 },
    kostenFaktor: 2.0,
    zeitBasis: 600,
    zeitFaktor: 2.0,
    maxLevel: 20,
    istVoraussetzungsForschung: true,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 2 },
      { typ: 'forschung', key: 'energietechnik', level: 2 }
    ]
  },
  ionentechnik: {
    name: 'Ionentechnik',
    icon: '\u269B\uFE0F',
    beschreibung: 'Grundlagenforschung f\u00FCr Ionenwaffen. <em>Kein direkter Effekt \u2013 schaltet Zerst\u00F6rer und Ionengesch\u00FCtze frei.</em>',
    kosten: { metall: 1000, kristall: 300, tritium: 100 },
    kostenFaktor: 2.0,
    zeitBasis: 900,
    zeitFaktor: 2.0,
    maxLevel: 20,
    istVoraussetzungsForschung: true,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 4 },
      { typ: 'forschung', key: 'lasertechnik', level: 4 }
    ]
  },
  plasmatechnik: {
    name: 'Plasmatechnik',
    icon: '\uD83D\uDD25',
    beschreibung: 'Grundlagenforschung f\u00FCr Plasmawaffen. <em>Kein direkter Effekt \u2013 schaltet Tesla-Verteidigung frei.</em>',
    kosten: { metall: 2000, kristall: 4000, tritium: 1000 },
    kostenFaktor: 2.0,
    zeitBasis: 1800,
    zeitFaktor: 2.0,
    maxLevel: 20,
    istVoraussetzungsForschung: true,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 4 },
      { typ: 'forschung', key: 'lasertechnik', level: 10 },
      { typ: 'forschung', key: 'ionentechnik', level: 5 },
      { typ: 'forschung', key: 'energietechnik', level: 8 }
    ]
  },
  hyperraumtechnik: {
    name: 'Hyperraumtechnik',
    icon: '\u2728',
    beschreibung: 'Grundlagenforschung f\u00FCr Hyperraumwaffen. <em>Kein direkter Effekt \u2013 schaltet Imperialkreuzer frei.</em>',
    kosten: { metall: 0, kristall: 4000, tritium: 2000 },
    kostenFaktor: 2.0,
    zeitBasis: 2400,
    zeitFaktor: 2.0,
    maxLevel: 20,
    istVoraussetzungsForschung: true,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 7 },
      { typ: 'forschung', key: 'schildsysteme', level: 5 },
      { typ: 'forschung', key: 'energietechnik', level: 5 }
    ]
  },
  wurmlochsensor: {
    name: 'Wurmlochsensor',
    icon: '\uD83D\uDD73\uFE0F',
    beschreibung: 'Erm\u00F6glicht Wurmlochfl\u00FCge: Schiffe werden ohne Distanzstrafe durch ein Wurmloch transportiert. <em>Nur f\u00FCr Krieger. Max. 1 Stufe.</em>',
    kosten: { metall: 0, kristall: 1600000, tritium: 800000 },
    kostenFaktor: 2.0,
    zeitBasis: 259200,
    zeitFaktor: 2.0,
    maxLevel: 1,
    istVoraussetzungsForschung: true,
    klassenLimit: ['krieger'],
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 10 },
      { typ: 'forschung', key: 'energietechnik', level: 10 }
    ]
  },
  /* Forscher-Update: verdoppelt je Stufe den Laderaum der Kriegsschiffe (SCHIFFE[..].frachterweiterung) */
  frachterweiterung: {
    name: 'Frachterweiterung',
    icon: '\uD83D\uDCE6',
    beschreibung: 'Verdoppelt mit jeder Stufe den Laderaum aller Kriegsschiffe (Kleiner J\u00E4ger, Gro\u00DFer J\u00E4ger, Zerst\u00F6rer, Schlachtschiff, Imperialkreuzer): \u00D72, \u00D74, \u00D78, \u00D716, \u00D732. Terrordrohnen, Frachter und Spezialschiffe bleiben gleich. <em>Nur f\u00FCr Forscher. Max. 5 Stufen.</em>',
    kosten: { metall: 1500000, kristall: 800000, tritium: 350000 },
    kostenFaktor: 2.0,
    zeitBasis: 86400,
    zeitFaktor: 2.0,
    maxLevel: 5,
    ohneForscherRabatt: true, /* volle Kosten, kein −10 % Forscher */
    effektTyp: 'verdopplung',
    effektLabel: 'Laderaum Kriegsschiffe',
    klassenLimit: ['forscher'],
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 12 }
    ]
  },
  terraforming: {
    name: 'Terraforming',
    icon: '\uD83C\uDF0D',
    beschreibung: 'Erm\u00F6glicht die Nutzung von Terraformern: Spezialschiffe, die per Flug Planeten um zus\u00E4tzliche Baufelder erweitern. Ab Stufe 2 kostet jede Vergr\u00F6\u00DFerung 6 % weniger pro Stufe (Stufe 5: \u221224 %). <em>Nur f\u00FCr H\u00E4ndler. Max. 5 Stufen.</em>',
    kosten: { metall: 0, kristall: 1600000, tritium: 800000 },
    kostenFaktor: 1.5, /* jede Stufe 1,5 × Kosten und Zeit der Vorstufe */
    zeitBasis: 259200,
    zeitFaktor: 1.5,
    maxLevel: 5,
    effektTerraforming: true, /* Stufe 1 schaltet frei, ab Stufe 2 Rabatt (Anzeige: render-gebaeude, render-modal-info) */
    klassenLimit: ['haendler'],
    voraussetzungen: [
      { typ: 'gebaeude', key: 'forschungslabor', level: 10 },
      { typ: 'forschung', key: 'energietechnik', level: 10 }
    ]
  }
};