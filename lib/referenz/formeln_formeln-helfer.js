/* =========================================================
   formeln-helfer.js — Formatierung, Distanz, Punkte, Besitzer
   - +Baufelder-Helfer
   - Torus-Topologie: systemEntfernung wrappt über
     den Kartenrand (zyklischer Minimalabstand).
   - Punkte werden auf ganze Zahlen gerundet (vorher abgeschnitten)
   - Besitzer-Helfer und Punkte für alle Spieler
   - Kolonieschiff fliegt mit der Forschung des Besitzers
   - planetNameImSystem(): Planetenname für die Systemansicht
   - nameBereinigen(): Spieler-/Planetennamen ohne HTML-Zeichen
   ========================================================= */

const fmt = n => Math.floor(n).toLocaleString('de-DE');
const fmtUp = n => Math.ceil(n).toLocaleString('de-DE');

function bezahlbar(k) { return state.ressourcen.metall >= k.metall && state.ressourcen.kristall >= k.kristall && state.ressourcen.tritium >= k.tritium; }
function formatZeit(sek) {
  sek = Math.max(0, Math.ceil(sek));
  if (sek < 60) return sek + 's';
  if (sek < 3600) return Math.floor(sek / 60) + 'm ' + (sek % 60) + 's';
  const h = Math.floor(sek / 3600), m = Math.floor((sek % 3600) / 60);
  if (h >= 24) return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
  return h + 'h ' + m + 'm';
}

function planetenSchluessel(sysId, pos) { return sysId + ':' + pos; }
function aktiverPlanetInfo() {
  const key = state.aktiverPlanet;
  if (!key) return null;
  const [sysId, posStr] = key.split(':');
  return { key, sysId, pos: parseInt(posStr, 10), planet: state.planeten[key] };
}

function systemId(x, y) { return `sys_${x}_${y}`; }
function positionModifier(pos) {
  const delta = pos - HEIMAT_POSITION;
  return { energie: -delta * 0.02, tritium: delta * 0.02 };
}
function energieMultiplikator(pos) { return 1 + positionModifier(pos).energie; }
function tritiumMultiplikator(pos) { return 1 + positionModifier(pos).tritium; }
function planetenInfo(pos) {
  const m = positionModifier(pos);
  const eP = Math.round(m.energie * 100), tP = Math.round(m.tritium * 100);
  return {
    pos,
    energieProzent: eP, tritiumProzent: tP,
    energieText: (eP >= 0 ? '+' : '') + eP + ' %',
    tritiumText: (tP >= 0 ? '+' : '') + tP + ' %'
  };
}

/* Torus-Topologie: kürzester Weg über den Rand.
   Statt |ax - bx| nehmen wir min(|ax-bx|, BREITE - |ax-bx|). */
function systemEntfernung(sysA, sysB) {
  if (sysA === sysB) return 0;
  const [ax, ay] = sysA.replace('sys_', '').split('_').map(Number);
  const [bx, by] = sysB.replace('sys_', '').split('_').map(Number);
  const dX = Math.abs(ax - bx);
  const dY = Math.abs(ay - by);
  const dx = Math.min(dX, UNIVERSUM_BREITE - dX);
  const dy = Math.min(dY, UNIVERSUM_HOEHE - dY);
  if (dx === 0 && dy === 0) return 0;
  return Math.sqrt(dx * dx + dy * dy);
}

/* unverändert — nutzt automatisch die neue systemEntfernung.
   Innerhalb desselben Systems bleibt die Positions-Differenz linear. */
function planetenEntfernung(startSys, startPos, zielSys, zielPos) {
  if (startSys === zielSys) {
    return PARADEC_PRO_PLANET * Math.abs(zielPos - startPos);
  }
  return systemEntfernung(startSys, zielSys) + PARADEC_PRO_PLANET * zielPos;
}

/* =========================================================
   - Baufelder (Terraforming-Vorbereitung)
   ========================================================= */

/* Zufällige Baufelder-Anzahl für einen Planeten an Position `pos`.
   Basis 144–239 (Bereich 95), plus 0–50 Bonus abhängig von der Nähe
   zur Systemmitte (HEIMAT_POSITION). Maximal 289.
   Aktuell REIN INFORMATIV — keine Bau-Restriktion. */
function zufaelligeBaufelder(pos) {
  if (typeof pos !== 'number' || pos < 1) pos = HEIMAT_POSITION;
  const basisRange = BAUFELDER_MAX - BAUFELDER_MIN - BAUFELDER_MITTE_BIAS;
  const basis = BAUFELDER_MIN + Math.floor(Math.random() * (basisRange + 1));
  const maxAbstand = Math.max(HEIMAT_POSITION - 1, PLANETEN_PRO_SYSTEM - HEIMAT_POSITION);
  const abstand = Math.abs(pos - HEIMAT_POSITION);
  const bias = Math.floor((1 - abstand / maxAbstand) * BAUFELDER_MITTE_BIAS);
  return Math.min(BAUFELDER_MAX, basis + bias);
}

/* Anzahl der durch Gebäude belegten Baufelder auf einem Planeten.
   Jedes Gebäude-Level zählt als ein Baufeld. */
function planetBaufelderBelegt(planet) {
  if (!planet || !planet.gebaeude) return 0;
  let summe = 0;
  for (const key in planet.gebaeude) {
    summe += planet.gebaeude[key] || 0;
  }
  return summe;
}

/* Freie Baufelder auf einem Planeten. */
function planetBaufelderFrei(planet) {
  if (!planet) return 0;
  const max = planet.maxBaufelder || BAUFELDER_MIN;
  const belegt = planetBaufelderBelegt(planet);
  return Math.max(0, max - belegt);
}

/* =========================================================
   Besitzer-Helfer
   ========================================================= */

function systemHatBesitzer(sysId) {
  const sys = state.universum.systeme[sysId];
  if (!sys || !sys.planeten) return null;
  let npcGefunden = false;
  for (const pos in sys.planeten) {
    const b = sys.planeten[pos].besitzer;
    if (!b) continue;
    if (b === 'npc') { npcGefunden = true; continue; }
    return b;
  }
  return npcGefunden ? 'npc' : null;
}
function besitzerName(b) {
  if (!b) return 'Unbewohnt';
  if (istMenschBesitzer(b)) return spielerDaten(b).spielerName;
  if (b === 'npc') return 'Unbekannt';
  if (b.startsWith('ki:')) { const ki = state.ki[b.substring(3)]; return ki ? ki.name : b; }
  return b;
}
/* selbst vergebene Namen (Spieler, Planet) werden an vielen Stellen als HTML
   angezeigt, auch bei anderen Spielern: Zeichen, mit denen sich HTML bauen lässt, entfernen */
function nameBereinigen(name) {
  return String(name || '').replace(/[<>"'`]/g, '').replace(/\s+/g, ' ').trim().substring(0, 40);
}
/* Name eines Planeten für die Systemansicht ('' wenn unbewohnt/NPC).
   Menschen: eigener Name (umbenennbar); KIs haben keine Namen → Heimatplanet/Kolonie */
function planetNameImSystem(b, sysId, pos) {
  if (!b || b === 'npc') return '';
  let planeten = null, heimat = null, heimatName = null;
  if (istMenschBesitzer(b)) {
    const sd = spielerDaten(b);
    if (!sd) return '';
    planeten = sd.planetenOeffentlich || sd.planeten; heimat = sd.heimatPlanet; heimatName = sd.planetenName;
  } else if (b.startsWith('ki:')) {
    const ki = state.ki[b.substring(3)];
    if (!ki) return '';
    planeten = ki.planeten; heimat = ki.heimatPlanet;
  }
  for (const pk in (planeten || {})) {
    const p = planeten[pk];
    if (!p || p.sysId !== sysId || Number(p.position) !== Number(pos)) continue;
    if (p.name) return p.name;
    return pk === heimat ? (heimatName || 'Heimatplanet') : 'Kolonie';
  }
  return '';
}
function besitzerKlasse(b) {
  if (!b) return null;
  if (istMenschBesitzer(b)) return spielerDaten(b).klasse;
  if (b === 'npc') return null;
  if (b.startsWith('ki:')) {
    const ki = state.ki[b.substring(3)];
    return ki ? ki.klasse : null;
  }
  return null;
}
function besitzerFarbe(b) {
  if (b === 'npc') return NPC_FARBE;
  const k = besitzerKlasse(b);
  if (k === 'haendler') return '#ffd166';
  if (k === 'forscher') return '#4fd1c5';
  if (k === 'krieger') return '#ff6b6b';
  return '#5d7a99';
}
function spionageZielStufe(besitzer) {
  if (!besitzer) return 0;
  if (besitzer === 'npc') return 0;
  if (istMenschBesitzer(besitzer)) return spielerDaten(besitzer).forschung.spionagetechnik || 0;
  if (besitzer.startsWith('ki:')) {
    const ki = state.ki[besitzer.substring(3)];
    return (ki && ki.forschung && ki.forschung.spionagetechnik) || 0;
  }
  return 0;
}

/* =========================================================
   Kolonisation / Planetenlimit
   ========================================================= */

/* Planetenzaehlung zwischengespeichert. Vorher wurden bei
   jedem Aufruf alle Systeme durchsucht (bei 50x50 und 200 KIs der mit
   Abstand teuerste Teil des KI-Ticks). Besitzer werden nur beim Aufbau
   des Universums und bei der Kolonie-Ankunft gesetzt; diese Stellen
   rufen planetenBesitzGeaendert() auf. Ein neu geladenes Universum
   (anderes systeme-Objekt) verwirft den Speicher automatisch. */
let _planetenBesitzVersion = 0;
let _planetenBesitzCache = null;
function planetenBesitzGeaendert() {
  _planetenBesitzVersion++;
}
function zaehlePlanetenBesitzer(besitzer) {
  if (!state.universum || !state.universum.systeme) return 0;
  const systeme = state.universum.systeme;
  const c = _planetenBesitzCache;
  if (!c || c.systeme !== systeme || c.version !== _planetenBesitzVersion) {
    const anzahl = {};
    for (const sid in systeme) {
      const sys = systeme[sid];
      if (!sys.planeten) continue;
      for (const pos in sys.planeten) {
        const b = sys.planeten[pos].besitzer;
        anzahl[b] = (anzahl[b] || 0) + 1;
      }
    }
    _planetenBesitzCache = { systeme, version: _planetenBesitzVersion, anzahl };
  }
  return _planetenBesitzCache.anzahl[besitzer] || 0;
}
function zaehleFluegeZu(besitzer) {
  if (!state.flotten) return 0;
  return state.flotten.filter(f => f.besitzer === besitzer && f.zweck === 'kolonie').length;
}
function planetenLimitErreicht(besitzer) {
  const klasse = besitzerKlasse(besitzer);
  if (!klasse) return false;
  const limit = PLANETEN_LIMIT[klasse];
  if (!limit) return false;
  return (zaehlePlanetenBesitzer(besitzer) + zaehleFluegeZu(besitzer)) >= limit;
}
/* geschwindigkeit: 10–100 % (flugGeschwindigkeitProzent), sonst 100 %; Ergebnis trägt prozent */
function kolonisationCheck(besitzer, zielSys, zielPos, geschwindigkeit) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => kolonisationCheck(besitzer, zielSys, zielPos, geschwindigkeit));
  const prozent = flugGeschwindigkeitProzent(geschwindigkeit);
  const klasse = besitzerKlasse(besitzer);
  if (!klasse) return { ok: false, grund: 'Klasse unbekannt' };
  const limit = PLANETEN_LIMIT[klasse];
  if (!limit) return { ok: false, grund: 'Kein Planetenlimit definiert' };
  const besetzt = zaehlePlanetenBesitzer(besitzer);
  const unterwegs = zaehleFluegeZu(besitzer);
  if (besetzt + unterwegs >= limit) {
    return { ok: false, grund: `Planetenlimit erreicht (${besetzt}+${unterwegs}/${limit})` };
  }
  const sys = state.universum.systeme[zielSys];
  if (sys && sys.planeten && sys.planeten[zielPos] && sys.planeten[zielPos].besitzer) {
    return { ok: false, grund: 'Planet bereits bewohnt' };
  }
  if (state.flotten && state.flotten.some(f => f.zielSys === zielSys && f.zielPos === zielPos)) {
    return { ok: false, grund: 'Anflug bereits im Gange' };
  }
  const limitFehler = flugLimitFehler(besitzer);
  if (limitFehler) return limitFehler;

  let startSys, startPos;
  if (istMenschBesitzer(besitzer)) {
    const info = aktiverPlanetInfo();
    if (!info) return { ok: false, grund: 'Kein aktiver Planet gewählt' };
    startSys = info.sysId; startPos = info.pos;
  } else if (besitzer.startsWith('ki:')) {
    const ki = state.ki[besitzer.substring(3)];
    if (!ki || !ki.heimatPlanet) return { ok: false, grund: 'Heimat-System unbekannt' };
    const [s, p] = ki.heimatPlanet.split(':');
    startSys = s; startPos = parseInt(p, 10);
  } else {
    return { ok: false, grund: 'Unbekannter Besitzer' };
  }

  const distanz = planetenEntfernung(startSys, startPos, zielSys, zielPos);
  const speed = schiffGeschwindigkeit(SCHIFFE.kolonieschiff, rechenKontextBesitzer(besitzer));
  const flugzeit = berechneFlugzeitMitProzent(distanz, speed, prozent);
  const verbrauch = tritiumMitProzent(Math.ceil(distanz * SCHIFFE.kolonieschiff.verbrauchProParsec), prozent);

  let schiffe = 0, tritium = 0;
  if (istMenschBesitzer(besitzer)) {
    const p = state.planeten[state.aktiverPlanet];
    schiffe = (p && p.schiffe.kolonieschiff) || 0;
    tritium = (p && p.ressourcen.tritium) || 0;
  } else {
    const ki = state.ki[besitzer.substring(3)];
    const hp = ki && ki.planeten && ki.planeten[ki.heimatPlanet];
    schiffe = (hp && hp.schiffe.kolonieschiff) || 0;
    tritium = (hp && hp.ressourcen.tritium) || 0;
  }
  if (schiffe <= 0) return { ok: false, grund: 'Kein Kolonieschiff verfügbar' };
  if (tritium < verbrauch) return { ok: false, grund: `Nicht genug Tritium (${fmt(verbrauch)})` };
  return { ok: true, distanz, flugzeit, verbrauch, prozent };
}

/* =========================================================
   Punkte
   ========================================================= */

function punkteAusRessourcen(k) { return (k.metall + k.kristall + k.tritium) / 1000; }
function gebaeudePunkteFuer(g) {
  let s = 0;
  for (const k in BUILDINGS) {
    const b = BUILDINGS[k], l = g[k] || 0;
    for (let i = 0; i < l; i++) s += punkteAusRessourcen(kostenOriginal(b, i));
  }
  return Math.round(s);
}
function forschungsPunkteFuer(fo) {
  let s = 0;
  for (const k in FORSCHUNGEN) {
    const f = FORSCHUNGEN[k], l = fo[k] || 0;
    for (let i = 0; i < l; i++) s += punkteAusRessourcen(forschungskostenOriginal(f, i));
  }
  return Math.round(s);
}
function flottenPunkteFuer(sc, vd) {
  let s = 0;
  for (const k in SCHIFFE) {
    const sh = SCHIFFE[k], a = sc[k] || 0;
    if (a === 0) continue;
    s += punkteAusRessourcen(schiffKostenOriginal(sh, a));
  }
  if (vd) {
    for (const k in VERTEIDIGUNG) {
      const v = VERTEIDIGUNG[k], a = vd[k] || 0;
      if (a === 0) continue;
      s += punkteAusRessourcen(verteidigungKostenOriginal(v, a));
    }
  }
  return Math.round(s);
}
function flottenPunkteAusFlotte(f) {
  if (!f || !f.schiffe || typeof f.schiffe !== 'object') return 0;
  let s = 0;
  for (const k in SCHIFFE) {
    const sh = SCHIFFE[k], a = f.schiffe[k] || 0;
    if (a === 0) continue;
    s += punkteAusRessourcen(schiffKostenOriginal(sh, a));
  }
  return s;
}
function flottenPunkteImFlug(besitzer) {
  if (!state.flotten || state.flotten.length === 0) return 0;
  let s = 0;
  for (const f of state.flotten) {
    /* geliehene Recycler zählen für den Krieger, dem sie gehören (recyclerverleih.js) */
    if ((f.verleih ? f.verleih.verleiher : f.besitzer) !== besitzer) continue;
    s += flottenPunkteAusFlotte(f);
  }
  return Math.round(s);
}
function berechnePunkteSpieler() {
  let g = 0, fl = 0;
  for (const key in state.planeten) {
    const p = state.planeten[key];
    g += gebaeudePunkteFuer(p.gebaeude);
    fl += flottenPunkteFuer(p.schiffe, p.verteidigung || {});
  }
  fl += flottenPunkteImFlug(state.aktuellerSpieler);
  if (typeof recyclerLagerPunkte === 'function') fl += recyclerLagerPunkte(state.aktuellerSpieler); /* Recycler-Lager im Handelsposten */
  const fo = forschungsPunkteFuer(state.forschung);
  return { gebaeude: g, forschung: fo, flotte: fl, gesamt: g + fo + fl };
}
function berechnePunkteKi(ki) {
  let g = 0, fl = 0;
  if (ki.planeten) {
    for (const key in ki.planeten) {
      const p = ki.planeten[key];
      g += gebaeudePunkteFuer(p.gebaeude);
      fl += flottenPunkteFuer(p.schiffe, p.verteidigung || {});
    }
  }
  fl += flottenPunkteImFlug('ki:' + ki.id);
  const fo = forschungsPunkteFuer(ki.forschung || {});
  return { gebaeude: g, forschung: fo, flotte: fl, gesamt: g + fo + fl };
}
function berechneUndSpeicherePunkte() {
  /* Punkte für jeden menschlichen Spieler */
  for (const id of alleSpielerIds()) {
    mitSpieler(id, () => { state.punkte = { ...berechnePunkteSpieler(), letzteAktualisierung: Date.now() }; });
  }
  for (const id in state.ki) {
    state.ki[id].punkte = { ...berechnePunkteKi(state.ki[id]), letzteAktualisierung: Date.now() };
  }
}
function letzteVolleStunde() { const d = new Date(); d.setMinutes(0, 0, 0); return d.getTime(); }
function naechsteVolleStunde() { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return d.getTime(); }
function formatPunkteZeit(ts) { if (!ts) return '–'; return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }

/* Terraforming: Kosten und Felder der nächsten Vergrößerung eines Planeten
   (gleich für Terraforming-Flug, Handelsposten und KIs).
   stufe = Forschung Terraforming dessen, der terraformt (Händler); Stufe 1 ohne Rabatt. */
function terraformingRabattFaktor(stufe) {
  const s = Math.max(1, Math.min(stufe || 1, (FORSCHUNGEN.terraforming && FORSCHUNGEN.terraforming.maxLevel) || 1));
  return 1 - TERRAFORMING_RABATT_PRO_STUFE * (s - 1);
}
function terraformingAktionsKosten(planet, stufe) {
  const faktor = Math.pow(2, (planet && planet.terraformingCount) || 0) * terraformingRabattFaktor(stufe);
  return { metall: Math.round(TERRAFORMING_KOSTEN_BASIS.metall * faktor), kristall: 0, tritium: Math.round(TERRAFORMING_KOSTEN_BASIS.tritium * faktor) }; /* round: 5.000.000 × 0,82 ist als Kommazahl minimal größer */
}
function terraformingFelderFuer(planet) {
  return TERRAFORMING_FELDER_START + TERRAFORMING_FELDER_ZUWACHS * ((planet && planet.terraformingCount) || 0);
}
