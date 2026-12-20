/* =========================================================
   spionage.js — Spionage-Befehl + Berichts-Generierung
   - spionageInfo trägt flotteSchiffe + aufklaerung
   - Nutzt zentrale berechneFlugzeit
   - Spionageflüge ohne 5-Min-Start-/Landephase
   - Sofort-Speichern nur noch bei Spieler-Sonden
   - spielGeaendert() statt render()/speichern()
   - Urlaubsmodus: keine eigenen Sonden, Spieler im Urlaub
     kann nicht ausspioniert werden
   - Sonden anderer Spieler in deren Kontext,
     Berichte über alle menschlichen Spieler
   - Sondengeschwindigkeit mit der Forschung des Besitzers
   - starteSpionage gibt die Flug-ID zurück (Spionagefenster), Sicherheitssonden der KI
     (spionageInfo.sicherheitsCheck, ki/ki-sicherheitsspionage.js), spionageFensterStand
   ========================================================= */

/* geschwindigkeit (7. Parameter): 10–100 %, sonst 100 % (KI und Schnellknopf „S“: 100 %) */
function starteSpionage(besitzer, zielSys, zielPos, sondenAnzahl, extraInfo, startPlanetKey, geschwindigkeit) {
  if (istFremderSpieler(besitzer)) return mitSpieler(besitzer, () => starteSpionage.apply(null, arguments)); /* 2b */
  const istSpieler = istMenschBesitzer(besitzer);
  if (!istSpieler && !besitzer.startsWith('ki:')) {
    return { ok: false, grund: 'Unbekannter Besitzer' };
  }
  /* Urlaubsmodus */
  if (istSpieler && spielerImUrlaub()) return { ok: false, grund: 'Im Urlaubsmodus können keine Sonden starten.' };
  if (zielImUrlaub(zielSys, zielPos)) return { ok: false, grund: 'Ziel ist im Urlaubsmodus' };
  const limitFehler = flugLimitFehler(besitzer);
  if (limitFehler) return limitFehler;
  if (sondenAnzahl <= 0 || !Number.isInteger(sondenAnzahl)) {
    return { ok: false, grund: 'Ungültige Sondenanzahl' };
  }

  let startKey, startPlanet;
  if (istSpieler) {
    startKey = startPlanetKey || state.aktiverPlanet;
    if (!startKey) return { ok: false, grund: 'Kein Startplanet angegeben' };
    startPlanet = state.planeten[startKey];
  } else {
    const ki = state.ki[besitzer.substring(3)];
    if (!ki || !ki.heimatPlanet) return { ok: false, grund: 'KI-Heimatplanet unbekannt' };
    startKey = ki.heimatPlanet;
    startPlanet = ki.planeten[startKey];
  }
  if (!startPlanet) return { ok: false, grund: 'Startplanet nicht gefunden' };
  if ((startPlanet.schiffe.spionagesonde || 0) < sondenAnzahl) {
    return { ok: false, grund: `Nicht genug Spionagesonden (${startPlanet.schiffe.spionagesonde || 0}/${sondenAnzahl})` };
  }

  const sys = state.universum.systeme[zielSys];
  const zielPlanet = sys && sys.planeten && sys.planeten[zielPos];
  if (!zielPlanet || !zielPlanet.besitzer) return { ok: false, grund: 'Ziel existiert nicht' };
  if (zielPlanet.besitzer === besitzer) return { ok: false, grund: 'Eigene Planeten können nicht ausspioniert werden' };

  const s = SCHIFFE.spionagesonde;
  const dist = planetenEntfernung(startPlanet.sysId, startPlanet.position, zielSys, zielPos);
  const speed = schiffGeschwindigkeit(s, rechenKontextBesitzer(besitzer));
  /* Spionage ohne 5-Min-Start-/Landephase */
  const prozent = flugGeschwindigkeitProzent(geschwindigkeit);
  const flugzeit = berechneFlugzeitMitProzent(dist, speed, prozent, { istSpionage: true });
  const verbrauch = tritiumMitProzent(Math.ceil(dist * (s.verbrauchProParsec || 0)) * sondenAnzahl, prozent);

  if (startPlanet.ressourcen.tritium < verbrauch) {
    return { ok: false, grund: `Nicht genug Tritium (benötigt: ${fmt(verbrauch)})` };
  }

  const eigeneStufe = istSpieler
    ? (state.forschung.spionagetechnik || 0)
    : ((state.ki[besitzer.substring(3)].forschung.spionagetechnik) || 0);
  const zielStufe = spionageZielStufe(zielPlanet.besitzer);

  startPlanet.schiffe.spionagesonde -= sondenAnzahl;
  startPlanet.ressourcen.tritium -= verbrauch;

  const jetzt = Date.now();
  const flugId = neueFlottenId(jetzt);
  state.flotten.push({
    id: flugId,
    besitzer,
    schiffe: { spionagesonde: sondenAnzahl },
    startPlanetKey: startKey,
    startSys: startPlanet.sysId,
    startPos: startPlanet.position,
    zielSys, zielPos,
    abflug: jetzt,
    ankunft: jetzt + flugzeit * 1000,
    zweck: 'spionage',
    tritiumGesamt: verbrauch,
    geschwindigkeitsProzent: prozent,
    spionageInfo: {
      eigeneStufe,
      zielStufe,
      sondenAnzahl,
      kiPendingAngriff: (extraInfo && extraInfo.schiffKey) ? {
        schiffKey: extraInfo.schiffKey,
        anzahl: extraInfo.anzahl,
        dynamischeAnzahl: extraInfo.dynamischeAnzahl || false,
        maxAnzahl: extraInfo.maxAnzahl || 0
      } : null,
      flotteSchiffe: (extraInfo && extraInfo.flotteSchiffe) ? extraInfo.flotteSchiffe : null,
      aufklaerung: (extraInfo && extraInfo.aufklaerung === true) ? true : false,
      /* PvP-Absicht mitspeichern, sonde wurde sonst ohne Folgeangriff verschickt */
      pvpPendingAngriff: (extraInfo && extraInfo.pvpPendingAngriff) ? extraInfo.pvpPendingAngriff : null,
      /* Sicherheitssonde vor einem KI-Angriff (ki/ki-sicherheitsspionage.js) */
      sicherheitsCheck: (extraInfo && extraInfo.sicherheitsCheck) ? extraInfo.sicherheitsCheck : null
    }
  });

  if (istSpieler) {
    const [zx, zy] = zielSys.replace('sys_', '').split('_');
    log(`🔍 ${sondenAnzahl}× Spionagesonde${prozent < 100 ? ` mit ${prozent} % Geschwindigkeit` : ''} → ${zx},${zy} · Pos ${zielPos} (Ankunft in ${formatZeit(flugzeit)})`);
    /* nur bei eigenen Sonden sofort speichern (wie bei den
       anderen Flugstarts). KI-Sonden landen im 5-Sekunden-Speichern;
       vorher kostete das sofortige Speichern bei 200 KIs den Grossteil
       der Rechenzeit. */
    spielGeaendert();
  }
  return { ok: true, flugzeit, flugId, ankunft: jetzt + flugzeit * 1000 };
}

/* Spionagefenster: Was zeigt das Fenster für die zuletzt gestartete Mission?
   fenster = { flugId, ankunft }, flotten/nachrichten = eigene Daten, jetzt = Zeit in ms.
   → { art: 'flug', rest } (Sekunden bis zur Ankunft) | { art: 'bericht', msg } | { art: 'weg' } */
function spionageFensterStand(fenster, flotten, nachrichten, jetzt) {
  if (!fenster || !fenster.flugId) return { art: 'weg' };
  const msg = (nachrichten || []).find(n => n.typ === 'spionage' && n.flugId === fenster.flugId);
  if (msg) return { art: 'bericht', msg };
  const f = (flotten || []).find(x => x.id === fenster.flugId && x.zweck === 'spionage');
  const ankunft = f ? f.ankunft : fenster.ankunft;
  if (!f && !(ankunft > jetzt)) return { art: 'weg' }; /* Sonde verloren, kein Bericht */
  return { art: 'flug', rest: Math.max(0, (ankunft - jetzt) / 1000) };
}

/* Planetendaten (Schiffe, Verteidigung) des Spionageziels; NPC/fehlend → null */
function spionageZielPlanetDaten(zielBesitzer, zielSys, zielPos) {
  const key = planetenSchluessel(zielSys, zielPos);
  if (zielBesitzer && zielBesitzer.startsWith('ki:')) {
    const ki = state.ki[zielBesitzer.substring(3)];
    return (ki && ki.planeten && ki.planeten[key]) || null;
  }
  if (istMenschBesitzer(zielBesitzer)) return spielerDaten(zielBesitzer).planeten[key] || null;
  return null;
}
function _spForschungKlasse(b) {
  if (istMenschBesitzer(b)) { const sd = spielerDaten(b); return { forschung: sd.forschung || {}, klasse: sd.klasse }; }
  if (b && b.startsWith('ki:')) { const ki = state.ki[b.substring(3)]; return { forschung: (ki && ki.forschung) || {}, klasse: ki && ki.klasse }; }
  return { forschung: {}, klasse: null };
}

/* Spionageabwehr in Prozent (0–1): 2 % je Schiff und Verteidigungsanlage auf dem Planeten */
function spionageAbwehrChance(pd) {
  if (!pd) return 0;
  let n = 0;
  for (const k in (pd.schiffe || {})) n += Math.max(0, pd.schiffe[k] || 0);
  for (const k in (pd.verteidigung || {})) n += Math.max(0, pd.verteidigung[k] || 0);
  return Math.min(1, n * SPIONAGEABWEHR_PRO_EINHEIT);
}

/* Ankunft der Sonden: entdeckt? Dann kämpft der Planet gegen sie (normale Kampfberechnung).
   Abgeschossene Sonden werden zum Trümmerfeld am Zielplaneten. Der Planet verliert nichts
   (Sonden haben keine Waffen). → { chance, entdeckt, abgeschossen, truemmerfeld } */
function spionageAbwehrPruefen(f, zielBesitzer, sondenAnzahl) {
  const pd = spionageZielPlanetDaten(zielBesitzer, f.zielSys, f.zielPos);
  const chance = spionageAbwehrChance(pd);
  const erg = { chance, entdeckt: false, abgeschossen: 0, truemmerfeld: { metall: 0, kristall: 0 } };
  if (!pd || chance <= 0 || sondenAnzahl <= 0 || Math.random() >= chance) return erg;
  erg.entdeckt = true;
  const r = simuliereKampf({ spionagesonde: sondenAnzahl }, _spForschungKlasse(f.besitzer),
    { ...(pd.schiffe || {}) }, { ...(pd.verteidigung || {}) }, _spForschungKlasse(zielBesitzer));
  erg.abgeschossen = Math.max(0, sondenAnzahl - ((r.angreiferUeberlebt && r.angreiferUeberlebt.spionagesonde) || 0));
  if (erg.abgeschossen > 0) {
    erg.truemmerfeld = verteidigungTruemmerfeld({}, [{ spionagesonde: erg.abgeschossen }]);
    if (erg.truemmerfeld.metall > 0 || erg.truemmerfeld.kristall > 0) {
      if (!state.universum.truemmerfelder) state.universum.truemmerfelder = {};
      const tfKey = planetenSchluessel(f.zielSys, f.zielPos);
      if (!state.universum.truemmerfelder[tfKey]) state.universum.truemmerfelder[tfKey] = { metall: 0, kristall: 0 };
      state.universum.truemmerfelder[tfKey].metall += erg.truemmerfeld.metall;
      state.universum.truemmerfelder[tfKey].kristall += erg.truemmerfeld.kristall;
    }
  }
  return erg;
}

/* was hat der Spion gesehen? (für die Nachricht an den Ausspionierten) */
function spionageGesehenText(sichtbar) {
  if (sichtbar && sichtbar.gebaeude && sichtbar.flotte && sichtbar.verteidigung && sichtbar.forschung) {
    return 'Der Halunke weiß leider alles über uns, wir sollten uns in Sicherheit bringen.';
  }
  const teile = ['unsere Rohstoffe'];
  if (sichtbar && sichtbar.gebaeude) teile.push('unsere Gebäude');
  if (sichtbar && sichtbar.flotte) teile.push('unsere Flotte');
  if (sichtbar && sichtbar.verteidigung) teile.push('unsere Verteidigung');
  const liste = teile.length === 1 ? teile[0] : teile.slice(0, -1).join(', ') + ' und ' + teile[teile.length - 1];
  return `Folgende Informationen hat er dadurch erhalten: ${liste}.`;
}
function _spKoordText(sysId, pos, name) {
  const [x, y] = String(sysId || '').replace('sys_', '').split('_');
  return `${name ? name + ' ' : ''}(${x},${y} · Pos ${pos})`;
}

/* Nachricht an einen ausspionierten Spieler */
function spionageOpferBenachrichtigen(f, zielBesitzer, sichtbar, abwehr) {
  if (!istMenschBesitzer(zielBesitzer)) return;
  const spion = besitzerName(f.besitzer);
  const spionOrt = _spKoordText(f.startSys, f.startPos, planetNameImSystem(f.besitzer, f.startSys, f.startPos));
  const zielOrt = _spKoordText(f.zielSys, f.zielPos, planetNameImSystem(zielBesitzer, f.zielSys, f.zielPos));
  let abwehrText;
  if (abwehr && abwehr.entdeckt && abwehr.abgeschossen > 0) {
    abwehrText = `Unsere Abwehr hat die Sonden entdeckt und ${abwehr.abgeschossen} davon abgeschossen. Die Trümmer treiben jetzt bei unserem Planeten.`;
  } else if (abwehr && abwehr.entdeckt) {
    abwehrText = 'Unsere Abwehr hat die Sonden entdeckt, konnte sie aber nicht abschießen.';
  } else {
    abwehrText = 'Unsere Abwehr hat die Sonden erst nach dem Abflug bemerkt.';
  }
  const text = `${spion} von ${spionOrt} hat uns auf ${zielOrt} ausspioniert. ${spionageGesehenText(sichtbar)}\n\n${abwehrText}`;
  mitSpieler(zielBesitzer, () => {
    _privatNachrichtAblegen({ id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), typ: 'privat', richtung: 'ein',
      zeit: Date.now(), gelesen: false, titel: '🔍 Wir wurden ausspioniert', vonName: 'Planetare Überwachung', text,
      spionVon: f.besitzer, kiSpionage: !istMenschBesitzer(f.besitzer) });
    log(`🔍 ${spion} hat deinen Planeten ${zielOrt} ausspioniert.`);
  });
}

/* Meldungen „Wir wurden ausspioniert“ von KIs werden nach 24 Stunden gelöscht.
   Ältere Meldungen ohne Kennzeichen erkennt man am Namen der KI am Textanfang. */
const KI_SPIONAGE_MELDUNG_MS = 24 * 3600 * 1000;
const KI_SPIONAGE_AUFRAEUMEN_ABSTAND_MS = 60 * 1000;
let _kiSpionageZuletztAufgeraeumt = 0;
function _istKiSpionageMeldung(n, kiNamen) {
  if (!n || n.titel !== '🔍 Wir wurden ausspioniert') return false;
  if (n.kiSpionage !== undefined) return n.kiSpionage;
  const t = String(n.text || '');
  return kiNamen.some(name => t.startsWith(name + ' von '));
}
function kiSpionageMeldungenAufraeumen(jetzt, erzwingen) {
  if (!erzwingen && jetzt - _kiSpionageZuletztAufgeraeumt < KI_SPIONAGE_AUFRAEUMEN_ABSTAND_MS) return 0;
  _kiSpionageZuletztAufgeraeumt = jetzt;
  let kiNamen = null, geloescht = 0;
  for (const id of alleSpielerIds()) {
    const d = spielerDaten(id);
    if (!d || !Array.isArray(d.nachrichten)) continue;
    const grenze = jetzt - KI_SPIONAGE_MELDUNG_MS;
    if (!d.nachrichten.some(n => n && n.titel === '🔍 Wir wurden ausspioniert' && n.zeit < grenze)) continue;
    if (!kiNamen) kiNamen = Object.keys(state.ki || {}).map(k => besitzerName(k)).filter(Boolean);
    const vorher = d.nachrichten.length;
    d.nachrichten = d.nachrichten.filter(n => !(n && n.zeit < grenze && _istKiSpionageMeldung(n, kiNamen)));
    geloescht += vorher - d.nachrichten.length;
  }
  return geloescht;
}

function erstelleSpionageBericht(zielBesitzer, zielSys, zielPos, sondenAnzahl, eigeneStufe, zielStufe) {
  const istNpc = zielBesitzer === 'npc';
  const sichtbar = spionageBereicheBerechnen(sondenAnzahl, eigeneStufe, zielStufe, istNpc);

  const bericht = { sichtbar, istNpc };

  if (istNpc) {
    const sys = state.universum.systeme[zielSys];
    const npc = sys && sys.planeten && sys.planeten[zielPos];
    bericht.ressourcen = npc && npc.ressourcen ? { ...npc.ressourcen } : { metall: 0, kristall: 0, tritium: 0 };
  } else if (zielBesitzer.startsWith('ki:')) {
    const ki = state.ki[zielBesitzer.substring(3)];
    const planetData = ki && ki.planeten && ki.planeten[planetenSchluessel(zielSys, zielPos)];
    bericht.ressourcen = planetData ? { ...planetData.ressourcen } : { metall: 0, kristall: 0, tritium: 0 };
  } else if (istMenschBesitzer(zielBesitzer)) {
    const planetData = spielerDaten(zielBesitzer).planeten[planetenSchluessel(zielSys, zielPos)];
    bericht.ressourcen = planetData ? { ...planetData.ressourcen } : { metall: 0, kristall: 0, tritium: 0 };
  }

  if (istNpc) return bericht;

  let planetData = null;
  if (zielBesitzer.startsWith('ki:')) {
    const ki = state.ki[zielBesitzer.substring(3)];
    planetData = ki && ki.planeten && ki.planeten[planetenSchluessel(zielSys, zielPos)];
  } else if (istMenschBesitzer(zielBesitzer)) {
    planetData = spielerDaten(zielBesitzer).planeten[planetenSchluessel(zielSys, zielPos)];
  }

  /* freie Energie des Planeten (Erzeugung − Verbrauch) für die Rohstoffzeile */
  if (planetData && planetData.gebaeude) {
    const e = energieRK(rechenKontextBesitzer(zielBesitzer, planetData));
    bericht.energie = Math.round((e.erzeugung || 0) - (e.verbrauch || 0));
  }
  if (sichtbar.gebaeude && planetData) bericht.gebaeude = { ...planetData.gebaeude };
  if (sichtbar.flotte && planetData) bericht.flotte = { ...planetData.schiffe };
  if (sichtbar.verteidigung && planetData) bericht.verteidigung = { ...planetData.verteidigung };
  if (sichtbar.forschung) {
    if (zielBesitzer.startsWith('ki:')) {
      const ki = state.ki[zielBesitzer.substring(3)];
      bericht.forschung = ki && ki.forschung ? { ...ki.forschung } : {};
    } else if (istMenschBesitzer(zielBesitzer)) {
      bericht.forschung = { ...spielerDaten(zielBesitzer).forschung };
    }
  }

  return bericht;
}