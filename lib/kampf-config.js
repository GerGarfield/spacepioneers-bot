'use strict';

// [Beschriftung, Minimum, Maximum, Vorgabe] – null bedeutet optionales Limit.
const felder = {
  kiAbfangSek: ['Ankunft nach KI-Rückkehr (Sek.)', 3, 120, 10],
  kiAbPunkte: ['Automatisch: KI ab Punkten', 0, 35000, 35000],
  flotteReserve: ['Freie Flottenplätze behalten', 1, 100, 1],
  kiSieg: ['Mindestens Siege (%)', 1, 100, 90],
  kiLaeufe: ['Simulationen pro Finalflotte', 1, 200, 50],
  kiFrachtMin: ['Frachter mindestens',1,100000,1],
  kiFrachtMax: ['Frachter höchstens',1,100000,100000],
  kiFrachtReserve: ['Frachter vor Ort behalten',0,100000,0],
  kiFrachtPuffer: ['Zusätzlicher Laderaum (%)',0,100,10],
  kiDeckung: ['Beuteabdeckung (%)',1,100,100],
  kiTfAbzug: ['TF-Sicherheitsabschlag (%)',0,100,25],
  kiTfSieg: ['Mit TF: mindestens Siege (%)',1,100,98],
  kiTfNetto: ['Mit TF: Mindestgewinn (RS)',1,1000000000,100000],
  kiTfDeckung: ['Mindestens bergbar (%)',1,100,90],
  kiTfNachlauf: ['Recycler-Nachlauf (Sek.)',5,60,5],
  kiWertverlust: ['Max. Ø Flottenwertverlust (%)',0,100,10],
  kiNetto: ['Mindestgewinn nach Kosten (RS)', 1, 1000000000, 1],
  kiVerlust: ['Max. Ø Schiffsverluste (RS)', 0, 1000000000, null],
  kiTritium: ['Max. Tritium je Angriff', 0, 1000000000, null],
  kiReserve: ['Tritium am Planeten behalten', 0, 1000000000, 0],
  kiAnzahl: ['Max. Schiffe je Angriff', 1, 100000, null],
  kiParallel: ['Max. KI-/Spielerangriffe im Hinflug', 1, 100, null],
  kiBerichtMin: ['Bericht höchstens (Min.)', 1, 60, 5],
  kiScanMin: ['Scanpause je Ziel (Min.)', 1, 43200, 1440],
  kiPuffer: ['Zeitpuffer pro Strecke (Sek.)', 0, 3600, 60],
  kiRadius: ['Ohne Plan: Umkreis', 1, 100, 15],
  kiPause: ['Ohne Plan: Angriffspause (Min.)', 5, 43200, 30]
};
const standard = {
  ...Object.fromEntries(Object.entries(felder).map(([k, f]) => [k, f[3]])),
  kiLimits: {}, kiNurTest: false, spielerZiele: [], inaktiveZiele: [], inaktivMinimum: 100000,
  sondenJeStartplanet: false, kiAbfang: false, kiOperation:false, kiTf:false,
  kiKontrolle:false, kiTfAndere:false, kiProMinute:false, kiNachschub:false
};

function pruefe(b, typen) {
  for (const [k, [name, min, max, vorgabe]] of Object.entries({
    ...felder, sondenProZiel: ['Sonden', 1, 9999], sondenZiel: ['Sonden-Zielbestand', 1, 100000],
    maxFlugzeitSekunden: ['Flugzeit', 1, 21600],
    maxPunkte: ['NPC-Punktegrenze', 0, 35000], inaktivMinimum:['Rohstoffe für Inaktive',1,1e12]
  })) {
    if (b[k] === undefined || (b[k] === null && vorgabe === null)) continue;
    if (!Number.isSafeInteger(b[k]) || b[k] < min || b[k] > max) return `${name}: ganze Zahl von ${min} bis ${max} eingeben.`;
  }
  for (const k of ['angreifen', 'kiNurTest', 'kiAbfang', 'spionage', 'autoSonden', 'sondenJeStartplanet',
    'kiOperation','kiTf','kiKontrolle','kiTfAndere','kiProMinute','kiNachschub']) {
    if (b[k] !== undefined && typeof b[k] !== 'boolean') return 'Ungültiger Auto-Fight-Schalter.';
  }
  if (b.kiLimits !== undefined && (!b.kiLimits || typeof b.kiLimits !== 'object' || Array.isArray(b.kiLimits) ||
      Object.entries(b.kiLimits).some(([k, n]) => !typen.includes(k) || !Number.isSafeInteger(n) || n < 0 || n > 100000))) {
    return 'Schiffslimit: leer lassen oder 0 bis 100.000 eingeben.';
  }
  if (b.angriffsSchiffe !== undefined && (!Number.isSafeInteger(b.angriffsSchiffe?.grosser_frachter) ||
      b.angriffsSchiffe.grosser_frachter < 1 || b.angriffsSchiffe.grosser_frachter > 100000)) return 'Ungültige Frachteranzahl.';
}

module.exports = { standard, felder, pruefe };
