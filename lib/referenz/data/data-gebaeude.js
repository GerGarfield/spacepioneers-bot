/* =========================================================
   data-gebaeude.js — Alle Gebäude
   - Geo/Wind: Voraussetzung = Energietechnik 6 (statt Forschungslabor 6)
   - Industriekomplex + Baureihen 2–10 (Minen + Kraftwerke)
   - Kostenfaktor Minen und Kraftwerke +0,05 (1,5→1,55 / Kristall 1,6→1,65)
   - Bauzeitfaktor Minen 1,4→1,45, Kraftwerke (auch Geothermie/Wind) 1,2→1,35
   - Androidenfabrik: Kosten linear (Basiswert × Stufe) statt × 2 je Stufe
   - Geothermie/Wind: ohnePositionsBonus (Energie-Modifikator der Position gilt nicht)
   ========================================================= */

const BUILDINGS = {
  /* =========================================================
     STANDARD-GEBÄUDE (Reihe 1)
     ========================================================= */
  metallmine: { name: 'Metallmine', icon: '\u26CF\uFE0F', beschreibung: 'Sie produziert <strong>Metall</strong> \u2013 den Grundbaustein jeder Raumfahrt-Industrie.', kosten: { metall: 60, kristall: 15, tritium: 0 }, faktor: 1.55, produktion: 30, energie: -10, output: 'metall', bauzeitBasis: 80, bauzeitFaktor: 1.45 },
  kristallmine: { name: 'Kristallmine', icon: '\uD83D\uDC8E', beschreibung: 'Sie produziert <strong>Kristall</strong> \u2013 essenziell f\u00FCr Forschung und High-Tech-Komponenten.', kosten: { metall: 48, kristall: 24, tritium: 0 }, faktor: 1.65, produktion: 20, energie: -10, output: 'kristall', bauzeitBasis: 120, bauzeitFaktor: 1.45 },
  tritiummine: { name: 'Tritiummine', icon: '\u2622\uFE0F', beschreibung: 'Sie produziert <strong>Tritium</strong> \u2013 der radioaktive Wasserstoff f\u00FCr Forschung und Flottenantriebe.', kosten: { metall: 225, kristall: 75, tritium: 0 }, faktor: 1.55, produktion: 10, energie: -20, output: 'tritium', bauzeitBasis: 200, bauzeitFaktor: 1.45 },
  kraftwerk: { name: 'Kraftwerk', icon: '\u26A1', beschreibung: 'Sie produziert <strong>Energie</strong> f\u00FCr Ihre Minen. Ohne ausreichend Energie sinkt die F\u00F6rderrate aller Rohstoffminen.', kosten: { metall: 75, kristall: 30, tritium: 0 }, faktor: 1.55, produktion: 0, energie: 20, output: null, bauzeitBasis: 150, bauzeitFaktor: 1.35, energieBonus: 0.03 },
  geothermiekraftwerk: { name: 'Geothermiekraftwerk', icon: '\uD83C\uDF0B', beschreibung: 'Ein fortschrittliches Kraftwerk, das die Erdw\u00E4rme nutzt. Produziert <strong>10 % mehr Energie</strong> als ein normales Kraftwerk. <em>Exklusiv f\u00FCr H\u00E4ndler und Forscher.</em>', kosten: { metall: 75, kristall: 30, tritium: 0 }, faktor: 1.55, produktion: 0, energie: 20, output: null, bauzeitBasis: 150, bauzeitFaktor: 1.35, energieBonus: 0.03, kraftwerkBonus: true, energieFaktor: 1.1, ohnePositionsBonus: true, klassenLimit: ['haendler', 'forscher'], voraussetzungen: [{ typ: 'forschung', key: 'energietechnik', level: 6 }] },
  windkraftwerk: { name: 'Windkraftwerk', icon: '\uD83D\uDCA8', beschreibung: 'Ein robustes Kraftwerk f\u00FCr kriegerische V\u00F6lker. Produziert <strong>dieselbe Energiemenge</strong> wie ein normales Kraftwerk. <em>Exklusiv f\u00FCr Krieger.</em>', kosten: { metall: 75, kristall: 30, tritium: 0 }, faktor: 1.55, produktion: 0, energie: 20, output: null, bauzeitBasis: 150, bauzeitFaktor: 1.35, energieBonus: 0.03, kraftwerkBonus: true, ohnePositionsBonus: true, klassenLimit: ['krieger'], voraussetzungen: [{ typ: 'forschung', key: 'energietechnik', level: 6 }] },
  produktionsanlage: { name: 'Produktionsanlage', icon: '\uD83C\uDFED', beschreibung: 'Verk\u00FCrzt die Bauzeit aller Geb\u00E4ude \u2013 je h\u00F6her die Stufe, desto st\u00E4rker.', kosten: { metall: 100, kristall: 200, tritium: 100 }, faktor: 2.0, produktion: 0, energie: 0, output: null, bauzeitBasis: 600, bauzeitFaktor: 1.5, maxLevel: 20, spezialTyp: 'bauzeit' },
  androidenfabrik: { name: 'Androidenfabrik', icon: '\uD83E\uDD16', beschreibung: 'Hochentwickelte Fabrik mit Androiden-Arbeitern. Verk\u00FCrzt die Bauzeit aller Geb\u00E4ude <strong>und Schiffe</strong>.', kosten: { metall: 640000, kristall: 320000, tritium: 128000 }, kostenTyp: 'linear', faktor: 1, produktion: 0, energie: 0, output: null, bauzeitBasis: 3600, bauzeitFaktor: 1.8, maxLevel: 20, spezialTyp: 'bauzeit-andro', voraussetzungen: [{ gebaeude: 'produktionsanlage', level: 12 }] },
  forschungslabor: { name: 'Forschungslabor', icon: '\uD83E\uDDEA', beschreibung: 'Erm\u00F6glicht Forschung und verk\u00FCrzt Forschungszeiten \u2013 je h\u00F6her, desto st\u00E4rker.', kosten: { metall: 320, kristall: 640, tritium: 160 }, faktor: 2.0, produktion: 0, energie: 0, output: null, bauzeitBasis: 600, bauzeitFaktor: 1.5, maxLevel: 20, spezialTyp: 'forschungszeit' },
  universitaet: { name: 'Universit\u00E4t', icon: '\uD83C\uDF93', beschreibung: 'Reduziert die Kosten aller Forschungen um 2,5 % pro Stufe (max. \u221225 %) und verk\u00fcrzt die Forschungszeit zus\u00e4tzlich zum Forschungslabor: Stufe 1 um 10 %, jede weitere Stufe um 8 % weniger als die vorige (Stufe 10: \u221252 %).', kosten: { metall: 348000, kristall: 772000, tritium: 160000 }, kostenTyp: 'linear', faktor: 1, produktion: 0, energie: 0, output: null, bauzeitBasis: 259200, bauzeitFaktor: 1, bauzeitTyp: 'linear', maxLevel: 10, spezialTyp: 'forschungskosten', forschungsRabatt: 0.025 },
  raumschiffswerft: { name: 'Raumschiffswerft', icon: '\uD83D\uDE80', beschreibung: 'Erm\u00F6glicht den Bau von Raumschiffen. H\u00F6here Stufen verk\u00FCrzen die Bauzeit von Schiffen.', kosten: { metall: 800, kristall: 400, tritium: 200 }, faktor: 2.0, produktion: 0, energie: 0, output: null, bauzeitBasis: 1800, bauzeitFaktor: 1.5, maxLevel: 20, statLabel: 'Schiffsbau', voraussetzungen: [{ gebaeude: 'produktionsanlage', level: 2 }] /* statt Forschungslabor 2 */ },

  /* =========================================================
     INDUSTRIEKOMPLEX (schaltet Baureihen 2–10 frei)
     ========================================================= */
  industriekompakt: {
    name: 'Industriekomplex',
    icon: '\uD83C\uDFED',
    beschreibung: 'Erschlie\u00DFt weitere Baureihen f\u00FCr Minen und Kraftwerke. Ab Lv. 2 kann eine zweite Reihe gebaut werden, jede weitere Stufe schaltet eine zus\u00E4tzliche Reihe frei. <em>Kein eigener Produktionseffekt.</em>',
    kosten: { metall: 740000, kristall: 370000, tritium: 200000 },
    faktor: 1.5,
    produktion: 0,
    energie: 0,
    output: null,
    bauzeitBasis: 172800,   /* 48 h konstant, wird durch PA + Andro reduziert */
    bauzeitFaktor: 1,
    maxLevel: 10,
    spezialTyp: 'baureihen',
    voraussetzungen: [
      { gebaeude: 'androidenfabrik', level: 2 },
      { typ: 'forschung', key: 'materialforschung', level: 10 }
    ]
  }
};

/* =========================================================
   BAUREIHEN 2–10
   Alle Minen + Kraftwerke erhalten eine Reihe-N-Variante mit
   identischen Werten zu Reihe 1 (Kosten, Produktion, Energie,
   Bauzeit). Zus\u00E4tzliche Voraussetzung: Industriekomplex >= N.
   Bestehende Voraussetzungen der Reihe-1-Variante bleiben erhalten.
   ========================================================= */
(function () {
  const roemisch = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const typen = ['metallmine', 'kristallmine', 'tritiummine', 'kraftwerk', 'geothermiekraftwerk', 'windkraftwerk'];
  for (let reihe = 2; reihe <= 10; reihe++) {
    for (const typ of typen) {
      const basis = BUILDINGS[typ];
      if (!basis) continue;
      const key = typ + '_' + reihe;
      const komplexReq = { gebaeude: 'industriekompakt', level: reihe };
      BUILDINGS[key] = {
        ...basis,
        name: basis.name + ' ' + roemisch[reihe],
        voraussetzungen: [komplexReq, ...(basis.voraussetzungen || [])]
      };
    }
  }
})();

/* Minen (Metall, Kristall, Tritium, alle Baureihen): ab dieser Stufe steigt die Bauzeit nicht mehr –
   jede höhere Stufe dauert so lange wie diese (bauzeitRK, formeln-gebaeude.js) */
const MINEN_BAUZEIT_MAX_STUFE = 40;
