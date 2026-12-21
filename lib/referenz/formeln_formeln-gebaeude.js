/* =========================================================
   formeln-gebaeude.js — Gebäude, Forschung, Energie, Produktion
   - +forschungKlasseErlaubt
   - Spielerproduktion mit Urlaubsfaktor
   - gemeinsame Formeln mit Rechenkontext (…RK) für
     Spieler und KI; Spielerfunktionen sind Hüllen darum
   - Geothermie- und Windkraftwerke (ohnePositionsBonus) bekommen den
     Energie-Modifikator der Planetenposition nicht – immer Basiswert
   - Minenleistung: der Spieler stellt jede Mine pro Planet auf 0–100 %
     (10er-Schritte, planet.minenLeistung); weniger Leistung = weniger
     Produktion und weniger Energieverbrauch. Ohne Eintrag 100 %.
   ========================================================= */

function leistung(basis, lvl) { if (lvl <= 0 || basis === 0) return 0; return Math.ceil(basis * 10 * (Math.pow(1.1, lvl) - 1)); }
function leistungMine(basis, lvl) { if (lvl <= 0 || basis === 0) return 0; return Math.ceil(basis * 10 * (Math.pow(1.145, lvl) - 1)); }  /* Kristall; 1.15 → 1.145 */
function leistungMetall(basis, lvl) { if (lvl <= 0 || basis === 0) return 0; return Math.ceil(basis * 10 * (Math.pow(1.145, lvl) - 1)); } /* 1.14 → 1.145 */
function leistungTritium(lvl) { if (lvl <= 0) return 0; let t = 10, z = 12; for (let i = 2; i <= lvl; i++) { t += Math.floor(z); z *= 1.1; } return Math.ceil(t * 1.08); }
/* Grundtyp einer Baureihe: 'tritiummine_2' … 'tritiummine_10' → 'tritiummine' (sonst der Schlüssel selbst).
   Baureihen II–X haben dieselben Werte wie Reihe I – auch bei Sonderformeln und Boni. */
function gebaeudeGrundtyp(key) {
  const m = /^(.+)_(\d+)$/.exec(String(key || ''));
  return m && BUILDINGS[m[1]] && BUILDINGS[key] ? m[1] : key;
}
function energieWert(key, lvl) {
  const b = BUILDINGS[key]; if (!b || lvl <= 0 || b.energie === 0) return 0;
  let w = leistung(Math.abs(b.energie), lvl);
  if (b.energie > 0 && b.energieBonus) w = Math.ceil(w * (1 + b.energieBonus * lvl));
  if (gebaeudeGrundtyp(key) === 'kraftwerk' || b.kraftwerkBonus) w = Math.ceil(w * 1.05);
  if (b.energieFaktor) w = Math.ceil(w * b.energieFaktor);
  return w;
}
function prodRate(key, lvl) {
  if (lvl <= 0) return 0;
  const typ = gebaeudeGrundtyp(key); /* Baureihen II–X wie Reihe I */
  if (typ === 'tritiummine') return leistungTritium(lvl);
  if (typ === 'metallmine') return leistungMetall(BUILDINGS.metallmine.produktion, lvl);
  const b = BUILDINGS[key]; if (!b.output) return 0;
  return leistungMine(b.produktion, lvl);
}
function geologieBonus() { return 1 + 0.02 * (state.forschung.geologie || 0); }
function haendlerBonus() { return state.klasse === 'haendler' ? 1.10 : 1; }
function effektiveProdRate(key, lvl) {
  let rate = prodRate(key, lvl) * geologieBonus() * haendlerBonus() * SPEED.produktion; /* Speed */
  if (gebaeudeGrundtyp(key) === 'tritiummine') rate *= tritiumMultiplikator(HEIMAT_POSITION);
  return Math.ceil(rate);
}
function effektiveProdRateFuerPlanet(planet, key, lvl) {
  return prodRateRK(rechenKontextSpieler(planet), key, lvl);
}
function effektiveForschungsStufe(key) {
  const basis = state.forschung[key] || 0;
  const f = FORSCHUNGEN[key];
  if (f && f.kriegerBonus && state.klasse === 'krieger') return basis + 1;
  return basis;
}
function zeitenReduktionsFaktor(lvl) {
  if (lvl <= 0) return 1.0;
  if (lvl === 1) return 0.50; if (lvl === 2) return 1/3; if (lvl === 3) return 0.25;
  if (lvl < 10) return 0.20;
  return 0.20 * Math.pow(0.92, lvl - 9);
}
/* Stufe 4–9 nicht mehr flach bei 0,20: jede Stufe kürzt um weitere 1,5 %
   (0,200 · 0,197 · 0,194 · 0,191 · 0,188 · 0,186), Stufe 10 bleibt 0,184 */
function androReduktionsFaktor(lvl) {
  if (lvl <= 0) return 1.0;
  if (lvl >= 4 && lvl <= 9) return 0.20 * Math.pow(0.985, lvl - 4);
  if (lvl <= 10) return zeitenReduktionsFaktor(lvl);
  return zeitenReduktionsFaktor(10) * Math.pow(0.875, lvl - 10);
}
/* Universität — Forschungszeit: Stufe 1 kürzt um 10 %, jede weitere Stufe um
   8 % weniger als die vorige (10 · 9,2 · 8,46 … %), jeweils auf die Restzeit.
   Wirkt zusätzlich (multiplikativ) zum Forschungslabor. Stufe 10 ≈ −52 %. */
function uniZeitFaktor(lvl) {
  let f = 1;
  for (let i = 1; i <= lvl; i++) f *= 1 - 0.10 * Math.pow(0.92, i - 1);
  return f;
}
function uniZeitProzent(lvl) { return ((1 - uniZeitFaktor(lvl)) * 100).toFixed(1).replace('.', ','); }
function reduktionProzent(lvl) { return Math.round((1 - zeitenReduktionsFaktor(lvl)) * 100); }
function reduktionProzentAndro(lvl) { return Math.round((1 - androReduktionsFaktor(lvl)) * 100); }
/* =========================================================
   - Gemeinsame Formeln für Spieler und KI
   Rechenkontext rk = { forschung, klasse, planet }
     forschung / klasse  vom Spieler bzw. von der KI
     planet              Planet, auf dem gebaut oder geforscht wird
                         (null = ohne Gebäude-Boni)
   Spieler: rechenKontextSpieler()  → aktiver Planet
   KI:      rechenKontextKi(ki, planet)
   ========================================================= */
function rechenKontextSpieler(planet) {
  return {
    forschung: state.forschung || {},
    klasse: state.klasse,
    planet: planet !== undefined ? planet : ((state.planeten && state.planeten[state.aktiverPlanet]) || null)
  };
}
function rechenKontextKi(ki, planet) {
  return { forschung: (ki && ki.forschung) || {}, klasse: ki ? ki.klasse : null, planet: planet || null };
}
/* Rechenkontext zu einem Besitzer-Kürzel ('spieler'/Spieler-ID, 'ki:<id>') */
function rechenKontextBesitzer(besitzer, planet) {
  if (typeof istMenschBesitzer === 'function' && istMenschBesitzer(besitzer)) {
    const sd = spielerDaten(besitzer);
    return { forschung: sd.forschung || {}, klasse: sd.klasse, planet: planet || null };
  }
  if (besitzer && besitzer.startsWith('ki:')) return rechenKontextKi(state.ki[besitzer.substring(3)], planet);
  return { forschung: {}, klasse: null, planet: planet || null };
}
function _rkGebaeude(rk, key) { return (rk.planet && rk.planet.gebaeude && rk.planet.gebaeude[key]) || 0; }
function _rkForschung(rk, key) { return (rk.forschung && rk.forschung[key]) || 0; }

function gebaeudeKostenRK(rk, b, lvl) {
  let basisKosten;
  if (b.kostenTyp === 'linear') {
    const stufe = lvl + 1;
    basisKosten = { metall: b.kosten.metall * stufe, kristall: b.kosten.kristall * stufe, tritium: b.kosten.tritium * stufe };
  } else {
    const f = Math.pow(b.faktor, lvl);
    basisKosten = { metall: b.kosten.metall * f, kristall: b.kosten.kristall * f, tritium: b.kosten.tritium * f };
  }
  const sf = Math.max(0.1, 1 - 0.02 * _rkForschung(rk, 'statik'));
  return { metall: Math.ceil(basisKosten.metall * sf), kristall: Math.ceil(basisKosten.kristall * sf), tritium: Math.ceil(basisKosten.tritium * sf) };
}
function forschungsKostenRK(rk, f, lvl) {
  const ff = Math.pow(f.kostenFaktor, lvl);
  const forscherRabatt = (rk.klasse === 'forscher' && !f.ohneForscherRabatt) ? 0.9 : 1; /* Frachterweiterung ohne Forscher-Rabatt */
  const uniLvl = _rkGebaeude(rk, 'universitaet');
  const uniRabatt = uniLvl > 0 ? Math.max(0.1, 1 - 0.025 * uniLvl) : 1;
  const rabatt = forscherRabatt * uniRabatt;
  return { metall: Math.ceil(f.kosten.metall * ff * rabatt), kristall: Math.ceil(f.kosten.kristall * ff * rabatt), tritium: Math.ceil(f.kosten.tritium * ff * rabatt) };
}
function bauzeitRK(rk, b, lvl) {
  let w;
  /* Minen: Bauzeit ab Stufe MINEN_BAUZEIT_MAX_STUFE gleich (lvl = jetzige Stufe, gebaut wird lvl + 1) */
  if (b.output && typeof MINEN_BAUZEIT_MAX_STUFE === 'number') lvl = Math.min(lvl, MINEN_BAUZEIT_MAX_STUFE - 1);
  if (b.bauzeitTyp === 'linear') w = b.bauzeitBasis * (lvl + 1);
  else w = b.bauzeitBasis * Math.pow(b.bauzeitFaktor, lvl);
  const paF = zeitenReduktionsFaktor(_rkGebaeude(rk, 'produktionsanlage'));
  const androF = androReduktionsFaktor(_rkGebaeude(rk, 'androidenfabrik'));
  w *= paF * androF;
  w *= SPEED.bauzeit; /* Speed */
  return Math.max(1, Math.ceil(w));
}
function forschungszeitRK(rk, f, lvl) {
  let w = f.zeitBasis * Math.pow(f.zeitFaktor, lvl);
  w *= zeitenReduktionsFaktor(_rkGebaeude(rk, 'forschungslabor'));
  w *= uniZeitFaktor(_rkGebaeude(rk, 'universitaet'));
  w *= SPEED.bauzeit; /* Speed */
  return Math.max(1, Math.ceil(w));
}
/* Stundenproduktion einer Mine auf rk.planet (ohne Energiefaktor) */
function prodRateRK(rk, key, lvl) {
  const geo = 1 + 0.02 * _rkForschung(rk, 'geologie');
  const haendler = rk.klasse === 'haendler' ? 1.10 : 1;
  let rate = prodRate(key, lvl) * geo * haendler * SPEED.produktion; /* Speed */
  if (gebaeudeGrundtyp(key) === 'tritiummine') rate *= tritiumMultiplikator(rk.planet && rk.planet.position ? rk.planet.position : HEIMAT_POSITION);
  return Math.ceil(rate);
}
/* Minenleistung pro Planet: planet.minenLeistung = { tritiummine: 80, … }
   Fehlt das Feld, der Eintrag oder ist er ungültig → 100 % (alte Spielstände,
   KI-Planeten). Gültig sind 0, 10, … 100 und nur für Minen (Gebäude mit output). */
function istMine(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(BUILDINGS, key) && !!BUILDINGS[key].output;
}
function minenLeistungGueltig(v) { return Number.isInteger(v) && v >= 0 && v <= 100 && v % 10 === 0; }
function minenLeistungProzent(planet, key) {
  const m = planet && planet.minenLeistung;
  if (!m || typeof m !== 'object' || !Object.prototype.hasOwnProperty.call(m, key)) return 100;
  return minenLeistungGueltig(m[key]) ? m[key] : 100;
}
/* Energieverbrauch eines Gebäudes auf planet bei Stufe lvl, Minen nach ihrer Leistung */
function energieVerbrauchGebaeude(planet, key, lvl) {
  const b = BUILDINGS[key];
  if (!b || lvl <= 0 || !(b.energie < 0)) return 0;
  const v = leistung(-b.energie, lvl);
  const p = b.output ? minenLeistungProzent(planet, key) : 100;
  return p === 100 ? v : Math.ceil(v * p / 100);
}
/* Energiebilanz von rk.planet (Verbrauch der Minen nach ihrer Leistung) */
function energieRK(rk) {
  const planet = rk.planet;
  if (!planet || !planet.gebaeude) return { erzeugung: 0, verbrauch: 0, faktor: 1 };
  /* erz = mit Positions-Modifikator, erzFest = ohne (Geothermie/Wind, 1.13) */
  let erz = 0, erzFest = 0, ver = 0;
  for (const k in BUILDINGS) {
    const b = BUILDINGS[k], l = planet.gebaeude[k] || 0;
    if (l <= 0) continue;
    if (b.energie > 0) { if (b.ohnePositionsBonus) erzFest += energieWert(k, l); else erz += energieWert(k, l); }
    else if (b.energie < 0) ver += energieVerbrauchGebaeude(planet, k, l);
  }
  const et = _rkForschung(rk, 'energietechnik');
  if (et > 0) { erz = Math.floor(erz * (1 + 0.02 * et)); erzFest = Math.floor(erzFest * (1 + 0.02 * et)); }
  for (const k in SCHIFFE) {
    const s = SCHIFFE[k], a = (planet.schiffe && planet.schiffe[k]) || 0;
    if (s.energie && a > 0) erz += a * Math.ceil(s.energie * (1 + 0.02 * et));
  }
  const pos = planet.position || HEIMAT_POSITION;
  erz = Math.floor(erz * energieMultiplikator(pos)) + erzFest;
  const faktor = ver === 0 ? 1 : Math.min(1, erz / ver);
  return { erzeugung: erz, verbrauch: ver, faktor };
}
/* Eine Voraussetzung { typ: 'gebaeude'|'forschung', key, level } prüfen */
function voraussetzungErfuelltRK(rk, v) {
  if (!v) return true;
  if (v.typ === 'forschung') {
    if (!FORSCHUNGEN[v.key]) return false;
    return _rkForschung(rk, v.key) >= v.level;
  }
  if (v.typ === 'gebaeude') return _rkGebaeude(rk, v.key) >= v.level;
  if (v.gebaeude) return _rkGebaeude(rk, v.gebaeude) >= v.level;
  return true;
}
function alleVoraussetzungenRK(rk, liste) {
  return !liste || liste.every(v => voraussetzungErfuelltRK(rk, v));
}

/* Spieler-Formeln (aktiver Planet) — Hüllen um die gemeinsamen Formeln */
function bauzeitFaktor() {
  const paF = zeitenReduktionsFaktor(state.gebaeude.produktionsanlage || 0);
  const androF = androReduktionsFaktor(state.gebaeude.androidenfabrik || 0);
  return paF * androF;
}
function bauzeit(b, lvl) { return bauzeitRK(rechenKontextSpieler(), b, lvl); }
function forschungszeit(f, lvl) { return forschungszeitRK(rechenKontextSpieler(), f, lvl); }
function kosten(b, lvl) { return gebaeudeKostenRK(rechenKontextSpieler(), b, lvl); }
function forschungskosten(f, lvl) { return forschungsKostenRK(rechenKontextSpieler(), f, lvl); }
function kostenOriginal(b, lvl) {
  if (b.kostenTyp === 'linear') {
    const stufe = lvl + 1;
    return { metall: Math.ceil(b.kosten.metall * stufe), kristall: Math.ceil(b.kosten.kristall * stufe), tritium: Math.ceil(b.kosten.tritium * stufe) };
  }
  const f = Math.pow(b.faktor, lvl);
  return { metall: Math.ceil(b.kosten.metall * f), kristall: Math.ceil(b.kosten.kristall * f), tritium: Math.ceil(b.kosten.tritium * f) };
}
function forschungskostenOriginal(f, lvl) {
  const ff = Math.pow(f.kostenFaktor, lvl);
  return { metall: Math.ceil(f.kosten.metall * ff), kristall: Math.ceil(f.kosten.kristall * ff), tritium: Math.ceil(f.kosten.tritium * ff) };
}

/* Voraussetzungen Gebäude */
function gebaeudeVoraussetzungenErfuellt(b) { return alleVoraussetzungenRK(rechenKontextSpieler(), b.voraussetzungen); }
function gebaeudeVoraussetzungenHtml(b) {
  if (!b.voraussetzungen) return '';
  return b.voraussetzungen.map(v => {
    let def, vorh, key;
    if (v.typ === 'forschung') { key = v.key; def = FORSCHUNGEN[key]; vorh = state.forschung[key] || 0; }
    else if (v.typ === 'gebaeude') { key = v.key; def = BUILDINGS[key]; vorh = state.gebaeude[key] || 0; }
    else if (v.gebaeude) { key = v.gebaeude; def = BUILDINGS[key]; vorh = state.gebaeude[key] || 0; }
    else return '';
    if (!def) return `<div class="voraussetzung">🔒 ${key} (noch nicht verfügbar) Lv. ${v.level}</div>`;
    const ok = vorh >= v.level;
    return `<div class="voraussetzung${ok ? ' erfuellt' : ''}">${ok ? '✔' : '🔒'} ${def.icon} ${def.name} Lv. ${v.level} (aktuell: Lv. ${vorh})</div>`;
  }).join('');
}

/* Voraussetzungen Forschung */
function forschungsVoraussetzungenArray(f) {
  if (f.voraussetzungen) return f.voraussetzungen;
  if (f.voraussetzung) return [{ typ: 'gebaeude', key: f.voraussetzung.gebaeude, level: f.voraussetzung.level }];
  return [];
}

/* Klassencheck für Forschungen */
/* Höchststufe einer Forschung für eine Klasse (maxLevelKlasse, z. B. Statik bis 15 für Händler) */
function forschungMaxStufe(f, klasse) {
  if (!f) return 0;
  if (f.maxLevelKlasse && klasse && typeof f.maxLevelKlasse[klasse] === 'number') return f.maxLevelKlasse[klasse];
  return f.maxLevel;
}
/* höchste Stufe über alle Klassen (Wiki, Dev) */
function forschungMaxStufeAlle(f) {
  if (!f) return 0;
  let m = f.maxLevel || 0;
  if (f.maxLevelKlasse) for (const k in f.maxLevelKlasse) m = Math.max(m, f.maxLevelKlasse[k]);
  return m;
}

function forschungKlasseErlaubt(f, klasse) {
  if (!f || !f.klassenLimit) return true;
  if (!klasse) return false;
  return f.klassenLimit.includes(klasse);
}

function voraussetzungErfuellt(f) {
  return alleVoraussetzungenRK(rechenKontextSpieler(), forschungsVoraussetzungenArray(f));
}
function voraussetzungText(f) {
  const arr = forschungsVoraussetzungenArray(f);
  if (arr.length === 0) return '';
  return arr.map(v => {
    if (v.typ === 'gebaeude') {
      const b = BUILDINGS[v.key]; const vorh = state.gebaeude[v.key] || 0;
      if (!b) return `🔒 ${v.key} Lv. ${v.level} (aktuell: Lv. ${vorh})`;
      return `${b.icon} ${b.name} Lv. ${v.level} benötigt (aktuell: Lv. ${vorh})`;
    }
    if (v.typ === 'forschung') {
      const fo = FORSCHUNGEN[v.key]; const vorh = state.forschung[v.key] || 0;
      if (!fo) return `🔒 ${v.key} Lv. ${v.level} (aktuell: Lv. ${vorh})`;
      return `${fo.icon} ${fo.name} Lv. ${v.level} benötigt (aktuell: Lv. ${vorh})`;
    }
    return '';
  }).join(' · ');
}
function forschungsVoraussetzungenHtml(f) {
  const arr = forschungsVoraussetzungenArray(f);
  if (arr.length === 0) return '';
  return arr.map(v => {
    let def, aktLevel, ok;
    if (v.typ === 'gebaeude') { def = BUILDINGS[v.key]; aktLevel = state.gebaeude[v.key] || 0; }
    else if (v.typ === 'forschung') { def = FORSCHUNGEN[v.key]; aktLevel = state.forschung[v.key] || 0; }
    else { return ''; }
    if (!def) return `<div class="voraussetzung">🔒 ${v.key} (noch nicht verfügbar) Lv. ${v.level}</div>`;
    ok = aktLevel >= v.level;
    return `<div class="voraussetzung${ok ? ' erfuellt' : ''}">${ok ? '✔' : '🔒'} ${def.icon} ${def.name} Lv. ${v.level} (aktuell: Lv. ${aktLevel})</div>`;
  }).join('');
}

/* Energie / Produktion */
function energieFuerPlanet(planet) {
  return energieRK(rechenKontextSpieler(planet || null));
}
function energie() {
  const p = state.planeten && state.planeten[state.aktiverPlanet];
  return energieFuerPlanet(p);
}
function stundenProduktionFuerPlanet(planet) {
  if (!planet) return { metall: 0, kristall: 0, tritium: 0 };
  /* Anzeige beruecksichtigt den Urlaubsfaktor */
  const faktor = energieFuerPlanet(planet).faktor
    * (typeof urlaubProduktionsFaktor === 'function' ? urlaubProduktionsFaktor() : 1);
  const o = { metall: 0, kristall: 0, tritium: 0 };
  for (const k in BUILDINGS) {
    const b = BUILDINGS[k]; if (!b.output) continue;
    const l = planet.gebaeude[k] || 0; if (l <= 0) continue;
    o[b.output] += effektiveProdRateFuerPlanet(planet, k, l) * (minenLeistungProzent(planet, k) / 100) * faktor;
  }
  return o;
}
function stundenProduktion() {
  const p = state.planeten && state.planeten[state.aktiverPlanet];
  return stundenProduktionFuerPlanet(p);
}
function produzierePlanet(planet, sek) {
  if (!planet || !planet.gebaeude || !planet.ressourcen || sek <= 0) return;
  const { faktor } = energieFuerPlanet(planet);
  const h = sek / 3600;
  const ertrag = { metall: 0, kristall: 0, tritium: 0 };
  for (const k in BUILDINGS) {
    const b = BUILDINGS[k]; if (!b.output) continue;
    const l = planet.gebaeude[k] || 0; if (l <= 0) continue;
    ertrag[b.output] += effektiveProdRateFuerPlanet(planet, k, l) * (minenLeistungProzent(planet, k) / 100) * faktor * h;
  }
  /* Allianzsteuer (allianzsteuer.js) */
  if (typeof allianzSteuerAbziehen === 'function') allianzSteuerAbziehen(state.aktuellerSpieler, ertrag);
  for (const r in ertrag) planet.ressourcen[r] += ertrag[r];
}
/* ende = Zeitpunkt, an dem der Abschnitt endet (Standard: jetzt).
   Im Urlaubsmodus werden die Sekunden mit dem Urlaubsfaktor gewichtet. */
function produziereAlleSpielerPlaneten(sek, ende) {
  if (!state.planeten) return;
  const effSek = (typeof urlaubGewichteteSekunden === 'function')
    ? urlaubGewichteteSekunden(sek, typeof ende === 'number' ? ende : Date.now())
    : sek;
  for (const key in state.planeten) produzierePlanet(state.planeten[key], effSek);
}