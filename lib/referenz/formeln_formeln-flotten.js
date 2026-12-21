/* =========================================================
   formeln-flotten.js — Fluglimit, Mischflotten, Wurmloch, Spionage-Bereiche
   - +flottenStrukturSumme, kannWurmlochForschen, _rueckflugDauerMs
   - +berechneFlugzeit (Potenz 0.75 + 300s Start/Landung)
   - berechneFlugzeit: optionaler Parameter optionen;
     Spionageflüge ohne 300s Start-/Landephase
   - flugLimitFuerBesitzer für alle menschlichen Spieler
   - Geschwindigkeit/Verbrauch mit Rechenkontext rk des
     Besitzers (vorher immer die Forschung des Spielers)
   - Spionageflüge dauern nur die Hälfte (SPIONAGE_FLUGZEIT_FAKTOR)
   - Flugzeit-Entfernung in Stufen ohne Sprünge (flugEffektiveEntfernung)
   ========================================================= */

/* Spionageflüge (Hin- und Rückflug, Spieler und KIs) dauern nur die Hälfte */
const SPIONAGE_FLUGZEIT_FAKTOR = 0.5;

/* Fluggeschwindigkeit für alle Flüge wählbar (10 % bis 100 % in 10er-Schritten).
   Langsamer fliegen: Flugzeit über die verringerte Geschwindigkeit (berechneFlugzeit mit speed × p),
   Tritium sinkt im selben Verhältnis (wie beim Saveflug: Verbrauch × p). Rückflüge übernehmen die
   Dauer des Hinflugs und damit die Geschwindigkeit. Saveflug behält seine eigene Auswahl (5–100 %). */
const FLUG_GESCHWINDIGKEITEN = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

/* Nur erlaubte Werte, alles andere (fehlt, Kommazahl, Text, 55, 0, 150 …) wird 100 */
function flugGeschwindigkeitProzent(wert) {
  return FLUG_GESCHWINDIGKEITEN.includes(wert) ? wert : 100;
}

/* Flugzeit mit Geschwindigkeit in Prozent (prozent bereits geprüft) */
function berechneFlugzeitMitProzent(dist, speed, prozent, optionen) {
  return berechneFlugzeit(dist, speed * flugGeschwindigkeitProzent(prozent) / 100, optionen);
}

/* Tritium-Verbrauch (bei 100 %) auf die gewählte Geschwindigkeit umrechnen, aufgerundet */
function tritiumMitProzent(verbrauch100, prozent) {
  return Math.ceil(verbrauch100 * flugGeschwindigkeitProzent(prozent) / 100 - 1e-9);
}

/* Entfernung für die Flugzeit in Stufen wie bei Steuerstufen (FLUG_ENTFERNUNG_STUFEN):
   bis zur ersten Grenze zählt dist^potenz, ab jeder Grenze wächst der Wert nur noch mit der
   kleineren Potenz ((dist / grenze)^potenz). So dauert ein weiteres Ziel nie kürzer als ein näheres. */
function flugEffektiveEntfernung(dist) {
  if (!(dist > 0)) return 0;
  let grenze = 0, wert = 0;
  for (const s of FLUG_ENTFERNUNG_STUFEN) {
    const d = Math.min(dist, s.bis);
    wert = grenze === 0 ? Math.pow(d, s.potenz) : wert * Math.pow(d / grenze, s.potenz);
    if (dist <= s.bis) break;
    grenze = s.bis;
  }
  return wert;
}

/* Zentrale Flugzeit-Berechnung
   - optionen.istSpionage === true → KEINE Start-/Landephase
   - Spionage: Basiszeit × SPIONAGE_FLUGZEIT_FAKTOR
     (gilt für Hin- UND Rückflug, da Rückflug aus Hinflugdauer abgeleitet wird) */
function berechneFlugzeit(dist, speed, optionen) {
  if (speed <= 0) return 0;
  // Entfernung in Stufen (bis 5: ^0,75, 5–10: ^0,7, darüber ^0,65)
  const effektiveDist = flugEffektiveEntfernung(dist);
  // Basis-Flugzeit
  const basisZeit = (effektiveDist * FLUGZEIT_FAKTOR) / speed;
  // + 5 Minuten (300 Sekunden) für Start- und Landephase — NICHT bei Spionage
  const istSpionage = !!(optionen && optionen.istSpionage === true);
  if (istSpionage) return Math.max(1, Math.ceil(basisZeit * SPIONAGE_FLUGZEIT_FAKTOR * SPEED.flugzeit)); /* Spionageflüge halb so lang */
  return Math.ceil((basisZeit + 300) * SPEED.flugzeit); /* Speed */
}

function flugLimitFuerBesitzer(besitzer) {
  if (!besitzer) return 0;
  if (istMenschBesitzer(besitzer)) return spielerDaten(besitzer).forschung.navigationstechnik || 0;
  if (besitzer.startsWith('ki:')) {
    const ki = state.ki[besitzer.substring(3)];
    return (ki && ki.forschung && ki.forschung.navigationstechnik) || 0;
  }
  return 0;
}

/* Trümmerfeld und Planet teilen sich nur die Koordinaten, sie sind getrennte Dinge:
   Recycler fliegen zum Feld, nicht zum Planeten. Ein fremder Flug ist für den Besitzer
   des Planeten an diesen Koordinaten nur sichtbar, wenn er dem Planeten gilt. */
function flugGiltPlanet(f) {
  return !!f && f.zweck !== 'recyclen' && f.zweck !== 'verleih-recyclen'; /* auch geliehene Recycler (recyclerverleih.js) */
}

/* Flottenflüge (ohne Spionageflüge, die haben ein eigenes Limit) */
function zaehleAktiveFluege(besitzer) {
  if (!state.flotten || state.flotten.length === 0) return 0;
  return state.flotten.filter(f =>
    f.besitzer === besitzer &&
    FLUG_AKTIVE_ZWECKE.includes(f.zweck) &&
    !SPIONAGE_FLUG_ZWECKE.includes(f.zweck)
  ).length;
}

function flugLimitErreicht(besitzer) {
  const limit = flugLimitFuerBesitzer(besitzer);
  const aktiv = zaehleAktiveFluege(besitzer);
  return aktiv >= limit;
}

/* Spionageflüge (Hin- und Rückflug): eigenes Limit, ebenfalls 1 je Stufe Navigationstechnik */
function zaehleSpionageFluege(besitzer) {
  if (!state.flotten || state.flotten.length === 0) return 0;
  return state.flotten.filter(f => f.besitzer === besitzer && SPIONAGE_FLUG_ZWECKE.includes(f.zweck)).length;
}
function spionageLimitErreicht(besitzer) {
  return zaehleSpionageFluege(besitzer) >= flugLimitFuerBesitzer(besitzer);
}
/* null = noch Platz für einen Spionageflug */
function spionageLimitFehler(besitzer) {
  return spionageLimitErreicht(besitzer)
    ? { ok: false, grund: `Spionagelimit erreicht (Navigationstechnik Stufe ${flugLimitFuerBesitzer(besitzer)})` } : null;
}

/* Meldung bei vollem Fluglimit */
function flugLimitGrund(besitzer) {
  return `Fluglimit erreicht (Navigationstechnik Stufe ${flugLimitFuerBesitzer(besitzer)})`;
}
/* null = noch Platz für einen Flug */
function flugLimitFehler(besitzer) {
  return flugLimitErreicht(besitzer) ? { ok: false, grund: flugLimitGrund(besitzer) } : null;
}

function spionageBereicheBerechnen(sondenAnzahl, eigeneStufe, zielStufe, istNpc) {
  if (istNpc) {
    return { ressourcen: true, gebaeude: false, flotte: false, verteidigung: false, forschung: false, benoetigt: 1 };
  }
  const benoetigt = Math.max(1, 5 + (zielStufe - eigeneStufe));
  const sichtbar = { ressourcen: true, gebaeude: false, flotte: false, verteidigung: false, forschung: false, benoetigt };

  if (sondenAnzahl >= benoetigt) {
    sichtbar.gebaeude = true;
    sichtbar.flotte = true;
    sichtbar.verteidigung = true;
    sichtbar.forschung = true;
    return sichtbar;
  }
  for (let i = 0; i < SPIONAGE_BEREICHE.length; i++) {
    const schwelle = 1 + Math.ceil((i + 1) * (benoetigt - 1) / 4);
    if (sondenAnzahl >= schwelle) {
      sichtbar[SPIONAGE_BEREICHE[i]] = true;
    }
  }
  return sichtbar;
}

function kiAngriffLohntSich(zielRessourcen, ladekapazitaet, schwelleProzent) {
  if (!ladekapazitaet || ladekapazitaet <= 0) return false;
  if (!zielRessourcen) return false;
  const schwelle = ladekapazitaet * (schwelleProzent || 0.75);
  const beute50 =
    Math.floor((zielRessourcen.metall || 0) * 0.5) +
    Math.floor((zielRessourcen.kristall || 0) * 0.5) +
    Math.floor((zielRessourcen.tritium || 0) * 0.5);
  const tatsaechlich = Math.min(beute50, ladekapazitaet);
  return tatsaechlich >= schwelle;
}

/* =========================================================
   Mischflotten
   ========================================================= */

function flottenGeschwindigkeit(schiffe, rk) {
  if (!schiffe) return 0;
  let minSpeed = Infinity;
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    const s = SCHIFFE[key];
    if (!s || !s.geschwindigkeit) continue;
    const speed = schiffGeschwindigkeit(s, rk);
    if (speed < minSpeed) minSpeed = speed;
  }
  return minSpeed === Infinity ? 0 : minSpeed;
}

function schiffNominalGeschwindigkeit(s, rk) {
  return schiffGeschwindigkeit(s, rk);
}

/* anteil (optional, nur Saveflug): gedrosselte Geschwindigkeit als Anteil, z. B. 0,35 für 35 % */
function flottenTritiumVerbrauch(schiffe, dist, rk, anteil) {
  if (!schiffe) return 0;
  const baseFleetSpeed = flottenGeschwindigkeit(schiffe, rk);
  if (baseFleetSpeed <= 0) return 0;
  const fleetSpeed = anteil === undefined ? baseFleetSpeed : baseFleetSpeed * anteil;
  let sum = 0;
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    const s = SCHIFFE[key];
    if (!s) continue;
    const nominal = schiffNominalGeschwindigkeit(s, rk);
    if (nominal <= 0) continue;
    const faktor = fleetSpeed / nominal;
    const verbrauch = (s.verbrauchProParsec || 0) * faktor * dist * anz;
    sum += verbrauch;
  }
  return Math.ceil(sum);
}

/* Frachterweiterung (nur Forscher): Laderaum der Kriegsschiffe (SCHIFFE[..].frachterweiterung)
   verdoppelt sich je Stufe. rk = Rechenkontext des Besitzers; ohne rk kein Bonus. */
function frachterweiterungFaktor(rk) {
  if (!rk || rk.klasse !== 'forscher') return 1;
  const f = FORSCHUNGEN.frachterweiterung;
  const max = f ? f.maxLevel : 0;
  const lvl = Math.min(max, Math.max(0, Math.floor(_rkForschung(rk, 'frachterweiterung') || 0)));
  return Math.pow(2, lvl);
}
/* Ökologie: Trümmerfelder sind für den Forscher je Stufe 2 % größer (max. Stufe 10 = +20 %).
   Gespeichert bleibt die echte Menge; Anzeige und Bergung rechnen mit dem Faktor des Betrachters. */
function oekologieFaktor(rk) {
  if (!rk) return 1;
  const f = FORSCHUNGEN.oekologie;
  const lvl = Math.min(f ? f.maxLevel : 0, Math.max(0, Math.floor(_rkForschung(rk, 'oekologie') || 0)));
  return 1 + 0.02 * lvl;
}
/* Trümmerfeld so, wie es der Besitzer von rk sieht (ohne rk: aktiver Spieler) */
function truemmerfeldSicht(tf, rk) {
  if (!tf) return tf;
  const fa = oekologieFaktor(rk || rechenKontextSpieler());
  return { metall: Math.floor((tf.metall || 0) * fa), kristall: Math.floor((tf.kristall || 0) * fa) };
}
function schiffLadekapazitaet(key, rk) {
  const s = SCHIFFE[key];
  if (!s) return 0;
  return (s.ladekapazitaet || 0) * (s.frachterweiterung ? frachterweiterungFaktor(rk) : 1);
}

function flottenLadekapazitaet(schiffe, rk) {
  if (!schiffe) return 0;
  let sum = 0;
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    if (!SCHIFFE[key]) continue;
    sum += schiffLadekapazitaet(key, rk) * anz;
  }
  return sum;
}

/* Recycler für ein Trümmerfeld (Vorauswahl im Flottenbefehl): so viele, wie der Laderaum braucht,
   höchstens der Bestand. Megarecycler zuerst; reichen sie allein, fliegen sie allein.
   Ohne Feld (vorab schicken) ein Schiff. */
function recyclerAuswahlFuer(tf, bestand, rk) {
  const sicht = tf ? truemmerfeldSicht(tf, rk) : null;
  const menge = sicht ? (sicht.metall || 0) + (sicht.kristall || 0) : 0;
  const hatM = Math.max(0, Math.floor((bestand && bestand.megarecycler) || 0));
  const hatR = Math.max(0, Math.floor((bestand && bestand.recycler) || 0));
  const auswahl = {};
  if (hatM + hatR > 0) {
    if (menge <= 0) auswahl[hatR ? 'recycler' : 'megarecycler'] = 1;
    else {
      const m = Math.min(hatM, Math.ceil(menge / schiffLadekapazitaet('megarecycler', rk)));
      if (m > 0) auswahl.megarecycler = m;
      const rest = menge - m * schiffLadekapazitaet('megarecycler', rk);
      if (rest > 0 && hatR > 0) auswahl.recycler = Math.min(hatR, Math.ceil(rest / schiffLadekapazitaet('recycler', rk)));
    }
  }
  const laderaum = flottenLadekapazitaet(auswahl, rk);
  return { auswahl, menge, laderaum, reicht: hatM + hatR > 0 && laderaum >= menge };
}

function flottenAnzahlSumme(schiffe) {
  if (!schiffe) return 0;
  let sum = 0;
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    sum += anz;
  }
  return sum;
}

function flottenSchiffeZuString(schiffe) {
  if (!schiffe) return '';
  const parts = [];
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    const s = SCHIFFE[key];
    if (!s) continue;
    parts.push(`${anz}× ${s.name}`);
  }
  return parts.join(' · ');
}

/* =========================================================
   Sammelsaveflug — Dauer prüfen, Tritium-Prozentsatz, Vorschau je Planet
   ========================================================= */

function sammelsaveflugMinutenGueltig(minuten) {
  const S = SAMMELSAVEFLUG;
  return Number.isInteger(minuten) && minuten >= S.minMinuten && minuten <= S.maxMinuten && minuten % S.schrittMinuten === 0;
}

/* 100 % bei 1 Stunde, linear fallend bis 1 % bei 48 Stunden */
function sammelsaveflugProzent(minuten) {
  const S = SAMMELSAVEFLUG;
  const m = Math.max(S.minMinuten, Math.min(S.maxMinuten, minuten));
  const anteil = (m - S.minMinuten) / (S.maxMinuten - S.minMinuten);
  return 100 - (100 - S.minProzent) * anteil;
}

function sammelsaveflugTritium(anzahlSchiffe, minuten) {
  if (anzahlSchiffe <= 0) return 0;
  return Math.ceil(anzahlSchiffe * SAMMELSAVEFLUG.tritiumProSchiff * sammelsaveflugProzent(minuten) / 100 - 1e-9);
}

/* Flugfähige Schiffe eines Planeten (ohne Solarsatelliten u. ä.) */
function sammelsaveflugSchiffe(planet) {
  const schiffe = {};
  let anzahl = 0;
  for (const k in (planet && planet.schiffe) || {}) {
    const anz = planet.schiffe[k] || 0;
    if (anz <= 0 || !SCHIFFE[k] || !SCHIFFE[k].geschwindigkeit) continue;
    schiffe[k] = anz;
    anzahl += anz;
  }
  return { schiffe, anzahl };
}

/* Vorschau für alle eigenen Planeten des aktuellen Spielers:
   [{ key, schiffe, anzahl, tritium, ok, grund }] */
function sammelsaveflugVorschau(minuten) {
  const liste = [];
  const reihe = Array.isArray(state.planetenReihenfolge) ? state.planetenReihenfolge.filter(k => state.planeten[k]) : [];
  for (const k in state.planeten) if (!reihe.includes(k)) reihe.push(k);
  for (const key of reihe) {
    const p = state.planeten[key];
    if (!p) continue;
    const { schiffe, anzahl } = sammelsaveflugSchiffe(p);
    const tritium = sammelsaveflugTritium(anzahl, minuten);
    let grund = null;
    if (anzahl === 0) grund = 'keine flugfähigen Schiffe';
    else if ((p.ressourcen.tritium || 0) < tritium) grund = `zu wenig Tritium (${fmt(Math.floor(p.ressourcen.tritium || 0))} von ${fmt(tritium)})`;
    liste.push({ key, schiffe, anzahl, tritium, ok: !grund, grund });
  }
  return liste;
}

/* =========================================================
   Saveflug — eigene Geschwindigkeit in 5er-Schritten (5–100 %);
   alle anderen Flüge nutzen flugGeschwindigkeitProzent (10er-Schritte)
   ========================================================= */

/* Saveflug-Geschwindigkeit auf 5er-Schritte runden (5–100 %), ohne Angabe 100 % */
function saveflugProzent(wert) {
  return Math.max(5, Math.min(100, Math.round((wert || 100) / 5) * 5));
}

function flottenTritiumVerbrauchMitProzent(schiffe, dist, prozent, rk) {
  return flottenTritiumVerbrauch(schiffe, dist, rk, saveflugProzent(prozent) / 100);
}

function flottenFlugzeitMitProzent(schiffe, dist, prozent, rk) {
  const baseFleetSpeed = flottenGeschwindigkeit(schiffe, rk);
  if (baseFleetSpeed <= 0) return 0;
  const effectiveSpeed = baseFleetSpeed * (saveflugProzent(prozent) / 100);
  if (effectiveSpeed <= 0) return 0;
  return berechneFlugzeit(dist, effectiveSpeed);
}

/* =========================================================
   Wurmloch + Kolonieschiff
   ========================================================= */

function wurmlochFlugzeit() {
  const lvl = state.forschung.hyperraumantrieb || 0;
  const sek = WURMLOCH_BASIS_SEK - lvl * WURMLOCH_REDUKTION_PRO_STUFE;
  return Math.max(60, Math.round(Math.max(60, sek) * SPEED.flugzeit)); /* Speed */
}

function wurmlochTritiumKosten() {
  return WURMLOCH_TRITIUM_KOSTEN;
}

/* Summe der Strukturpunkte (ohne Mutterschiff) für Wurmloch-Kapazität */
function flottenStrukturSumme(schiffe) {
  if (!schiffe) return 0;
  let sum = 0;
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    if (key === 'mutterschiff') continue;
    const s = SCHIFFE[key];
    if (!s || !s.struktur) continue;
    sum += s.struktur * anz;
  }
  return sum;
}

/* Wurmloch-Kapazität der Flotte: je ausgewähltem Mutterschiff wurmlochKapazitaet Struktur */
function wurmlochKapazitaetFuer(schiffe) {
  return Math.max(0, Math.floor((schiffe && schiffe.mutterschiff) || 0)) * SCHIFFE.mutterschiff.wurmlochKapazitaet;
}

/* Laderaum für Beute: beim Wurmloch zählt nur der Laderaum der mitgenommenen Schiffe,
   nicht der des Mutterschiffs (es dient nur dem Transport) */
function flottenBeuteLaderaum(schiffe, rk, istWurmloch) {
  if (!istWurmloch || !schiffe || !schiffe.mutterschiff) return flottenLadekapazitaet(schiffe, rk);
  const ohne = { ...schiffe };
  delete ohne.mutterschiff;
  return flottenLadekapazitaet(ohne, rk);
}

/* Wurmloch verfügbar? (Krieger + Sensor Lv. 1) */
function kannWurmlochForschen() {
  return state.klasse === 'krieger' && (state.forschung.wurmlochsensor || 0) >= 1;
}

/* Rückflugdauer: Wurmlochflüge nutzen Wurmloch-Zeit */
/* Transport „Max“: so viel wie verfügbar und der Laderaum zulässt,
   zuerst Metall, dann Kristall, dann Tritium (Raids laden dagegen gleichmäßig). */
function frachtMaxFuellen(verfuegbar, laderaum) {
  let frei = Math.max(0, Math.floor(laderaum || 0));
  const fracht = { metall: 0, kristall: 0, tritium: 0 };
  for (const r of ['metall', 'kristall', 'tritium']) {
    const menge = Math.min(frei, Math.max(0, Math.floor((verfuegbar && verfuegbar[r]) || 0)));
    fracht[r] = menge;
    frei -= menge;
  }
  return fracht;
}

/* Jet-Stream: gilt nur für Transporte eines Spielers zum eigenen Planeten.
   modus muss bereits 'transport' sein (Transporte an andere Spieler laufen als 'lieferung'). */
function jetStreamAktiv(besitzer, modus, istWurmloch) {
  return modus === 'transport' && !istWurmloch && istMenschBesitzer(besitzer);
}
function jetStreamFlugzeit(flugzeit) { return flugzeit * JETSTREAM_ZEIT_FAKTOR; }
function jetStreamTritium(tritium) { return Math.ceil(tritium * JETSTREAM_TRITIUM_FAKTOR); }

function _rueckflugDauerMs(f) {
  if (f && f.istWurmloch) return wurmlochFlugzeit() * 1000;
  return f.ankunft - f.abflug;
}

