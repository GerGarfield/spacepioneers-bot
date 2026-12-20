/* =========================================================
   data-schiffe.js — Alle Schiffe
   - +terraformer (Händler-only, verbraucht sich bei Terraforming)
   ========================================================= */

const SCHIFFE = {
  /* ============ Zivile Schiffe ============ */
  solarsatellit: {
    name: 'Solarsatellit', icon: '\u2600\uFE0F',
    beschreibung: 'Ein Satellit, der Sonnenenergie sammelt und dem Planeten Energie liefert.',
    kosten: { metall: 2500, kristall: 600, tritium: 0 },
    struktur: 2500, angriff: 0, schild: 0, energie: 33,
    bauzeitBasis: 1440,
    antrieb: 'impuls',
    voraussetzungen: [{ typ: 'gebaeude', key: 'raumschiffswerft', level: 1 }]
  },
  kolonieschiff: {
    name: 'Kolonieschiff', icon: '\uD83D\uDEF8',
    beschreibung: 'Ein gro\u00DFes Schiff zur Besiedelung neuer Planeten.',
    kosten: { metall: 12000, kristall: 18000, tritium: 7500 },
    struktur: 25000, angriff: 50, anzahlWaffen: 2, schild: 800, energie: 0,
    ladekapazitaet: 5000, geschwindigkeit: 2500, antrieb: 'impuls', verbrauchProParsec: 216, bauzeitBasis: 7200,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 4 },
      { typ: 'forschung', key: 'impulstriebwerk', level: 4 }
    ]
  },
  frachtschiff: {
    name: 'Kleines Frachtschiff', icon: '\uD83D\uDCE6',
    beschreibung: 'Ein kleines Frachtschiff f\u00FCr den Transport von Ressourcen zwischen Planeten.',
    kosten: { metall: 2500, kristall: 1500, tritium: 0 },
    struktur: 4000, angriff: 60, anzahlWaffen: 1, schild: 120,
    ladekapazitaet: 5000, geschwindigkeit: 5000, antrieb: 'triebwerkstechnik', verbrauchProParsec: 2.88, bauzeitBasis: 2400,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 2 },
      { typ: 'forschung', key: 'triebwerkstechnik', level: 2 }
    ]
  },
  grosser_frachter: {
    name: 'Mittleres Frachtschiff', icon: '\uD83D\uDE9A',
    beschreibung: 'Ein mittleres Frachtschiff mit deutlich gr\u00F6\u00DFerem Laderaum.',
    kosten: { metall: 7000, kristall: 3000, tritium: 0 },
    struktur: 10000, angriff: 120, anzahlWaffen: 1, schild: 250,
    ladekapazitaet: 25000, geschwindigkeit: 7500, antrieb: 'triebwerkstechnik', verbrauchProParsec: 3.84, bauzeitBasis: 4800,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 3 },
      { typ: 'forschung', key: 'triebwerkstechnik', level: 4 }
    ]
  },
  riesenfrachter: {
    name: 'Gro\u00DFer Transporter', icon: '\uD83D\uDE9B',
    beschreibung: 'Ein gigantischer Frachter. <em>Exklusiv f\u00FCr H\u00E4ndler.</em>',
    kosten: { metall: 45000, kristall: 15000, tritium: 0 },
    struktur: 60000, angriff: 180, anzahlWaffen: 1, schild: 1500,
    ladekapazitaet: 250000, geschwindigkeit: 10000, antrieb: 'impuls', verbrauchProParsec: 3.6, bauzeitBasis: 9600,
    klassenLimit: ['haendler'],
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 8 },
      { typ: 'forschung', key: 'impulstriebwerk', level: 7 }
    ]
  },
  spionagesonde: {
    name: 'Spionagesonde', icon: '\uD83D\uDD0D',
    beschreibung: 'Eine kleine, unbewaffnete Sonde zur Spionage fremder Planeten. Kehrt nach dem Bericht zur\u00FCck. Ben\u00F6tigt keinen Treibstoff.',
    kosten: { metall: 0, kristall: 500, tritium: 100 },
    struktur: 200, angriff: 0, schild: 0, energie: 0,
    ladekapazitaet: 0,
    geschwindigkeit: 750000,
    antrieb: 'triebwerkstechnik',
    verbrauchProParsec: 0,
    bauzeitBasis: 600,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 1 },
      { typ: 'forschung', key: 'spionagetechnik', level: 2 }
    ]
  },

  /* ============ Kampfschiffe ============ */
  kleiner_jaeger: {
    name: 'Kleiner J\u00E4ger', icon: '\uD83D\uDEE9\uFE0F',
    beschreibung: 'Ein wendiger J\u00E4ger f\u00FCr den Nahkampf und zur Massenproduktion.',
    kosten: { metall: 2500, kristall: 1500, tritium: 0 },
    struktur: 4000, angriff: 1000, anzahlWaffen: 1, schild: 100,
    ladekapazitaet: 50, geschwindigkeit: 12500, frachterweiterung: true,
    antrieb: 'triebwerkstechnik', verbrauchProParsec: 0.86,
    bauzeitBasis: 1800,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 1 },
      { typ: 'forschung', key: 'triebwerkstechnik', level: 1 }
    ]
  },
  grosser_jaeger: {
    name: 'Gro\u00DFer J\u00E4ger', icon: '\uD83D\uDEE0\uFE0F',
    beschreibung: 'Ein schwererer J\u00E4ger mit besserer Panzerung und h\u00F6herer Feuerkraft.',
    kosten: { metall: 5500, kristall: 3500, tritium: 0 },
    struktur: 9000, angriff: 2475, anzahlWaffen: 1, schild: 260,
    ladekapazitaet: 100, geschwindigkeit: 10000, frachterweiterung: true,
    antrieb: 'impuls', verbrauchProParsec: 2.52,
    bauzeitBasis: 3600,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 3 },
      { typ: 'forschung', key: 'materialforschung', level: 2 },
      { typ: 'forschung', key: 'impulstriebwerk', level: 2 }
    ]
  },
  zerstoerer: {
    name: 'Zerst\u00F6rer', icon: '\uD83D\uDEA2',
    beschreibung: 'Ein mittleres Kriegsschiff mit zwei Waffensystemen.',
    kosten: { metall: 18000, kristall: 8000, tritium: 1500 },
    struktur: 26000, angriff: 3250, anzahlWaffen: 2, schild: 300,
    ladekapazitaet: 800, geschwindigkeit: 15000, frachterweiterung: true,
    antrieb: 'impuls', verbrauchProParsec: 7.92,
    bauzeitBasis: 7200,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 5 },
      { typ: 'forschung', key: 'ionentechnik', level: 2 },
      { typ: 'forschung', key: 'impulstriebwerk', level: 4 }
    ]
  },
  schlachtschiff: {
    name: 'Schlachtschiff', icon: '\uD83D\uDEA2',
    beschreibung: 'Ein schweres Kriegsschiff mit vier Waffensystemen.',
    kosten: { metall: 35000, kristall: 25000, tritium: 0 },
    struktur: 60000, angriff: 4400, anzahlWaffen: 4, schild: 900,
    ladekapazitaet: 1500, geschwindigkeit: 10000, frachterweiterung: true,
    antrieb: 'hyperraum', verbrauchProParsec: 9.63,
    bauzeitBasis: 9600,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 7 },
      { typ: 'forschung', key: 'hyperraumantrieb', level: 4 }
    ]
  },
  imperialkreuzer: {
    name: 'Imperialkreuzer', icon: '\uD83D\uDEF8',
    beschreibung: 'Ein Elite-Kriegsschiff mit sechs Waffensystemen und massivem Schild.',
    kosten: { metall: 75000, kristall: 35000, tritium: 10000 },
    struktur: 110000, angriff: 6200, anzahlWaffen: 6, schild: 2000,
    ladekapazitaet: 2000, geschwindigkeit: 8000, frachterweiterung: true,
    antrieb: 'hyperraum', verbrauchProParsec: 20.25,
    bauzeitBasis: 14400,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 9 },
      { typ: 'forschung', key: 'hyperraumantrieb', level: 6 },
      { typ: 'forschung', key: 'hyperraumtechnik', level: 5 }
    ]
  },
  recycler: {
    name: 'Recycler', icon: '\uD83D\uDD27',
    beschreibung: 'Ein Frachter zur Bergung von Tr\u00FCmmerfeldern nach K\u00E4mpfen. Der Laderaum entspricht der Recyclekapazit\u00E4t.',
    kosten: { metall: 12000, kristall: 6000, tritium: 1500 },
    struktur: 18000, angriff: 150, anzahlWaffen: 1, schild: 100,
    ladekapazitaet: 25000, geschwindigkeit: 3000,
    antrieb: 'triebwerkstechnik', verbrauchProParsec: 33.6,
    bauzeitBasis: 3600,
    istRecycler: true,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 4 },
      { typ: 'forschung', key: 'triebwerkstechnik', level: 4 }
    ]
  },
  terrordrohne: {
    name: 'Terrordrohne', icon: '\uD83D\uDCA5',
    beschreibung: 'Eine Selbstmord-Drohne, die nach der ersten Kampfrunde explodiert. Verursacht hohen Schaden, \u00FCberlebt aber keinen Kampf. Kehrt nur bei leerem Ziel zur\u00FCck.',
    kosten: { metall: 800, kristall: 400, tritium: 0 },
    struktur: 1200, angriff: 1800, anzahlWaffen: 1, schild: 0,
    ladekapazitaet: 50, geschwindigkeit: 18000,
    antrieb: 'hyperraum', verbrauchProParsec: 0.3,
    bauzeitBasis: 1200,
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 6 },
      { typ: 'forschung', key: 'hyperraumantrieb', level: 3 }
    ]
  },

  /* ============ Klassen-Schiffe ============ */
  megarecycler: {
    name: 'Megarecycler', icon: '\u267B\uFE0F',
    beschreibung: 'Ein gigantischer Recycler f\u00FCr gro\u00DFe Tr\u00FCmmerfelder. <em>Exklusiv f\u00FCr Krieger. Verh\u00E4lt sich wie ein Recycler.</em>',
    kosten: { metall: 100000, kristall: 50000, tritium: 10000 },
    struktur: 150000, angriff: 200, anzahlWaffen: 2, schild: 1000,
    ladekapazitaet: 250000, geschwindigkeit: 6000,
    antrieb: 'impuls', verbrauchProParsec: 28.8,
    bauzeitBasis: 14400,
    istRecycler: true,
    klassenLimit: ['krieger'],
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 8 },
      { typ: 'forschung', key: 'impulstriebwerk', level: 7 }
    ]
  },
  mutterschiff: {
    name: 'Mutterschiff', icon: '\uD83D\uDEF8',
    beschreibung: 'Ein gigantisches Tr\u00E4gerschiff. Kann per Wurmloch Schiffe mit bis zu 60 Mio. Strukturpunkten transportieren (je Mutterschiff), ohne selbst zu k\u00E4mpfen; sein Laderaum z\u00E4hlt dabei nicht f\u00FCr die Beute. Bei einem Wurmlochflug ist es unverwundbar; bei einem normalen Flug k\u00E4mpft es mit. Stationiert verteidigt es normal. <em>Exklusiv f\u00FCr Krieger.</em>',
    kosten: { metall: 3000000, kristall: 2000000, tritium: 800000 },
    struktur: 5000000, angriff: 18000, anzahlWaffen: 100, schild: 50000,
    ladekapazitaet: 1000000, geschwindigkeit: 5000,
    antrieb: 'hyperraum', verbrauchProParsec: 36.0,
    bauzeitBasis: 86400,
    istMutterschiff: true,
    wurmlochKapazitaet: 60000000, /* Struktur, die EIN Mutterschiff per Wurmloch mitnimmt (je Mutterschiff in der Flotte) */
    klassenLimit: ['krieger'],
    voraussetzungen: [
      { typ: 'forschung', key: 'navigationstechnik', level: 8 },
      { typ: 'forschung', key: 'hyperraumantrieb', level: 7 },
      { typ: 'forschung', key: 'materialforschung', level: 10 },
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 12 }
    ]
  },
  terraformer: {
    name: 'Terraformer',
    icon: '\uD83C\uDF0D',
    beschreibung: 'Ein Spezialschiff, das Planeten durch gezielte Atmosph\u00E4renmanipulation um zus\u00E4tzliche Baufelder erweitert. Wird bei der Terraforming-T\u00E4tigkeit verbraucht. <em>Exklusiv f\u00FCr H\u00E4ndler.</em>',
    kosten: { metall: 100000, kristall: 50000, tritium: 25000 },
    struktur: 15000, angriff: 0, anzahlWaffen: 0, schild: 200,
    ladekapazitaet: 0,
    geschwindigkeit: 3000,
    antrieb: 'hyperraum', verbrauchProParsec: 30,
    bauzeitBasis: 3600,
    istTerraformer: true,
    verbrauchtSich: true,
    klassenLimit: ['haendler'],
    voraussetzungen: [
      { typ: 'gebaeude', key: 'raumschiffswerft', level: 12 },
      { typ: 'forschung', key: 'hyperraumantrieb', level: 7 },
      { typ: 'forschung', key: 'terraforming', level: 1 }
    ]
  }
};