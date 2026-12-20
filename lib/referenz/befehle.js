/* =========================================================
   befehle.js — Zentraler Eingang für alle Spieleraktionen
   

   Jede Aktion eines Spielers ist ein Befehl { typ, daten }.
   befehlAusfuehren(spielerId, befehl)
     1. prüft, ob der Spieler existiert und der Befehl bekannt ist,
     2. prüft alle Eingaben streng (Typ, Wertebereich, Besitz),
     3. führt die Aktion im Kontext dieses Spielers aus (mitSpieler),
     4. liefert immer ein Ergebnis { ok, grund?, ... } — bei Bedarf als Promise.
   Die Spieler-ID kommt nie aus den Befehlsdaten, sondern vom Aufrufer
   (im Browser: der lokale Spieler, auf dem Server: die angemeldete Verbindung).
   So kann niemand im Namen eines anderen handeln.

   Im Browser:  befehl(typ, daten)  →  Promise<Ergebnis>
     läuft über BEFEHL_TRANSPORT. Jetzt lokal; für den Server wird nur
     senden() ersetzt (z. B. per WebSocket), der Server ruft dann
     befehlAusfuehren(verbindung.spielerId, befehl) auf.

   Admin-Funktionen stehen in admin.js (Admin-Befehle nur für Spieler in
   ADMIN_SPIELER_IDS, Prüfung _nurAdmin), das Merken der Flugziele (_mitAnflug)
   in anfluege.js; beide werden vor dieser Datei geladen.
   Jeder Befehl zählt als Aktivität (inaktiv.js).
   ========================================================= */

/* ---------- Eingabeprüfung ----------
   Feldtypen; ein '?' am Ende macht das Feld optional. */
const _BEFEHL_ID_MUSTER = /^[A-Za-z0-9_:.\-]{1,100}$/;

const BEFEHL_FELDTYPEN = {
  gebaeude:     v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(BUILDINGS, v),
  forschung:    v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(FORSCHUNGEN, v),
  schiff:       v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(SCHIFFE, v),
  verteidigung: v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(VERTEIDIGUNG, v),
  klasse:       v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(KLASSEN, v),
  ressource:    v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(HANDEL_RESSOURCEN, v),
  werftModus:   v => typeof v === 'string' && Object.prototype.hasOwnProperty.call(WERFT_LIEFER_MODI, v),
  transportModus: v => v === 'transport' || v === 'stationieren' || v === 'lieferung', /* Lieferung an andere Spieler */
  menge:        v => Number.isInteger(v) && v >= 1 && v <= 1000000000,
  prozent:      v => Number.isInteger(v) && v >= 1 && v <= 100,
  mine:         v => istMine(v),                 /* Minenleistung: nur Gebäude mit Produktion */
  minenProzent: v => minenLeistungGueltig(v),    /* 0, 10, … 100 */
  /* Fluggeschwindigkeit: jeder einfache Wert ist zugelassen; die Startfunktionen
     setzen alles außer 10, 20 … 100 auf 100 % (flugGeschwindigkeitProzent) */
  flugProzent:  v => typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean',
  delta:        v => v === -1 || v === 1,
  rang:         v => Number.isInteger(v) && v >= 0 && v <= 10,
  steuer:       v => Number.isInteger(v) && v >= 0 && v <= 10,   /* Allianzsteuer in % */
  diploTyp:     v => v === 'nap' || v === 'buendnis' || v === 'frieden', /* Allianzdiplomatie */
  pos:          v => Number.isInteger(v) && v >= 1 && v <= 15,
  stufe:        v => Number.isInteger(v) && v >= 0 && v <= 1000,
  stufenArt:    v => v === 'gebaeude' || v === 'forschung',
  stunden:      v => Number.isInteger(v) && v >= 0 && v <= 168,
  sammelMinuten: v => sammelsaveflugMinutenGueltig(v),
  bool:         v => typeof v === 'boolean',
  id:           v => typeof v === 'string' && _BEFEHL_ID_MUSTER.test(v),
  idListe:      v => Array.isArray(v) && v.length <= 500 && v.every(x => typeof x === 'string' && _BEFEHL_ID_MUSTER.test(x)),
  name:         v => typeof v === 'string' && v.trim().length >= 1 && v.length <= 40,
  text80:       v => typeof v === 'string' && v.length <= 80,
  text500:      v => typeof v === 'string' && v.length <= 500,
  text2000:     v => typeof v === 'string' && v.length <= 2000,
  text5000:     v => typeof v === 'string' && v.length <= 5000,
  sys:          v => typeof v === 'string' && /^sys_\d{1,3}_\d{1,3}$/.test(v) && !!(state.universum && state.universum.systeme && state.universum.systeme[v]),
  eigenerPlanet: v => typeof v === 'string' && !!(state.planeten && Object.prototype.hasOwnProperty.call(state.planeten, v)),
  schiffe:      v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length >= 1 &&
                     Object.keys(v).every(k => Object.prototype.hasOwnProperty.call(SCHIFFE, k) && Number.isInteger(v[k]) && v[k] >= 1 && v[k] <= 100000000),
  ressourcen:   v => !!v && typeof v === 'object' && !Array.isArray(v) &&
                     Object.keys(v).every(k => (k === 'metall' || k === 'kristall' || k === 'tritium') && Number.isFinite(v[k]) && v[k] >= 0 && v[k] <= 1e15)
};

function _befehlDatenPruefen(felder, daten) {
  if (!daten || typeof daten !== 'object' || Array.isArray(daten)) return { ok: false, grund: 'Ungültige Befehlsdaten.' };
  const sauber = {};
  for (const name in felder) {
    const typ = felder[name].replace(/\?$/, '');
    const optional = felder[name].endsWith('?');
    const v = daten[name];
    if (v === undefined || v === null) {
      if (optional) continue;
      return { ok: false, grund: `Angabe fehlt: ${name}.` };
    }
    const pruefer = BEFEHL_FELDTYPEN[typ];
    if (!pruefer || !pruefer(v)) return { ok: false, grund: `Ungültige Angabe: ${name}.` };
    sauber[name] = v;
  }
  for (const name in daten) {
    if (!Object.prototype.hasOwnProperty.call(felder, name)) return { ok: false, grund: `Unbekannte Angabe: ${name}.` };
  }
  return { ok: true, daten: sauber };
}

/* Ergebnisse der bestehenden Funktionen vereinheitlichen */
function _befehlErgebnis(r) {
  if (r && typeof r.then === 'function') return r.then(_befehlErgebnis);
  if (r === undefined || r === true) return { ok: true };
  if (r === false || r === null) return { ok: false, grund: 'Aktion nicht möglich.' };
  if (typeof r === 'number') return { ok: true, anzahl: r };
  if (typeof r === 'object') {
    if (typeof r.ok === 'boolean') return r;
    if (typeof r.erfolg === 'boolean') {
      const { erfolg, nachricht, ...rest } = r;
      return erfolg ? { ok: true, nachricht, ...rest } : { ok: false, grund: nachricht || 'Aktion nicht möglich.', ...rest };
    }
  }
  return { ok: true, wert: r };
}

/* ---------- Befehlsliste ----------
   felder: Eingaben und ihre Typen
   aus(d, ich): führt die Aktion im Kontext des Spielers aus
   erlaubt(): optionale Zusatzprüfung, liefert true oder einen Grund */
const BEFEHLE = {
  /* Bau, Forschung, Werft, Verteidigung (aktiver Planet) */
  bauen:                        { felder: { key: 'gebaeude' }, aus: d => starteBau(d.key) },
  bauAbbrechen:                 { felder: {}, aus: () => abbrechenBau() },
  abreissen:                    { felder: { key: 'gebaeude' }, aus: d => starteAbriss(d.key) }, /* eine Stufe zurückbauen, Prüfung in gebaeudeAbrissSperre */
  forschen:                     { felder: { key: 'forschung' }, aus: d => starteForschung(d.key) },
  forschungAbbrechen:           { felder: {}, aus: () => abbrechenForschung() },
  schiffeBauen:                 { felder: { key: 'schiff', menge: 'menge' }, aus: d => starteSchiffBau(d.key, d.menge) },
  schiffAuftragAbbrechen:       { felder: {}, aus: () => abbrechenSchiffAuftrag() },
  schiffQueueAbbrechen:         { felder: {}, aus: () => abbrechenSchiffQueue() },
  verteidigungBauen:            { felder: { key: 'verteidigung', menge: 'menge' }, aus: d => starteVerteidigungBau(d.key, d.menge) },
  verteidigungAuftragAbbrechen: { felder: {}, aus: () => abbrechenVerteidigungAuftrag() },
  verteidigungQueueAbbrechen:   { felder: {}, aus: () => abbrechenVerteidigungQueue() },

  /* Spieler und Planeten */
  klasseWaehlen:     { felder: { klasse: 'klasse' }, erlaubt: () => !state.klasse || 'Die Klasse ist bereits gewählt.', aus: d => waehleKlasse(d.klasse) },
  spielerUmbenennen: { felder: { name: 'name' }, aus: d => benenneSpielerUm(d.name) },
  planetUmbenennen:  { felder: { planet: 'eigenerPlanet', name: 'name' }, aus: d => benennePlanetUm(d.planet, d.name) },
  planetWechseln:    { felder: { planet: 'eigenerPlanet' }, aus: d => wechsleAktivenPlaneten(d.planet) },
  planetVerschieben: { felder: { planet: 'eigenerPlanet', delta: 'delta' }, aus: d => verschiebePlanetReihenfolge(d.planet, d.delta) },
  planetLoeschen:    { felder: { planet: 'eigenerPlanet' }, aus: d => loeschePlanet(d.planet) },
  minenLeistung:     { felder: { planet: 'eigenerPlanet', key: 'mine', prozent: 'minenProzent' }, aus: d => setzeMinenLeistung(d.planet, d.key, d.prozent) }, /* formeln-gebaeude.js */

  /* Flotten (Start ist der aktive Planet, außer wo angegeben) */
  transport:     { felder: { schiffe: 'schiffe', zielSys: 'sys', zielPos: 'pos', hinfracht: 'ressourcen?', rueckfracht: 'ressourcen?', modus: 'transportModus', wurmloch: 'bool?', hinMax: 'bool?', rueckMax: 'bool?', geschwindigkeit: 'flugProzent?' }, /* Fracht „Max“, Geschwindigkeit */
                   aus: (d, ich) => _mitAnflug(d, 'transport', starteTransport(ich, d.schiffe, d.zielSys, d.zielPos, d.hinfracht || null, d.rueckfracht || null, d.modus, !!d.wurmloch, { hinMax: d.hinMax === true, rueckMax: d.rueckMax === true, geschwindigkeit: d.geschwindigkeit })) },
  angriff:       { felder: { schiffe: 'schiffe', zielSys: 'sys', zielPos: 'pos', wurmloch: 'bool?', kapitulation: 'bool?', geschwindigkeit: 'flugProzent?' },
                   aus: (d, ich) => _mitAnflug(d, 'angriff', starteAngriff(ich, d.schiffe, d.zielSys, d.zielPos, !!d.wurmloch, { kapitulation: d.kapitulation === true, geschwindigkeit: d.geschwindigkeit })) }, /* Kapitulationsangebot */
  recyclen:      { felder: { schiffe: 'schiffe', zielSys: 'sys', zielPos: 'pos', wurmloch: 'bool?', geschwindigkeit: 'flugProzent?' },
                   aus: (d, ich) => _mitAnflug(d, 'recyclen', starteRecyclen(ich, d.schiffe, d.zielSys, d.zielPos, !!d.wurmloch, { geschwindigkeit: d.geschwindigkeit })) },
  saveflug:      { felder: { schiffe: 'schiffe', zielSys: 'sys', zielPos: 'pos', prozent: 'prozent', wurmloch: 'bool?', startPlanet: 'eigenerPlanet?' },
                   aus: (d, ich) => _mitAnflug(d, 'saveflug', starteSaveflug(ich, d.schiffe, d.zielSys, d.zielPos, d.prozent, !!d.wurmloch, d.startPlanet)) },
  sammelsaveflug: { felder: { minuten: 'sammelMinuten' }, aus: (d, ich) => starteSammelsaveflug(ich, d.minuten) },
  kolonisieren:  { felder: { zielSys: 'sys', zielPos: 'pos', fracht: 'ressourcen?', geschwindigkeit: 'flugProzent?' },
                   aus: (d, ich) => _mitAnflug(d, 'kolonisieren', starteKolonisierung(ich, d.zielSys, d.zielPos, d.fracht, d.geschwindigkeit)) },
  terraforming:  { felder: { zielSys: 'sys', zielPos: 'pos', geschwindigkeit: 'flugProzent?' }, aus: (d, ich) => _mitAnflug(d, 'terraforming', starteTerraforming(ich, d.zielSys, d.zielPos, d.geschwindigkeit)) },
  spionage:      { felder: { zielSys: 'sys', zielPos: 'pos', sonden: 'menge', startPlanet: 'eigenerPlanet?', geschwindigkeit: 'flugProzent?' },
                   aus: (d, ich) => _mitAnflug(d, 'spionage', starteSpionage(ich, d.zielSys, d.zielPos, d.sonden, null, d.startPlanet, d.geschwindigkeit)) },
  hallOfFame:        { felder: {}, aus: () => hallOfFameUebersicht() },            /* halloffame.js */
  hallOfFameBericht: { felder: { id: 'id' }, aus: d => hallOfFameBericht(d.id) },
  flugAbbrechen: { felder: { flotteId: 'id' }, aus: (d, ich) => brichFlugAb(d.flotteId, ich) },

  /* Handel */
  angebotErstellen:     { felder: { ressource: 'ressource', menge: 'menge', preis: 'menge' }, aus: d => erstelleAngebot(d.ressource, d.menge, d.preis) },
  angebotStornieren:    { felder: { id: 'id' }, aus: d => storniereAngebot(d.id) },
  angebotKaufen:        { felder: { id: 'id' }, aus: (d, ich) => kaufeAngebot(d.id, ich) },
  /* Namen aus Spielersicht: postenKauft = der Posten kauft vom Spieler */
  anPostenVerkaufen:    { felder: { ressource: 'ressource', menge: 'menge' }, aus: d => postenKauft(d.ressource, d.menge) },
  vomPostenKaufen:      { felder: { ressource: 'ressource', menge: 'menge' }, aus: d => postenVerkauft(d.ressource, d.menge) },
  kaufgesuchErstellen:  { felder: { ressource: 'ressource', menge: 'menge', maxPreis: 'menge' }, aus: d => erstelleKaufgesuch(d.ressource, d.menge, d.maxPreis) },
  kaufgesuchStornieren: { felder: { id: 'id' }, aus: d => storniereKaufgesuch(d.id) },
  /* Planetenvergrößerung (terraformerhandel.js); planet = der bestätigte ausgewählte Planet */
  terraformerEinlagern:     { felder: { anzahl: 'menge', preis: 'ressourcen' }, aus: d => terraformerEinlagern(d.anzahl, d.preis) },
  terraformerPreisAendern:  { felder: { preis: 'ressourcen' }, aus: d => terraformerPreisAendern(d.preis) },
  terraformerZurueckziehen: { felder: { anzahl: 'menge' }, aus: d => terraformerZurueckziehen(d.anzahl) },
  terraformerAbholen:       { felder: {}, aus: () => terraformerGuthabenAbholen() },
  planetVergroessern:       { felder: { haendler: 'id', planet: 'eigenerPlanet' }, aus: (d, ich) => planetVergroessernKaufen(d.haendler, d.planet, ich) },

  /* Urlaub und Einstellungen */
  urlaubStarten:    { felder: {}, aus: () => starteUrlaub() },
  urlaubBeenden:    { felder: {}, aus: () => beendeUrlaub() },
  einstellungSonden: { felder: { anzahl: 'menge' }, aus: d => setzeSpionageSondenStandard(d.anzahl) },
  einstellungWerft:  { felder: { modus: 'werftModus' }, aus: d => setzeWerftLieferModus(d.modus) },
  systemNotiz:       { felder: { sys: 'sys', text: 'text500' }, aus: d => systemNotizSetzen(d.sys, d.text) }, /* leerer Text löscht */

  /* Nachrichten und Chat */
  nachrichtLoeschen:   { felder: { id: 'id' }, aus: d => loescheNachricht(d.id) },
  nachrichtenLoeschen: { felder: { ids: 'idListe' }, aus: d => loescheNachrichten(d.ids) },
  nachrichtGelesen:    { felder: { id: 'id' }, aus: d => markiereNachrichtGelesen(d.id) },
  privatNachricht:     { felder: { an: 'id', betreff: 'text80?', text: 'text2000' }, aus: d => sendePrivatNachricht(d.an, d.betreff || '', d.text) },
  chatSenden:          { felder: { text: 'text2000' }, aus: d => globalChatSenden(d.text) },
  supportSenden:       { felder: { betreff: 'text80?', text: 'text2000' }, aus: d => sendeSupportNachricht(d.betreff || '', d.text) },

  /* Administration */
  adminKiDetail:       { felder: { ki: 'id' }, erlaubt: _nurAdmin, aus: d => adminKiDetail(d.ki) },
  adminAngriffsLog:    { felder: {}, erlaubt: _nurAdmin, aus: () => adminAngriffsLog() }, /* angriffslimit.js */
  adminRohstoffLog:    { felder: {}, erlaubt: _nurAdmin, aus: () => adminRohstoffLog() }, /* rohstofflog.js */
  adminRundschreiben:  { felder: { betreff: 'text80?', text: 'text2000' }, erlaubt: _nurAdmin, aus: d => sendeRundschreiben(d.betreff || '', d.text) },
  adminNewsHinzufuegen: { felder: { titel: 'text80', text: 'text2000' }, erlaubt: _nurAdmin, aus: d => newsHinzufuegen(d.titel, d.text) },
  adminNewsLoeschen:   { felder: { id: 'id' }, erlaubt: _nurAdmin, aus: d => newsLoeschen(d.id) },
  adminInaktiveSpieler: { felder: {}, erlaubt: _nurAdmin, aus: () => adminInaktiveSpieler() }, /* inaktiv.js */
  adminSpielerLoeschen: { felder: { spieler: 'id' }, erlaubt: _nurAdmin, aus: (d, ich) => adminSpielerLoeschen(d.spieler, ich) },
  adminPlanetSetzen:   { felder: { spieler: 'id', zielSys: 'sys', zielPos: 'pos', extra: 'ressourcen?' }, erlaubt: _nurAdmin,
                         aus: d => adminPlanetSetzen(d.spieler, d.zielSys, d.zielPos, d.extra) },
  adminSpielerStufen:  { felder: { spieler: 'id' }, erlaubt: _nurAdmin, aus: d => adminSpielerStufen(d.spieler) },
  adminPlanetBaufelder: { felder: { spieler: 'id', planet: 'id?', felder: 'stufe', grund: 'text500?' }, erlaubt: _nurAdmin,
                         aus: d => adminPlanetBaufelder(d.spieler, d.planet || null, d.felder, d.grund || '') },
  adminRohstoffeSchenken: { felder: { spieler: 'id', planet: 'id?', ressourcen: 'ressourcen', grund: 'text500?' }, erlaubt: _nurAdmin,
                         aus: d => adminRohstoffeSchenken(d.spieler, d.planet || null, d.ressourcen, d.grund || '') },
  adminKiRaidpause:    { felder: { stunden: 'stunden' }, erlaubt: _nurAdmin, aus: d => adminKiRaidpause(d.stunden) },
  adminKlasseWechseln: { felder: { spieler: 'id', klasse: 'klasse', anwenden: 'bool?' }, erlaubt: _nurAdmin, aus: d => adminKlasseWechseln(d.spieler, d.klasse, d.anwenden === true) },
  adminStufeSetzen:    { felder: { spieler: 'id', art: 'stufenArt', key: 'id', stufe: 'stufe', planet: 'id?' }, erlaubt: _nurAdmin,
                         aus: d => adminStufeAendern(d.spieler, d.art, d.key, d.stufe, d.planet || null, true) },

  /* Allianz — die handelnde Spieler-ID ist immer der Absender.
     Längen grob begrenzt, die genauen Regeln (z. B. Name ab 3 Zeichen) prüft allianz.js */
  allianzGruenden:            { felder: { name: 'text80', beschreibung: 'text2000?' }, aus: (d, ich) => allianzGruenden(ich, d.name, d.beschreibung || '') },
  allianzBewerben:            { felder: { allianz: 'id', nachricht: 'text500?' }, aus: (d, ich) => allianzBewerben(ich, d.allianz, d.nachricht || '') },
  allianzEinladen:            { felder: { allianz: 'id', ziel: 'text80' }, aus: (d, ich) => allianzEinladen(ich, d.allianz, d.ziel) },
  allianzBewerbungAnnehmen:   { felder: { allianz: 'id', bewerber: 'id' }, aus: (d, ich) => allianzBewerbungAnnehmen(ich, d.allianz, d.bewerber) },
  allianzBewerbungAblehnen:   { felder: { allianz: 'id', bewerber: 'id' }, aus: (d, ich) => allianzBewerbungAblehnen(ich, d.allianz, d.bewerber) },
  allianzEinladungAnnehmen:   { felder: { allianz: 'id' }, aus: (d, ich) => allianzEinladungAnnehmen(ich, d.allianz) },
  allianzEinladungAblehnen:   { felder: { allianz: 'id' }, aus: (d, ich) => allianzEinladungAblehnen(ich, d.allianz) },
  allianzNameAendern:         { felder: { allianz: 'id', name: 'text80' }, aus: (d, ich) => allianzNameAendern(ich, d.allianz, d.name) },
  allianzBeschreibungAendern: { felder: { allianz: 'id', text: 'text2000' }, aus: (d, ich) => allianzBeschreibungAendern(ich, d.allianz, d.text) },
  allianzRangSetzen:          { felder: { allianz: 'id', ziel: 'id', rang: 'rang' }, aus: (d, ich) => allianzRangSetzen(ich, d.allianz, d.ziel, d.rang) },
  allianzKicken:              { felder: { allianz: 'id', ziel: 'id' }, aus: (d, ich) => allianzKicken(ich, d.allianz, d.ziel) },
  allianzNachfolgerErnennen:  { felder: { allianz: 'id', ziel: 'id' }, aus: (d, ich) => allianzNachfolgerErnennen(ich, d.allianz, d.ziel) },
  allianzVerlassen:           { felder: { allianz: 'id' }, aus: (d, ich) => allianzVerlassen(ich, d.allianz) },
  allianzAufloesen:           { felder: { allianz: 'id' }, aus: (d, ich) => allianzAufloesen(ich, d.allianz) },
  allianzKasseEinzahlen:      { felder: { allianz: 'id', betrag: 'ressourcen' }, aus: (d, ich) => allianzKasseEinzahlen(ich, d.allianz, d.betrag) },
  allianzKasseAuszahlen:      { felder: { allianz: 'id', betrag: 'ressourcen' }, aus: (d, ich) => allianzKasseAuszahlen(ich, d.allianz, d.betrag) },
  allianzKasseAuszahlenAn:    { felder: { allianz: 'id', ziel: 'id', betrag: 'ressourcen' }, aus: (d, ich) => allianzKasseAuszahlenAn(ich, d.allianz, d.ziel, d.betrag) }, /* an ein Mitglied */
  allianzKriegErklaeren:      { felder: { allianz: 'id', partner: 'id' }, aus: (d, ich) => allianzKriegErklaeren(ich, d.allianz, d.partner) }, /* Diplomatie */
  allianzDiploVorschlagen:    { felder: { allianz: 'id', partner: 'id', typ: 'diploTyp' }, aus: (d, ich) => allianzDiploVorschlagen(ich, d.allianz, d.partner, d.typ) },
  allianzDiploAntworten:      { felder: { allianz: 'id', partner: 'id', typ: 'diploTyp', annehmen: 'bool' }, aus: (d, ich) => allianzDiploAntworten(ich, d.allianz, d.partner, d.typ, d.annehmen) },
  allianzDiploZurueckziehen:  { felder: { allianz: 'id', partner: 'id', typ: 'diploTyp' }, aus: (d, ich) => allianzDiploZurueckziehen(ich, d.allianz, d.partner, d.typ) },
  allianzDiploKuendigen:      { felder: { allianz: 'id', partner: 'id' }, aus: (d, ich) => allianzDiploKuendigen(ich, d.allianz, d.partner) },
  allianzSteuerSetzen:        { felder: { allianz: 'id', prozent: 'steuer' }, aus: (d, ich) => allianzSteuerSetzen(ich, d.allianz, d.prozent) }, /* nur Leitung */
  allianzChatSenden:          { felder: { allianz: 'id', text: 'text2000' }, aus: (d, ich) => allianzChatSenden(ich, d.allianz, d.text) },
  allianzLiveChatSenden:      { felder: { text: 'text2000' }, aus: (d, ich) => allianzLiveChatSenden(ich, d.text) },
  allianzMailSenden:          { felder: { allianz: 'id', betreff: 'text500', text: 'text5000' }, aus: (d, ich) => allianzMailSenden(ich, d.allianz, d.betreff, d.text) }
};

/* ---------- Ausführung ---------- */
function befehlAusfuehren(spielerId, befehl) {
  if (!istMenschBesitzer(spielerId)) return { ok: false, grund: 'Unbekannter Spieler.' };
  if (!befehl || typeof befehl !== 'object' || typeof befehl.typ !== 'string') return { ok: false, grund: 'Ungültiger Befehl.' };
  const def = Object.prototype.hasOwnProperty.call(BEFEHLE, befehl.typ) ? BEFEHLE[befehl.typ] : null;
  if (!def) return { ok: false, grund: `Unbekannter Befehl: ${befehl.typ}.` };
  return mitSpieler(spielerId, () => {
    state.letzteAktivitaet = Date.now(); /* inaktiv.js */
    const pruefung = _befehlDatenPruefen(def.felder, befehl.daten === undefined ? {} : befehl.daten);
    if (!pruefung.ok) return pruefung;
    if (def.erlaubt) {
      const e = def.erlaubt(pruefung.daten, spielerId);
      if (e !== true) return { ok: false, grund: typeof e === 'string' ? e : 'Aktion nicht erlaubt.' };
    }
    try {
      return _befehlErgebnis(def.aus(pruefung.daten, spielerId));
    } catch (err) {
      console.error('[befehl] Fehler in', befehl.typ, err);
      return { ok: false, grund: 'Interner Fehler.' };
    }
  });
}

/* ---------- Übertragung (jetzt lokal) ---------- */
const BEFEHL_TRANSPORT = {
  name: 'lokal',
  async senden(befehl) {
    return befehlAusfuehren(SPIELER_ID_LOKAL, befehl);
  }
};

/* Für die Oberfläche: befehl('bauen', { key: 'metallmine' }) → Promise<{ ok, grund? }> */
function befehl(typ, daten) {
  return BEFEHL_TRANSPORT.senden({ typ, daten: daten || {} });
}
