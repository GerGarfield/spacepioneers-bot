/* =========================================================
   flotten/flotten-start.js — Flug-Start-Funktionen
   - Urlaubsmodus: keine eigenen Starts; KI-Angriffe auf
     Spieler im Urlaub werden abgelehnt
   - Starts anderer Spieler laufen in deren Kontext
   - Flugzeit und Verbrauch mit der Forschung des Besitzers
   - Tageslimits für Angriffe (angriffslimit.js): 10 pro Opfer,
     5 pro Angreifer und Opfer in 24 Stunden
   - Noobschutz: geschützte Ziele nicht angreifbar; eigener
     Angriff auf KI/Spieler beendet den eigenen Schutz

   Enthält alle starte*-Funktionen:
   - starteKolonisierung
   - starteTerraforming
   - starteTransport
   - starteAngriff (dazu kapitulationsAnnahme, besitzerGesamtpunkte, npcAngriffGesperrt)
   - starteRecyclen
   - starteSammelsaveflug, starteSaveflug

   Geladen NACH flotten-helfer.js: die gemeinsamen Schritte (Urlaub, Schiffe
   prüfen, Startplanet, Flugzeit/Tritium, Flotten-ID) stehen dort.
   ========================================================= */

/* geschwindigkeit: 10–100 % (flugGeschwindigkeitProzent), sonst 100 % */
function starteKolonisierung(besitzer, zielSys, zielPos, fracht, geschwindigkeit) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteKolonisierung.apply(null, arguments)); /* 2b */
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  const check = kolonisationCheck(besitzer, zielSys, zielPos, geschwindigkeit);
  if (!check.ok) return check;
  const start = _flugStartPlanet(besitzer, null, false);
  if (!start.ok) return start;
  const { istSpieler, startKey: startPlanetKey, startPlanet: instanz } = start;
  const [startSys, startPosTxt] = startPlanetKey.split(':');
  const startPos = parseInt(startPosTxt, 10);
  let transportFracht = null;
  if (fracht && istSpieler) {
    const ladekap = SCHIFFE.kolonieschiff.ladekapazitaet;
    const gesamt = (fracht.metall || 0) + (fracht.kristall || 0) + (fracht.tritium || 0);
    if (gesamt > ladekap) return { ok: false, grund: `Fracht überschreitet Ladekapazität (${fmt(ladekap)})` };
    if ((fracht.metall || 0) > instanz.ressourcen.metall) return { ok: false, grund: 'Nicht genug Metall' };
    if ((fracht.kristall || 0) > instanz.ressourcen.kristall) return { ok: false, grund: 'Nicht genug Kristall' };
    if ((fracht.tritium || 0) > instanz.ressourcen.tritium) return { ok: false, grund: 'Nicht genug Tritium' };
    transportFracht = {
      metall: Math.floor(fracht.metall || 0),
      kristall: Math.floor(fracht.kristall || 0),
      tritium: Math.floor(fracht.tritium || 0)
    };
    instanz.ressourcen.metall -= transportFracht.metall;
    instanz.ressourcen.kristall -= transportFracht.kristall;
    instanz.ressourcen.tritium -= transportFracht.tritium;
  }
  instanz.ressourcen.tritium -= check.verbrauch;
  instanz.schiffe.kolonieschiff = (instanz.schiffe.kolonieschiff || 0) - 1;
  const jetzt = Date.now();
  state.flotten.push({
    id: neueFlottenId(jetzt),
    besitzer,
    schiffe: { kolonieschiff: 1 },
    startPlanetKey, startSys, startPos,
    zielSys, zielPos,
    abflug: jetzt,
    ankunft: jetzt + check.flugzeit * 1000,
    zweck: 'kolonie',
    fracht: transportFracht,
    geschwindigkeitsProzent: check.prozent,
    tritiumGesamt: check.verbrauch
  });
  if (istSpieler) {
    const [x, y] = zielSys.replace('sys_', '').split('_');
    const fTxt = transportFracht
      ? ` (Fracht: ⛏️ ${fmt(transportFracht.metall)} · 💎 ${fmt(transportFracht.kristall)} · ☢️ ${fmt(transportFracht.tritium)})`
      : '';
    log(`🛸 Kolonieschiff gestartet${_flugProzentTxt(check.prozent)} → Planet ${zielPos} in System ${x}, ${y} (Ankunft in ${formatZeit(check.flugzeit)}, ☢️ ${fmt(check.verbrauch)})${fTxt}`);
    spielGeaendert();
  }
  return { ok: true, flugzeit: check.flugzeit, verbrauch: check.verbrauch };
}

/* Terraforming-Flug: 1 Terraformer, Aktionskosten terraformingAktionsKosten (2,5 Mio. Met + 0,5 Mio. Tri × 2^terraformingCount) */
function starteTerraforming(besitzer, zielSys, zielPos, geschwindigkeit) {
  const prozent = flugGeschwindigkeitProzent(geschwindigkeit);
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteTerraforming.apply(null, arguments)); /* 2b */
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  if (!istMenschBesitzer(besitzer) && !besitzer.startsWith('ki:')) return { ok: false, grund: 'Unbekannter Besitzer' };

  if (!FORSCHUNGEN.terraforming) {
    return { ok: false, grund: 'Terraforming-Forschung nicht verfügbar' };
  }
  if (!SCHIFFE.terraformer) {
    return { ok: false, grund: 'Terraformer-Schiff nicht verfügbar' };
  }

  const istSpieler = istMenschBesitzer(besitzer);

  /* Klasse prüfen: nur Händler */
  if (istSpieler) {
    if (state.klasse !== 'haendler') return { ok: false, grund: 'Terraforming nur für Händler' };
  } else {
    const ki = state.ki[besitzer.substring(3)];
    if (!ki || ki.klasse !== 'haendler') return { ok: false, grund: 'Nur Händler-KIs können terraformen' };
  }

  /* Startplanet ermitteln */
  const start = _flugStartPlanet(besitzer, null, false);
  if (!start.ok) return start;
  const { startKey, startPlanet } = start;

  /* Forschung Terraforming Lv. 1 */
  const forschungLevel = istSpieler
    ? (state.forschung.terraforming || 0)
    : ((state.ki[besitzer.substring(3)].forschung && state.ki[besitzer.substring(3)].forschung.terraforming) || 0);
  if (forschungLevel < 1) return { ok: false, grund: 'Terraforming-Forschung Lv. 1 erforderlich' };

  /* Terraformer vorhanden? */
  const vorhandeneTerraformer = startPlanet.schiffe.terraformer || 0;
  if (vorhandeneTerraformer < 1) return { ok: false, grund: 'Kein Terraformer auf diesem Planeten' };

  /* Fluglimit */
  if (_flugLimitErreichtTerraforming(besitzer)) return { ok: false, grund: flugLimitGrund(besitzer) };

  /* Zielplanet prüfen */
  const zielKey = planetenSchluessel(zielSys, zielPos);
  /* der eigene Startplanet darf terraformt werden (Entfernung 0: nur Start-/Landephase) */

  const sys = state.universum && state.universum.systeme && state.universum.systeme[zielSys];
  const zielMeta = sys && sys.planeten && sys.planeten[zielPos];
  if (!zielMeta || !zielMeta.besitzer) return { ok: false, grund: 'Zielplanet existiert nicht' };
  if (zielMeta.besitzer === 'npc') return { ok: false, grund: 'NPC-Planeten können nicht terraformt werden' };

  const zielPlanet = planetVonBesitzer(zielMeta.besitzer, zielKey);
  if (!zielPlanet) return { ok: false, grund: 'Zielplanet-Daten nicht gefunden' };

  /* Cap-Check */
  const cap = TERRAFORMING_BAUFELDER_MAX;
  if ((zielPlanet.maxBaufelder || 0) >= cap) {
    return { ok: false, grund: `Planet hat bereits das Baufeld-Maximum erreicht (${cap})` };
  }

  /* Aktionskosten berechnen */
  /* gemeinsame Formel mit der Planetenvergrößerung am Handelsposten (terraformerhandel.js) */
  const tfKosten = terraformingAktionsKosten(zielPlanet, forschungLevel); /* Rabatt ab Forschungsstufe 2 */
  const aktionsKosten = { metall: tfKosten.metall, tritium: tfKosten.tritium };

  /* Flugverbrauch berechnen */
  const dist = planetenEntfernung(startPlanet.sysId, startPlanet.position, zielSys, zielPos);
  const flugVerbrauch = tritiumMitProzent(flottenTritiumVerbrauch({ terraformer: 1 }, dist, rechenKontextBesitzer(besitzer)), prozent);
  const speed = flottenGeschwindigkeit({ terraformer: 1 }, rechenKontextBesitzer(besitzer));
  if (speed <= 0) return { ok: false, grund: 'Terraformer nicht flugfähig' };
  
  // Nutze berechneFlugzeit
  const flugzeit = berechneFlugzeitMitProzent(dist, speed, prozent); /* Geschwindigkeit */
  
  const gesamtTritium = flugVerbrauch + aktionsKosten.tritium;

  /* Ressourcen prüfen */
  if (startPlanet.ressourcen.metall < aktionsKosten.metall) {
    return { ok: false, grund: `Nicht genug Metall (benötigt: ${fmt(aktionsKosten.metall)}, vorhanden: ${fmt(startPlanet.ressourcen.metall)})` };
  }
  if (startPlanet.ressourcen.tritium < gesamtTritium) {
    return { ok: false, grund: `Nicht genug Tritium (benötigt: ${fmt(gesamtTritium)}, vorhanden: ${fmt(startPlanet.ressourcen.tritium)})` };
  }

  /* Abziehen */
  startPlanet.schiffe.terraformer -= 1;
  startPlanet.ressourcen.metall -= aktionsKosten.metall;
  startPlanet.ressourcen.tritium -= gesamtTritium;

  const jetzt = Date.now();
  state.flotten.push({
    id: neueFlottenId(jetzt),
    besitzer,
    schiffe: { terraformer: 1 },
    startPlanetKey: startKey, startSys: startPlanet.sysId, startPos: startPlanet.position,
    zielPlanetKey: zielKey, zielSys, zielPos,
    abflug: jetzt, ankunft: jetzt + flugzeit * 1000,
    zweck: 'terraforming',
    geschwindigkeitsProzent: prozent,
    aktionsKosten,
    tritiumGesamt: gesamtTritium,
    istWurmloch: false
  });

  if (istSpieler) {
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    const besName = besitzerName(zielMeta.besitzer);
    log(`🌍 Terraforming gestartet${_flugProzentTxt(prozent)} → ${besName} ${zx},${zy} · Pos ${zielPos} (Ankunft in ${formatZeit(flugzeit)}, Aktionskosten: ⛏️ ${fmt(aktionsKosten.metall)} · ☢️ ${fmt(aktionsKosten.tritium)} + Flug ☢️ ${fmt(flugVerbrauch)})`);
    spielGeaendert();
  } else {
    const kiId = besitzer.substring(3);
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    _kiLog(kiId, 'terraforming', `🌍 Terraforming gestartet → ${zx},${zy} · Pos ${zielPos} (⛏️ ${fmt(aktionsKosten.metall)} · ☢️ ${fmt(aktionsKosten.tritium)})`);
  }

  return { ok: true, flugzeit, aktionsKosten, tritiumGesamt: gesamtTritium };
}

/* optionen: { hinMax, rueckMax } — Fracht „Max“ (frachtMaxFuellen: Metall → Kristall → Tritium);
   Hinfracht wird beim Start berechnet, Rückfracht erst bei Ankunft (rueckfrachtMax) */
function starteTransport(besitzer, schiffe, zielSys, zielPos, hinfracht, rueckfracht, modus, istWurmloch, optionen) {
  const hinMax = !!(optionen && optionen.hinMax);
  const prozent = flugGeschwindigkeitProzent(optionen && optionen.geschwindigkeit); /* 10–100 % */
  let rueckMax = !!(optionen && optionen.rueckMax); /* nur eigener Transport, siehe unten */
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteTransport.apply(null, arguments)); /* 2b */
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  if (modus !== 'transport' && modus !== 'stationieren' && modus !== 'lieferung') return { ok: false, grund: 'Ungültiger Modus' };
  /* Transport zum Planeten eines anderen Spielers: läuft intern als Zweck 'lieferung'
     (Fracht bleibt dort, leerer Rückflug, Rohstoffprotokoll). Für Spieler heißt es weiter „Transport“. */
  if (modus === 'transport' && istMenschBesitzer(besitzer)) {
    const sysT = state.universum && state.universum.systeme[zielSys];
    const besT = sysT && sysT.planeten && sysT.planeten[zielPos] && sysT.planeten[zielPos].besitzer;
    if (besT && besT !== besitzer && istMenschBesitzer(besT)) modus = 'lieferung';
  }
  if (modus !== 'transport') rueckMax = false; /* keine Rückfracht bei Stationieren und Transport an andere Spieler */
  if (modus === 'lieferung' && !istMenschBesitzer(besitzer)) return { ok: false, grund: 'Transporte zu anderen Spielern gibt es nur zwischen Spielern' };
  const fehler = flugLimitFehler(besitzer) || _flugSchiffeFehler(schiffe);
  if (fehler) return fehler;
  const start = _flugStartPlanet(besitzer, schiffe, istWurmloch);
  if (!start.ok) return start;
  const { istSpieler, startKey, startPlanet } = start;
  const zielKey = planetenSchluessel(zielSys, zielPos);
  if (zielKey === startKey) return { ok: false, grund: 'Start und Ziel sind identisch' };
  /* Lieferung: Ziel ist der Planet eines anderen menschlichen Spielers */
  let empfaenger = null;
  if (modus === 'lieferung') {
    const sysZ = state.universum && state.universum.systeme[zielSys];
    const eintragZ = sysZ && sysZ.planeten && sysZ.planeten[zielPos];
    empfaenger = (eintragZ && eintragZ.besitzer) || null;
    if (!empfaenger || empfaenger === besitzer || !istMenschBesitzer(empfaenger)) return { ok: false, grund: 'Zielplanet gehört keinem anderen Spieler' };
    if (!planetVonBesitzer(empfaenger, zielKey)) return { ok: false, grund: 'Zielplanet nicht gefunden' };
    if (zielImUrlaub(zielSys, zielPos)) return { ok: false, grund: 'Ziel ist im Urlaubsmodus' };
  } else {
    const zielPlanet = planetVonBesitzer(besitzer, zielKey);
    if (!zielPlanet) return { ok: false, grund: 'Zielplanet ist nicht in deinem Besitz' };
  }
  const ladekapGesamt = flottenLadekapazitaet(schiffe, rechenKontextBesitzer(besitzer));
  let hinfrachtFinal = null, rueckfrachtFinal = null;
  if (hinfracht && !hinMax) {
    const sum = (hinfracht.metall || 0) + (hinfracht.kristall || 0) + (hinfracht.tritium || 0);
    if (sum > ladekapGesamt) return { ok: false, grund: `Hinfracht überschreitet Laderaum (${fmt(ladekapGesamt)})` };
    if ((hinfracht.metall || 0) > startPlanet.ressourcen.metall) return { ok: false, grund: 'Nicht genug Metall auf Startplanet' };
    if ((hinfracht.kristall || 0) > startPlanet.ressourcen.kristall) return { ok: false, grund: 'Nicht genug Kristall auf Startplanet' };
    if ((hinfracht.tritium || 0) > startPlanet.ressourcen.tritium) return { ok: false, grund: 'Nicht genug Tritium auf Startplanet' };
    if (sum > 0) hinfrachtFinal = { metall: Math.floor(hinfracht.metall || 0), kristall: Math.floor(hinfracht.kristall || 0), tritium: Math.floor(hinfracht.tritium || 0) };
  }
  if (modus === 'lieferung' && !hinfrachtFinal && !hinMax) return { ok: false, grund: 'Bitte Rohstoffe für den Transport einladen' };
  if (rueckfracht && modus === 'transport' && !rueckMax) {
    const sum = (rueckfracht.metall || 0) + (rueckfracht.kristall || 0) + (rueckfracht.tritium || 0);
    if (sum > ladekapGesamt) return { ok: false, grund: `Rückfracht überschreitet Laderaum (${fmt(ladekapGesamt)})` };
    if (sum > 0) rueckfrachtFinal = { metall: Math.floor(rueckfracht.metall || 0), kristall: Math.floor(rueckfracht.kristall || 0), tritium: Math.floor(rueckfracht.tritium || 0) };
  }
  const dist = planetenEntfernung(startPlanet.sysId, startPlanet.position, zielSys, zielPos);
  /* Transport und Lieferung fliegen zurück (Tritium für beide Wege), Stationieren nicht */
  let { flugzeit, tritium: tritiumFluege } = _flugZeitUndTritium(besitzer, schiffe, dist, prozent, istWurmloch, modus === 'transport' || modus === 'lieferung');
  /* Jet-Stream: Transport zum eigenen Planeten nur 30 % Zeit und Tritium (Rückflug übernimmt die Dauer) */
  const jetStream = jetStreamAktiv(besitzer, modus, istWurmloch);
  if (jetStream) {
    flugzeit = jetStreamFlugzeit(flugzeit);
    tritiumFluege = jetStreamTritium(tritiumFluege);
  }
  /* Hinfracht „Max“: alles Verfügbare (Tritium abzüglich Flugkosten), Metall → Kristall → Tritium */
  if (hinMax) {
    const hf = frachtMaxFuellen({ metall: startPlanet.ressourcen.metall, kristall: startPlanet.ressourcen.kristall,
      tritium: startPlanet.ressourcen.tritium - tritiumFluege }, ladekapGesamt);
    hinfrachtFinal = (hf.metall + hf.kristall + hf.tritium > 0) ? hf : null;
    if (modus === 'lieferung' && !hinfrachtFinal) return { ok: false, grund: 'Keine Rohstoffe zum Einladen vorhanden' };
  }
  const hinfrachtTritium = hinfrachtFinal ? hinfrachtFinal.tritium : 0;
  const benoetigtTritium = tritiumFluege + hinfrachtTritium;
  if (startPlanet.ressourcen.tritium < benoetigtTritium) {
    return { ok: false, grund: `Nicht genug Tritium (benötigt: ${fmt(benoetigtTritium)}, vorhanden: ${fmt(startPlanet.ressourcen.tritium)})` };
  }
  _schiffeAbziehen(startPlanet, schiffe);
  startPlanet.ressourcen.tritium -= tritiumFluege;
  if (hinfrachtFinal) {
    startPlanet.ressourcen.metall -= hinfrachtFinal.metall;
    startPlanet.ressourcen.kristall -= hinfrachtFinal.kristall;
    startPlanet.ressourcen.tritium -= hinfrachtFinal.tritium;
  }
  const jetzt = Date.now();
  state.flotten.push({
    id: neueFlottenId(jetzt),
    besitzer, schiffe: { ...schiffe },
    startPlanetKey: startKey, startSys: startPlanet.sysId, startPos: startPlanet.position,
    zielPlanetKey: zielKey, zielSys, zielPos,
    abflug: jetzt, ankunft: jetzt + flugzeit * 1000,
    zweck: modus, fracht: hinfrachtFinal, rueckfracht: rueckMax ? null : rueckfrachtFinal,
    ...(rueckMax ? { rueckfrachtMax: true } : {}), /* Rückfracht „Max“ bei Ankunft */
    ...(empfaenger ? { empfaenger } : {}), /* Lieferung */
    tritiumGesamt: tritiumFluege,
    istWurmloch: !!istWurmloch,
    geschwindigkeitsProzent: istWurmloch ? 100 : prozent,
    ...(jetStream ? { jetStream: true } : {})
  });
  if (istSpieler) {
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    const modusTxt = modus === 'transport' ? 'Transport' : modus === 'lieferung' ? `Transport an ${besitzerName(empfaenger)}` : 'Stationierung';
    const wTxt = istWurmloch ? ' 🕳️ (Wurmloch)' : (jetStream ? ' 🌬️ (Jet-Stream)' : '') + _flugProzentTxt(prozent);
    log(`🛸 ${flottenSchiffeZuString(schiffe)} ${modusTxt}${wTxt} → ${zx},${zy} · Pos ${zielPos} (Ankunft in ${formatZeit(flugzeit)}, ☢️ ${fmt(benoetigtTritium)} gesamt)`);
    spielGeaendert();
  }
  return { ok: true, flugzeit, tritiumGesamt: benoetigtTritium, jetStream, hinfracht: hinfrachtFinal };
}

/* optionen.folgeWelle: zweite Welle eines KI-Wellenangriffs – zählt nicht extra für die Tageslimits */
/* Kapitulationsangebot: was der Angreifer über das Ziel annimmt.
   Spieler: Flotte und Verteidigung aus seinem letzten Spionagebericht dieses Ziels (nicht gesehene
   Bereiche oder kein Bericht = nichts angenommen). KI: der Stand beim Start (sie klärt ohnehin auf). */
function kapitulationsAnnahme(besitzer, zielSys, zielPos, zielBesitzer) {
  if (!istMenschBesitzer(besitzer)) {
    const p = zielBesitzer === 'npc' ? null
      : zielBesitzer.startsWith('ki:') ? (state.ki[zielBesitzer.substring(3)] || {}).planeten
      : spielerDaten(zielBesitzer).planeten;
    const pd = p && p[planetenSchluessel(zielSys, zielPos)];
    return { schiffe: { ...((pd && pd.schiffe) || {}) }, verteidigung: { ...((pd && pd.verteidigung) || {}) }, zeit: Date.now() };
  }
  const msg = (state.nachrichten || []).find(n => n.typ === 'spionage' && n.zielSys === zielSys && n.zielPos === zielPos && n.bericht);
  const b = msg ? msg.bericht : {};
  return { schiffe: { ...(b.flotte || {}) }, verteidigung: { ...(b.verteidigung || {}) }, zeit: msg ? msg.zeit : 0 };
}

/* Gesamtpunkte eines Spielers oder einer KI (Stand der letzten Punkteberechnung, wie in der Rangliste) */
function besitzerGesamtpunkte(besitzer) {
  if (!besitzer || typeof besitzer !== 'string') return 0;
  if (besitzer.startsWith('ki:')) {
    const ki = state.ki && state.ki[besitzer.substring(3)];
    return (ki && ki.punkte && ki.punkte.gesamt) || 0;
  }
  if (!istMenschBesitzer(besitzer)) return 0;
  const sd = spielerDaten(besitzer);
  return (sd && sd.punkte && sd.punkte.gesamt) || 0;
}
/* Grund, warum besitzer keine NPC-Planeten mehr angreifen darf, oder null */
function npcAngriffGesperrt(besitzer) {
  if (besitzerGesamtpunkte(besitzer) < NPC_ANGRIFF_MAX_PUNKTE) return null;
  return `Ab ${NPC_ANGRIFF_MAX_PUNKTE.toLocaleString('de-DE')} Punkten können keine NPC-Planeten mehr angegriffen werden.`;
}

function starteAngriff(besitzer, schiffe, zielSys, zielPos, istWurmloch, optionen) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteAngriff.apply(null, arguments)); /* 2b */
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  if (zielImUrlaub(zielSys, zielPos)) return { ok: false, grund: 'Ziel ist im Urlaubsmodus' };
  if (zielImNoobschutz(zielSys, zielPos)) return { ok: false, grund: 'Ziel steht unter Noobschutz' };
  if (!istMenschBesitzer(besitzer) && !besitzer.startsWith('ki:')) return { ok: false, grund: 'Unbekannter Besitzer' };
  if (besitzer.startsWith('ki:') && kiRaidpauseAktiv()) return { ok: false, grund: 'KI-Raidpause' };
  const fehler = flugLimitFehler(besitzer) || _flugSchiffeFehler(schiffe);
  if (fehler) return fehler;
  const start = _flugStartPlanet(besitzer, schiffe, istWurmloch);
  if (!start.ok) return start;
  const { istSpieler, startKey, startPlanet } = start;

  const sys = state.universum.systeme[zielSys];
  const zielPlanet = sys && sys.planeten && sys.planeten[zielPos];
  if (!zielPlanet || !zielPlanet.besitzer) return { ok: false, grund: 'Ziel existiert nicht' };
  if (zielPlanet.besitzer === besitzer) return { ok: false, grund: 'Eigene Planeten können nicht angegriffen werden' };
  if (zielPlanet.besitzer === 'npc' && zielPos !== NPC_POSITION) {
    return { ok: false, grund: 'NPC-Planeten nur auf Position 4' };
  }
  if (zielPlanet.besitzer === 'npc') { /* NPC-Angriffe nur unter NPC_ANGRIFF_MAX_PUNKTE */
    const npcSperre = npcAngriffGesperrt(besitzer);
    if (npcSperre) return { ok: false, grund: npcSperre };
  }
  if (kiAngriffGesperrt(besitzer, zielPlanet.besitzer)) return { ok: false, grund: 'Dieses Ziel kann von KIs nicht angegriffen werden' };
  /* Allianzdiplomatie: Pakt/Bündnis sperrt Angriffe, Krieg hebt die Tageslimits auf */
  const diploSperre = diploAngriffGesperrt(besitzer, zielPlanet.besitzer);
  if (diploSperre) return { ok: false, grund: diploSperre };
  const imKrieg = diploKriegZwischen(besitzer, zielPlanet.besitzer);
  const folgeWelle = !!(optionen && optionen.folgeWelle);
  if (!folgeWelle && !imKrieg) { /* Tageslimits (angriffslimit.js) */
    const limitGrund = angriffsLimitGrund(besitzer, zielPlanet.besitzer);
    if (limitGrund) return { ok: false, grund: limitGrund };
  }

  const zielKey = planetenSchluessel(zielSys, zielPos);
  if (zielKey === startKey) return { ok: false, grund: 'Start und Ziel sind identisch' };
  const dist = planetenEntfernung(startPlanet.sysId, startPlanet.position, zielSys, zielPos);
  const prozent = flugGeschwindigkeitProzent(optionen && optionen.geschwindigkeit); /* 10–100 % */
  const { flugzeit, tritium: benoetigtTritium } = _flugZeitUndTritium(besitzer, schiffe, dist, prozent, istWurmloch, true);
  if (startPlanet.ressourcen.tritium < benoetigtTritium) {
    return { ok: false, grund: `Nicht genug Tritium (benötigt: ${fmt(benoetigtTritium)}, vorhanden: ${fmt(startPlanet.ressourcen.tritium)})` };
  }
  _schiffeAbziehen(startPlanet, schiffe);
  startPlanet.ressourcen.tritium -= benoetigtTritium;
  const jetzt = Date.now();
  const angriffsFlug = {
    id: neueFlottenId(jetzt),
    besitzer, schiffe: { ...schiffe },
    startPlanetKey: startKey, startSys: startPlanet.sysId, startPos: startPlanet.position,
    zielPlanetKey: zielKey, zielSys, zielPos,
    abflug: jetzt, ankunft: jetzt + flugzeit * 1000,
    zweck: 'angriff', tritiumGesamt: benoetigtTritium,
    istWurmloch: !!istWurmloch,
    geschwindigkeitsProzent: istWurmloch ? 100 : prozent,
    /* Kapitulation nur auf Angebot des Angreifers (Annahme aus dem Spionagebericht) */
    ...(optionen && optionen.kapitulation ? { kapitulation: kapitulationsAnnahme(besitzer, zielSys, zielPos, zielPlanet.besitzer) } : {})
  };
  state.flotten.push(angriffsFlug);
  /* KIs schicken vor dem Einschlag eine Sicherheitssonde (ki/ki-sicherheitsspionage.js) */
  if (!istSpieler) kiSicherheitsSpionagePlanen(besitzer.substring(3), angriffsFlug, zielPlanet.besitzer);
  noobschutzNachAngriff(besitzer, zielPlanet.besitzer, jetzt); /* Angriff auf KI/Spieler beendet den eigenen Noobschutz */
  if (!folgeWelle) angriffZaehlen(besitzer, zielPlanet.besitzer, jetzt, zielKey, imKrieg); /* Tageslimits (Krieg zählt nicht) */
  if (istSpieler) {
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    const besName = besitzerName(zielPlanet.besitzer);
    const wTxt = istWurmloch ? ' 🕳️ (Wurmloch)' : _flugProzentTxt(prozent);
    log(`⚔️ ${flottenSchiffeZuString(schiffe)} Angriff${wTxt} gestartet → ${besName} ${zx},${zy} · Pos ${zielPos} (Ankunft in ${formatZeit(flugzeit)}, ☢️ ${fmt(benoetigtTritium)} gesamt)`);
    spielGeaendert();
  } else {
    const kiId = besitzer.substring(3);
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    const besName = besitzerName(zielPlanet.besitzer);
    _kiLog(kiId, 'angriff', `⚔️ Greift ${besName} ${zx},${zy} · Pos ${zielPos} an (${flottenSchiffeZuString(schiffe)})`);
  }
  return { ok: true, flugzeit, tritiumGesamt: benoetigtTritium };
}

/* optionen: { geschwindigkeit } — 10–100 %, sonst 100 % */
function starteRecyclen(besitzer, schiffe, zielSys, zielPos, istWurmloch, optionen) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteRecyclen.apply(null, arguments)); /* 2b */
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  if (!istMenschBesitzer(besitzer) && !besitzer.startsWith('ki:')) return { ok: false, grund: 'Unbekannter Besitzer' };
  const limitFehler = flugLimitFehler(besitzer); if (limitFehler) return limitFehler;
  if (!flottenKannRecyclen(schiffe)) return { ok: false, grund: 'Recyclen nur mit reinen Recycler-Flotten (ggf. + Mutterschiff)' };
  const schiffeFehler = _flugSchiffeFehler(schiffe); if (schiffeFehler) return schiffeFehler;
  const start = _flugStartPlanet(besitzer, schiffe, istWurmloch);
  if (!start.ok) return start;
  const { istSpieler, startKey, startPlanet } = start;
  const zielKey = planetenSchluessel(zielSys, zielPos);
  /* auch das Trümmerfeld am eigenen Startplaneten darf recycelt werden (Entfernung 0 → nur Start-/Landephase) */
  const dist = planetenEntfernung(startPlanet.sysId, startPlanet.position, zielSys, zielPos);
  const prozent = flugGeschwindigkeitProzent(optionen && optionen.geschwindigkeit); /* 10–100 % */
  const { flugzeit, tritium: benoetigtTritium } = _flugZeitUndTritium(besitzer, schiffe, dist, prozent, istWurmloch, true);
  if (startPlanet.ressourcen.tritium < benoetigtTritium) {
    return { ok: false, grund: `Nicht genug Tritium (benötigt: ${fmt(benoetigtTritium)}, vorhanden: ${fmt(startPlanet.ressourcen.tritium)})` };
  }
  _schiffeAbziehen(startPlanet, schiffe);
  startPlanet.ressourcen.tritium -= benoetigtTritium;
  const jetzt = Date.now();
  state.flotten.push({
    id: neueFlottenId(jetzt),
    besitzer, schiffe: { ...schiffe },
    startPlanetKey: startKey, startSys: startPlanet.sysId, startPos: startPlanet.position,
    zielPlanetKey: zielKey, zielSys, zielPos,
    abflug: jetzt, ankunft: jetzt + flugzeit * 1000,
    zweck: 'recyclen', tritiumGesamt: benoetigtTritium,
    istWurmloch: !!istWurmloch,
    geschwindigkeitsProzent: istWurmloch ? 100 : prozent
  });
  if (istSpieler) {
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    const wTxt = istWurmloch ? ' 🕳️ (Wurmloch)' : _flugProzentTxt(prozent);
    log(`♻️ ${flottenSchiffeZuString(schiffe)} Recyclen${wTxt} → ${zx},${zy} · Pos ${zielPos} (Ankunft in ${formatZeit(flugzeit)}, ☢️ ${fmt(benoetigtTritium)} gesamt)`);
    spielGeaendert();
  }
  return { ok: true, flugzeit, tritiumGesamt: benoetigtTritium };
}

/* Saveflug: Laderaum mit Metall, dann Kristall, dann Tritium füllen und vom Planeten abziehen */
function _saveflugFrachtLaden(planet, ladekap) {
  let frei = ladekap;
  const fracht = { metall: 0, kristall: 0, tritium: 0 };
  for (const res of ['metall', 'kristall', 'tritium']) {
    fracht[res] = Math.max(0, Math.min(frei, Math.floor(planet.ressourcen[res])));
    frei -= fracht[res];
    planet.ressourcen[res] -= fracht[res];
  }
  return fracht;
}

/* Sammelsaveflug: alle flugfähigen Schiffe aller eigenen Planeten starten gleichzeitig.
   Jede Planetenflotte ist ein Saveflug zum eigenen Planeten: halbe Dauer hin, halbe zurück
   (Rückflug, Abbruch und Erstattung laufen wie beim normalen Saveflug).
   Planeten ohne Schiffe oder mit zu wenig Tritium werden übersprungen.
   Das Fluglimit gilt hier nicht. Nur für Menschen. */
function starteSammelsaveflug(besitzer, minuten) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteSammelsaveflug(besitzer, minuten));
  if (!istMenschBesitzer(besitzer)) return { ok: false, grund: 'Nur für Spieler.' };
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  if (!sammelsaveflugMinutenGueltig(minuten)) return { ok: false, grund: 'Ungültige Dauer (1 bis 48 Stunden in 10-Minuten-Schritten).' };

  const vorschau = sammelsaveflugVorschau(minuten);
  const starten = vorschau.filter(v => v.ok);
  if (starten.length === 0) {
    const gruende = vorschau.map(v => `${planetAnzeigeName(v.key)}: ${v.grund}`).join('; ');
    return { ok: false, grund: `Kein Planet kann starten${gruende ? ' (' + gruende + ')' : ''}.` };
  }

  const jetzt = Date.now();
  const halbMs = minuten * 60 * 1000 / 2;
  const rk = rechenKontextBesitzer(besitzer);
  let tritiumSumme = 0, schiffeSumme = 0;
  starten.forEach((v, i) => {
    const p = state.planeten[v.key];
    p.ressourcen.tritium -= v.tritium;
    const fracht = _saveflugFrachtLaden(p, flottenLadekapazitaet(v.schiffe, rk));
    for (const k in v.schiffe) p.schiffe[k] -= v.schiffe[k];
    state.flotten.push({
      id: neueFlottenId(jetzt, i),
      besitzer,
      schiffe: { ...v.schiffe },
      startPlanetKey: v.key, startSys: p.sysId, startPos: p.position,
      zielPlanetKey: v.key, zielSys: p.sysId, zielPos: p.position,
      abflug: jetzt,
      ankunft: jetzt + halbMs,
      zweck: 'saveflug',
      sammel: true,
      fracht,
      geschwindigkeitsProzent: 100,
      tritiumGesamt: v.tritium,
      istWurmloch: false
    });
    tritiumSumme += v.tritium;
    schiffeSumme += v.anzahl;
  });

  const uebersprungen = vorschau.filter(v => !v.ok && v.anzahl > 0);
  const uTxt = uebersprungen.length ? ` Nicht gestartet: ${uebersprungen.map(v => `${planetAnzeigeName(v.key)} (${v.grund})`).join(', ')}.` : '';
  log(`🛡️ Sammelsaveflug: ${fmt(schiffeSumme)} Schiffe von ${starten.length} Planet${starten.length === 1 ? '' : 'en'} unterwegs, zurück in ${formatZeit(minuten * 60)}. ☢️ ${fmt(tritiumSumme)} verbraucht.${uTxt}`);
  spielGeaendert();
  return { ok: true, planeten: starten.length, schiffe: schiffeSumme, tritiumGesamt: tritiumSumme, uebersprungen: uebersprungen.map(v => v.key) };
}

/* startPlanetKey (optional, 7. Parameter)
   Wird von KI-Alarm-Saveflug genutzt, um von der angegriffenen Kolonie zu starten.
   Fallback: KI-Heimatplanet (bisheriges Verhalten). */
function starteSaveflug(besitzer, schiffe, zielSys, zielPos, geschwindigkeitsProzent, istWurmloch, startPlanetKey) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteSaveflug.apply(null, arguments)); /* 2b */
  const urlaub = _urlaubStartFehler(besitzer); if (urlaub) return urlaub;
  if (!istMenschBesitzer(besitzer) && !besitzer.startsWith('ki:')) return { ok: false, grund: 'Unbekannter Besitzer' };
  const fehler = flugLimitFehler(besitzer) || _flugSchiffeFehler(schiffe);
  if (fehler) return fehler;
  const prozent = saveflugProzent(geschwindigkeitsProzent); /* Saveflug: 5–100 % in 5er-Schritten */

  /* KIs dürfen von einer Kolonie starten (startPlanetKey), Spieler immer vom aktiven Planeten */
  const start = _flugStartPlanet(besitzer, schiffe, istWurmloch, startPlanetKey);
  if (!start.ok) return start;
  const { istSpieler, startKey, startPlanet } = start;

  const zielKey = planetenSchluessel(zielSys, zielPos);

  const dist = planetenEntfernung(startPlanet.sysId, startPlanet.position, zielSys, zielPos);
  /* Saveflug auch zum eigenen Startplaneten: Entfernung 0 → nur Start-/Landephase */

  let tritiumGesamt, flugzeit;
  if (istWurmloch) {
    tritiumGesamt = wurmlochTritiumKosten();
    flugzeit = wurmlochFlugzeit();
  } else {
    const verbrauchProFlug = flottenTritiumVerbrauchMitProzent(schiffe, dist, prozent, rechenKontextBesitzer(besitzer));
    tritiumGesamt = verbrauchProFlug * 2;
    flugzeit = flottenFlugzeitMitProzent(schiffe, dist, prozent, rechenKontextBesitzer(besitzer));
  }
  if (startPlanet.ressourcen.tritium < tritiumGesamt) {
    return { ok: false, grund: `Nicht genug Tritium (benötigt: ${fmt(tritiumGesamt)}, vorhanden: ${fmt(startPlanet.ressourcen.tritium)})` };
  }

  startPlanet.ressourcen.tritium -= tritiumGesamt;

  const fracht = _saveflugFrachtLaden(startPlanet, flottenLadekapazitaet(schiffe, rechenKontextBesitzer(besitzer)));
  _schiffeAbziehen(startPlanet, schiffe);

  const jetzt = Date.now();

  state.flotten.push({
    id: neueFlottenId(jetzt),
    besitzer,
    schiffe: { ...schiffe },
    startPlanetKey: startKey,
    startSys: startPlanet.sysId,
    startPos: startPlanet.position,
    zielPlanetKey: zielKey,
    zielSys, zielPos,
    abflug: jetzt,
    ankunft: jetzt + flugzeit * 1000,
    zweck: 'saveflug',
    fracht,
    geschwindigkeitsProzent: prozent,
    tritiumGesamt,
    istWurmloch: !!istWurmloch
  });

  if (istSpieler) {
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    const fSum = fracht.metall + fracht.kristall + fracht.tritium;
    const wTxt = istWurmloch ? ' 🕳️ (Wurmloch)' : ` mit ${prozent} % Geschwindigkeit`;
    log(`🛡️ Saveflug${wTxt} → ${zx},${zy} · Pos ${zielPos} (Ankunft in ${formatZeit(flugzeit)}). Fracht geschützt: ${fmt(fSum)}, ☢️ ${fmt(tritiumGesamt)} verbraucht.`);
    spielGeaendert();
  }
  return { ok: true, flugzeit, tritiumGesamt };
}

/* Zusatz im Log, wenn langsamer als 100 % geflogen wird */
function _flugProzentTxt(prozent) {
  return prozent < 100 ? ` mit ${prozent} % Geschwindigkeit` : '';
}
