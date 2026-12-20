/* =========================================================
   formeln-schiffe.js — Schiffe + Verteidigung (Werte, Kosten, Voraussetzungen)
   - Kosten, Bauzeiten, Voraussetzungen über gemeinsame
     Formeln (einheitenKostenRK, einheitenBauzeitRK)
   ========================================================= */

function schiffKostenOriginal(s, menge) { return { metall: s.kosten.metall * menge, kristall: s.kosten.kristall * menge, tritium: s.kosten.tritium * menge }; }
/* gemeinsame Formeln mit Rechenkontext (siehe formeln-gebaeude.js);
   gelten für Schiffe und Verteidigung gleichermaßen */
function einheitenKostenRK(rk, def, menge) {
  const rf = Math.max(0.1, 1 - 0.02 * _rkForschung(rk, 'robotik'));
  return { metall: Math.ceil(def.kosten.metall * menge * rf), kristall: Math.ceil(def.kosten.kristall * menge * rf), tritium: Math.ceil(def.kosten.tritium * menge * rf) };
}
function einheitenBauzeitRK(rk, def, menge) {
  const werftF = zeitenReduktionsFaktor(_rkGebaeude(rk, 'raumschiffswerft'));
  const androF = androReduktionsFaktor(_rkGebaeude(rk, 'androidenfabrik'));
  return Math.max(1, Math.ceil(def.bauzeitBasis * werftF * androF * menge * SPEED.bauzeit)); /* Speed */
}
function schiffKosten(s, menge) { return einheitenKostenRK(rechenKontextSpieler(), s, menge); }
/* planet optional: Bauplanet (Warteschlange); ohne Angabe der angewählte Planet */
function schiffBauzeit(s, menge, planet) { return einheitenBauzeitRK(rechenKontextSpieler(planet || undefined), s, menge); }
function schiffEnergieProEinheit(s) { const e = state.forschung.energietechnik || 0; return s.energie ? Math.ceil(s.energie * (1 + 0.02 * e)) : 0; }
function schiffStruktur(s) {
  if (!s.struktur) return 0;
  const m = state.forschung.materialforschung || 0;
  return Math.ceil(s.struktur * (1 + 0.10 * m));
}
function schiffSchild(s) {
  if (!s.schild) return 0;
  const sch = state.forschung.schildsysteme || 0;
  return Math.ceil(s.schild * (1 + 0.10 * sch));
}
function schiffAngriff(s) {
  if (!s.angriff) return 0;
  const w = state.forschung.waffensystem || 0;
  const anz = s.anzahlWaffen || 1;
  return Math.ceil(s.angriff * anz * (1 + 0.10 * w));
}
function antriebsForschungKey(antrieb) {
  if (antrieb === 'triebwerkstechnik') return 'triebwerkstechnik';
  if (antrieb === 'hyperraum') return 'hyperraumantrieb';
  return 'impulstriebwerk';
}
/* Wie viele Einheiten (Schiffe/Verteidigung) mit den aktuellen Rohstoffen höchstens bezahlbar sind. */
function einheitenMaxBaubar(def) {
  const kGross = schiffKosten(def, 1000000), r = state.ressourcen; /* Stückpreis genau, ohne Aufrunden */
  let n = 1000000;
  for (const res of ['metall', 'kristall', 'tritium']) {
    if (kGross[res] > 0) n = Math.min(n, Math.floor((r[res] || 0) / (kGross[res] / 1000000)) + 1);
  }
  while (n > 0 && !bezahlbar(schiffKosten(def, n))) n--;
  return n;
}
/* Name des Antriebs (= zugehörige Forschung); leer bei Schiffen, die nicht fliegen (Solarsatellit). */
function schiffAntriebName(s) {
  if (!s || !s.geschwindigkeit) return '';
  const key = antriebsForschungKey(s.antrieb || 'impuls');
  return (typeof FORSCHUNGEN !== 'undefined' && FORSCHUNGEN[key]) ? FORSCHUNGEN[key].name : key;
}
/* rk = Rechenkontext des Flottenbesitzers (Standard: aktueller Spieler).
   Vorher galt immer die Forschung des Spielers, auch für KI-Flotten. */
function schiffGeschwindigkeit(s, rk) {
  if (!s.geschwindigkeit) return 0;
  const r = rk || rechenKontextSpieler();
  const key = antriebsForschungKey(s.antrieb || 'impuls');
  let lvl = _rkForschung(r, key);
  if (r.klasse === 'forscher') lvl += 1;
  return Math.ceil(s.geschwindigkeit * (1 + 0.10 * lvl));
}
function gebaeudeKlasseErlaubt(b, klasse) {
  if (!b.klassenLimit) return true;
  return b.klassenLimit.includes(klasse);
}
function schiffKlasseErlaubt(s, klasse) {
  if (!s.klassenLimit) return true;
  return s.klassenLimit.includes(klasse);
}
function schiffVoraussetzungErfuellt(s) {
  return alleVoraussetzungenRK(rechenKontextSpieler(), s.voraussetzungen);
}
function schiffVoraussetzungenHtml(s) {
  if (!s.voraussetzungen) return '';
  return s.voraussetzungen.map(v => {
    const istGeb = v.typ === 'gebaeude';
    const def = istGeb ? BUILDINGS[v.key] : FORSCHUNGEN[v.key];
    if (!def) return `<div class="voraussetzung">🔒 ${v.key} (noch nicht verfügbar) Lv. ${v.level}</div>`;
    const aktLevel = istGeb ? (state.gebaeude[v.key] || 0) : (state.forschung[v.key] || 0);
    const ok = aktLevel >= v.level;
    return `<div class="voraussetzung${ok ? ' erfuellt' : ''}">${ok ? '✔' : '🔒'} ${def.icon} ${def.name} Lv. ${v.level} (aktuell: Lv. ${aktLevel})</div>`;
  }).join('');
}

/* =========================================================
   Verteidigung
   ========================================================= */

function verteidigungKosten(v, menge) { return einheitenKostenRK(rechenKontextSpieler(), v, menge); }
function verteidigungKostenOriginal(v, menge) {
  return {
    metall: v.kosten.metall * menge,
    kristall: v.kosten.kristall * menge,
    tritium: v.kosten.tritium * menge
  };
}
function verteidigungBauzeit(v, menge, planet) { return einheitenBauzeitRK(rechenKontextSpieler(planet || undefined), v, menge); }
function verteidigungVoraussetzungenArray(v) {
  if (v.voraussetzungen) return v.voraussetzungen;
  if (v.voraussetzung) {
    return [{ typ: 'gebaeude', key: v.voraussetzung.gebaeude, level: v.voraussetzung.level }];
  }
  return [];
}
function verteidigungVoraussetzungenErfuellt(v) {
  return alleVoraussetzungenRK(rechenKontextSpieler(), verteidigungVoraussetzungenArray(v));
}
/* Höchstzahl je Planet (v.maxJeForschung = { key, teiler }):
   Kleiner Schildgenerator = Stufe Schildsysteme, Großer = Stufe / 2 (abgerundet).
   Ohne Grenze: Infinity. Gezählt werden Bestand, laufender Auftrag und Warteschlange. */
function verteidigungHoechstzahl(rk, v) {
  if (!v || !v.maxJeForschung) return Infinity;
  return Math.floor(_rkForschung(rk, v.maxJeForschung.key) / (v.maxJeForschung.teiler || 1));
}
function verteidigungBestandMitAuftraegen(planet, key) {
  if (!planet) return 0;
  let n = (planet.verteidigung && planet.verteidigung[key]) || 0;
  if (planet.verteidigungAuftrag && planet.verteidigungAuftrag.key === key) n += planet.verteidigungAuftrag.menge || 0;
  for (const a of planet.verteidigungQueue || []) if (a.key === key) n += a.menge || 0;
  return n;
}
/* Wie viele dürfen auf rk.planet noch in Auftrag gegeben werden (Infinity = unbegrenzt) */
function verteidigungNochBaubar(rk, key) {
  const v = VERTEIDIGUNG[key];
  const max = verteidigungHoechstzahl(rk, v);
  if (max === Infinity) return Infinity;
  return Math.max(0, max - verteidigungBestandMitAuftraegen(rk.planet, key));
}
function verteidigungVoraussetzungenHtml(v) {
  const arr = verteidigungVoraussetzungenArray(v);
  if (arr.length === 0) return '';
  return arr.map(req => {
    let def, aktLevel;
    if (req.typ === 'gebaeude') {
      def = BUILDINGS[req.key];
      aktLevel = state.gebaeude[req.key] || 0;
    } else if (req.typ === 'forschung') {
      def = FORSCHUNGEN[req.key];
      aktLevel = state.forschung[req.key] || 0;
    } else {
      return '';
    }
    if (!def) return `<div class="voraussetzung">🔒 ${req.key} (noch nicht verfügbar) Lv. ${req.level}</div>`;
    const ok = aktLevel >= req.level;
    return `<div class="voraussetzung${ok ? ' erfuellt' : ''}">${ok ? '✔' : '🔒'} ${def.icon} ${def.name} Lv. ${req.level} (aktuell: Lv. ${aktLevel})</div>`;
  }).join('');
}