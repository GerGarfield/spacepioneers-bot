/* =========================================================
   flotten/flotten-ankunft-kampf.js — Ankunft von Angriffen und Spionage
   - Angriffe/Spionage auf Spieler im Urlaub oder unter Noobschutz drehen um
   - Ankünfte im Kontext des Besitzers; Berichte für jeden menschlichen Spieler
   - PvP-Kämpfe von KIs an den globalen Chat melden

   Enthält:
   - verarbeiteAnkunftAngriff mit den Schritten _angriffAbgewiesen,
     _angriffVerteidiger, _angriffKampf, _angriffZielAktualisieren,
     _angriffBeute, _angriffBerichte (dazu _angriffZielPlanet)
   - _rueckflugAngriff, verarbeiteAnkunftAngriffRueckflug
   - verarbeiteAnkunftSpionage, verarbeiteAnkunftSpionageRueckflug

   Der Dispatcher verarbeiteAnkuenfte und die übrigen Ankünfte liegen in
   flotten-ankunft.js.
   ========================================================= */

/* =========================================================
   Angriffs-Ankunft (NPC und PvP, inkl. Wurmloch)
   Ablauf: abgewiesen? → Verteidiger lesen → Kampf → Ziel aktualisieren
   → Beute → Rückflug, Statistik, Chat → Berichte
   ========================================================= */

function verarbeiteAnkunftAngriff(f, jetzt, verbleibend, angekommen) {
  const istSpieler = istMenschBesitzer(f.besitzer);
  const sys = state.universum.systeme[f.zielSys];
  const zielPlanet = sys && sys.planeten && sys.planeten[f.zielPos];
  const startPlanet = planetVonBesitzer(f.besitzer, f.startPlanetKey);
  if (!startPlanet) {
    if (istSpieler) log(`⚠️ Angriffs-Heimatplanet verloren. Schiffe gehen verloren.`);
    return;
  }
  if (!zielPlanet || !zielPlanet.besitzer) {
    if (istSpieler) log(`⚠️ Angriffsziel verloren. Schiffe kehren leer zurück.`);
    _rueckflugAngriff(f, jetzt, verbleibend, { ...f.schiffe }, { metall: 0, kristall: 0, tritium: 0 }, null, istMenschBesitzer(f.besitzer) ? { leer: true } : null);
    return;
  }
  const zielBesitzer = zielPlanet.besitzer;
  if (_angriffAbgewiesen(f, jetzt, verbleibend, istSpieler, zielBesitzer)) return;

  const v = _angriffVerteidiger(f, zielPlanet, zielBesitzer);
  const aForschung = istMenschBesitzer(f.besitzer) ? spielerDaten(f.besitzer).forschung : (state.ki[f.besitzer.substring(3)].forschung || {});
  const aKlasse = besitzerKlasse(f.besitzer);
  const k = _angriffKampf(f, { forschung: aForschung, klasse: aKlasse }, v);

  _angriffZielAktualisieren(f, zielBesitzer, k);
  const beute = _angriffBeute(f, zielPlanet, zielBesitzer, k, v.ressourcen);

  /* Rohstoffprotokoll: Beute zwischen zwei Menschen (rohstofflog.js) */
  if (beute.metall + beute.kristall + beute.tritium > 0) {
    rohstoffLogEintrag('beute', zielBesitzer, f.besitzer, planetenSchluessel(f.zielSys, f.zielPos), f.startPlanetKey, beute);
  }

  let kriegerBonus = null;
  if (aKlasse === 'krieger' && (beute.metall + beute.kristall + beute.tritium) > 0) {
    kriegerBonus = {
      metall: Math.floor(beute.metall * 0.05),
      kristall: Math.floor(beute.kristall * 0.05),
      tritium: Math.floor(beute.tritium * 0.05)
    };
  }

  /* Krieg: +ALLIANZ_KRIEG_BONUS_PROZENT % der Beute für die Allianzkasse, ausgezahlt beim Rückflug */
  const kb = diploKriegsBonus(f.besitzer, zielBesitzer, beute);
  _rueckflugAngriff(f, jetzt, verbleibend, k.aUeberlebt, beute, kriegerBonus, kb ? { kriegsBonus: kb.bonus, kriegsAllianz: kb.allianz } : null);

  /* Raid-Statistik beider Seiten (nur Menschen) */
  const [rx, ry] = f.zielSys.replace('sys_', '').split('_');
  raidStatistikErfassen({
    angreifer: f.besitzer, verteidiger: zielBesitzer, sieger: k.sieger, beute, kriegerBonus,
    verlusteAngreifer: k.verlusteA, verlusteVerteidigerSchiffe: k.verlusteVS, verlusteVerteidigerDef: k.verlusteVD,
    wiederaufgebaut: k.wiederaufgebaut, zielName: `${besitzerName(zielBesitzer)} (${rx},${ry} · Pos ${f.zielPos})`, zeit: f.ankunft
  });

  /* KI kommentiert eigene PvP-Kämpfe ab und zu im globalen Chat */
  globalChatKampfEreignis(f.besitzer, zielBesitzer, k.sieger);

  /* beide Seiten bekommen dieselben (echten) Kampfdaten; rolle sagt, wer man selbst war */
  const berichtDaten = {
    berichtVersion: 2,
    zielSys: f.zielSys, zielPos: f.zielPos,
    angreiferBesitzer: f.besitzer, verteidigerBesitzer: zielBesitzer,
    angreiferName: besitzerName(f.besitzer), verteidigerName: besitzerName(zielBesitzer),
    angreiferTech: kampfTechStufen(aForschung, aKlasse),
    verteidigerTech: zielBesitzer === 'npc' ? null : kampfTechStufen(v.forschung, v.klasse),
    angreiferStart: k.startBestand.angreifer, verteidigerSchiffeStart: k.startBestand.vSchiffe, verteidigerDefStart: k.startBestand.vDef,
    werte: k.werte, mutterschiff: k.mutterschiffAnzahl,
    sieger: k.sieger, kapitulation: k.kapitulation, rundenGefochten: k.rundenGefochten, rundenLog: k.rundenLog,
    kapitulationGrund: k.kapitulationGrund, /* nicht_angeboten | staerker | bedingung | ok */
    angreiferUeberlebt: k.aUeberlebt,
    verteidigerSchiffeUeberlebt: k.vSUeberlebt,
    verteidigerDefUeberlebt: k.vDUeberlebt,
    verlusteAngreifer: k.verlusteA,
    verlusteVerteidigerSchiffe: k.verlusteVS,
    verlusteVerteidigerDef: k.verlusteVD,
    truemmerfeld: k.truemmerfeld, wiederaufgebaut: k.wiederaufgebaut, beute
  };

  /* Hall of Fame: größte Schlachten und Kapitulationen des Universums (halloffame.js) */
  hallOfFameErfassen(berichtDaten, f.ankunft);

  _angriffBerichte(f, berichtDaten, zielBesitzer, istSpieler, kriegerBonus);
}

/* Angriff ohne Kampf umdrehen (Urlaub, Noobschutz, für KIs gesperrt, Pakt/Bündnis).
   true = erledigt, der Rückflug ist schon eingetragen. */
function _angriffAbgewiesen(f, jetzt, verbleibend, istSpieler, zielBesitzer) {
  const leer = () => _rueckflugAngriff(f, jetzt, verbleibend, { ...f.schiffe }, { metall: 0, kristall: 0, tritium: 0 }, null, null);
  const [x, y] = f.zielSys.replace('sys_', '').split('_');
  /* Spieler im Urlaubsmodus */
  if (besitzerImUrlaub(zielBesitzer, f.ankunft)) {
    mitSpieler(zielBesitzer, () => log(`🏖️ Angriff von ${besitzerName(f.besitzer)} auf ${x},${y} · Pos ${f.zielPos} abgewiesen (Urlaubsmodus).`));
    leer();
    return true;
  }
  /* Spieler unter Noobschutz */
  if (besitzerImNoobschutz(zielBesitzer, f.ankunft)) {
    mitSpieler(zielBesitzer, () => log(`🔰 Angriff von ${besitzerName(f.besitzer)} auf ${x},${y} · Pos ${f.zielPos} abgewiesen (Noobschutz).`));
    if (istSpieler) log(`🔰 Angriff auf ${x},${y} · Pos ${f.zielPos} abgebrochen: Ziel steht unter Noobschutz. Schiffe kehren zurück.`);
    leer();
    return true;
  }
  /* für KIs gesperrtes Ziel (z. B. schon unterwegs beim Update) */
  if (kiAngriffGesperrt(f.besitzer, zielBesitzer)) {
    leer();
    return true;
  }
  /* Pakt/Bündnis während des Flugs geschlossen */
  const diploSperre = diploAngriffGesperrt(f.besitzer, zielBesitzer);
  if (diploSperre) {
    if (istSpieler) log(`🕊️ Angriff auf ${x},${y} · Pos ${f.zielPos} abgebrochen: ${diploSperre} Schiffe kehren zurück.`);
    if (istMenschBesitzer(zielBesitzer)) mitSpieler(zielBesitzer, () => log(`🕊️ Angriff von ${besitzerName(f.besitzer)} auf ${x},${y} · Pos ${f.zielPos} abgebrochen (Pakt/Bündnis).`));
    leer();
    return true;
  }
  return false;
}

/* Planetendaten des Ziels (NPC: der Planet selbst; KI/Mensch: deren Planeteneintrag) */
function _angriffZielPlanet(f, zielPlanet, zielBesitzer) {
  if (zielBesitzer === 'npc') return zielPlanet;
  if (zielBesitzer.startsWith('ki:')) {
    const ki = state.ki[zielBesitzer.substring(3)];
    return ki && ki.planeten && ki.planeten[planetenSchluessel(f.zielSys, f.zielPos)];
  }
  return planetVonBesitzer(zielBesitzer, planetenSchluessel(f.zielSys, f.zielPos));
}

/* Schiffe, Verteidigung, Rohstoffe, Forschung und Klasse des Verteidigers */
function _angriffVerteidiger(f, zielPlanet, zielBesitzer) {
  const v = { schiffe: {}, verteidigung: {}, ressourcen: { metall: 0, kristall: 0, tritium: 0 }, forschung: {}, klasse: null };
  if (zielBesitzer === 'npc') {
    v.ressourcen = zielPlanet.ressourcen || { metall: 0, kristall: 0, tritium: 0 };
  } else if (zielBesitzer.startsWith('ki:')) {
    const ki = state.ki[zielBesitzer.substring(3)];
    const pd = ki && ki.planeten && ki.planeten[planetenSchluessel(f.zielSys, f.zielPos)];
    if (pd) {
      v.schiffe = pd.schiffe || {};
      v.verteidigung = pd.verteidigung || {};
      v.ressourcen = pd.ressourcen || { metall: 0, kristall: 0, tritium: 0 };
      v.forschung = ki.forschung || {};
      v.klasse = ki.klasse;
    }
  } else if (istMenschBesitzer(zielBesitzer)) {
    const sd = spielerDaten(zielBesitzer);
    const pd = sd.planeten[planetenSchluessel(f.zielSys, f.zielPos)];
    if (pd) {
      v.schiffe = pd.schiffe || {};
      v.verteidigung = pd.verteidigung || {};
      v.ressourcen = pd.ressourcen || { metall: 0, kristall: 0, tritium: 0 };
      v.forschung = sd.forschung;
      v.klasse = sd.klasse;
    }
  }
  return v;
}

/* Kampf oder Kapitulation; liefert alle Ergebnisse für Ziel, Beute und Bericht */
function _angriffKampf(f, angreiferInfo, v) {
  const verteidigerInfo = { forschung: v.forschung, klasse: v.klasse };
  /* Wurmloch: Mutterschiff aus Kampf rausnehmen (unverwundbar, feuert nicht) */
  const kampfSchiffe = { ...f.schiffe };
  let mutterschiffAnzahl = 0;
  if (f.istWurmloch && kampfSchiffe.mutterschiff > 0) {
    mutterschiffAnzahl = kampfSchiffe.mutterschiff;
    delete kampfSchiffe.mutterschiff;
  }

  /* Bestand vor dem Kampf für den Bericht (pd.schiffe/pd.verteidigung werden danach überschrieben) */
  const startBestand = { angreifer: { ...f.schiffe }, vSchiffe: { ...v.schiffe }, vDef: { ...v.verteidigung } };
  /* Kapitulation nur, wenn der Angreifer sie beim Start angeboten hat (f.kapitulation = Annahme
     aus seinem Spionagebericht) und der Verteidiger nicht stärker ist als angenommen */
  const kapEntscheid = kapitulationEntscheiden(f.kapitulation || null, kampfSchiffe, angreiferInfo, v.schiffe, v.verteidigung, verteidigerInfo);

  const k = {
    kapitulation: kapEntscheid.kapitulation, kapitulationGrund: kapEntscheid.grund,
    startBestand, mutterschiffAnzahl,
    sieger: null, rundenGefochten: 0, rundenLog: [],
    aUeberlebt: null, vSUeberlebt: null, vDUeberlebt: null,
    verlusteA: {}, verlusteVS: {}, verlusteVD: {},
    truemmerfeld: { metall: 0, kristall: 0 }, wiederaufgebaut: {},
    werte: null /* Werte je Einheit für den Kampfbericht */
  };
  if (k.kapitulation) {
    k.sieger = 'angreifer';
    k.aUeberlebt = { ...kampfSchiffe };
    k.vSUeberlebt = { ...v.schiffe };
    k.vDUeberlebt = { ...v.verteidigung };
  } else {
    const r = simuliereKampf(kampfSchiffe, angreiferInfo, v.schiffe, v.verteidigung, verteidigerInfo);
    k.sieger = r.sieger;
    k.rundenGefochten = r.rundenGefochten;
    k.rundenLog = r.rundenLog;
    k.aUeberlebt = r.angreiferUeberlebt;
    k.vSUeberlebt = r.verteidigerSchiffeUeberlebt;
    k.vDUeberlebt = r.verteidigerDefUeberlebt;
    k.verlusteA = r.verlusteAngreifer;
    k.verlusteVS = r.verlusteVerteidigerSchiffe;
    k.verlusteVD = r.verlusteVerteidigerDef;
    k.truemmerfeld = r.truemmerfeld;
    k.wiederaufgebaut = r.wiederaufgebaut;
    k.werte = r.werte;
  }

  /* Mutterschiff wieder addieren (immer überlebt) */
  if (mutterschiffAnzahl > 0) {
    k.aUeberlebt.mutterschiff = (k.aUeberlebt.mutterschiff || 0) + mutterschiffAnzahl;
  }
  return k;
}

/* Überlebende Schiffe/Verteidigung beim Ziel eintragen, Trümmerfeld anlegen */
function _angriffZielAktualisieren(f, zielBesitzer, k) {
  if (zielBesitzer !== 'npc') {
    const pd = _angriffZielPlanet(f, null, zielBesitzer);
    if (pd) {
      if (!pd.schiffe) pd.schiffe = {};
      for (const s in SCHIFFE) pd.schiffe[s] = k.vSUeberlebt[s] || 0;
      if (!pd.verteidigung) pd.verteidigung = {};
      for (const d in VERTEIDIGUNG) pd.verteidigung[d] = (k.vDUeberlebt[d] || 0) + (k.wiederaufgebaut[d] || 0);
    }
  }

  if (k.truemmerfeld.metall > 0 || k.truemmerfeld.kristall > 0) {
    if (!state.universum.truemmerfelder) state.universum.truemmerfelder = {};
    const tfKey = planetenSchluessel(f.zielSys, f.zielPos);
    if (!state.universum.truemmerfelder[tfKey]) state.universum.truemmerfelder[tfKey] = { metall: 0, kristall: 0 };
    state.universum.truemmerfelder[tfKey].metall += k.truemmerfeld.metall;
    state.universum.truemmerfelder[tfKey].kristall += k.truemmerfeld.kristall;
  }
}

/* Beute (nur bei Sieg): Anteil der Rohstoffe, begrenzt durch den Laderaum; beim Ziel abziehen */
function _angriffBeute(f, zielPlanet, zielBesitzer, k, vRess) {
  let beute = { metall: 0, kristall: 0, tritium: 0 };
  if (k.sieger !== 'angreifer') return beute;
  const rate = k.kapitulation ? KAMPF_BEUTE_KAPITULATION : KAMPF_BEUTE_NORMAL;
  const maxBeute = {
    metall: Math.floor(vRess.metall * rate),
    kristall: Math.floor(vRess.kristall * rate),
    tritium: Math.floor(vRess.tritium * rate)
  };
  /* beim Wurmloch zählt der Laderaum des Mutterschiffs nicht für die Beute */
  const ladekap = flottenBeuteLaderaum(k.aUeberlebt, rechenKontextBesitzer(f.besitzer), f.istWurmloch);
  const gesamt = maxBeute.metall + maxBeute.kristall + maxBeute.tritium;
  if (gesamt <= ladekap) beute = maxBeute;
  else {
    const faktor = gesamt > 0 ? ladekap / gesamt : 0;
    beute = {
      metall: Math.floor(maxBeute.metall * faktor),
      kristall: Math.floor(maxBeute.kristall * faktor),
      tritium: Math.floor(maxBeute.tritium * faktor)
    };
  }
  const pd = _angriffZielPlanet(f, zielPlanet, zielBesitzer);
  if (pd && pd.ressourcen) {
    pd.ressourcen.metall -= beute.metall;
    pd.ressourcen.kristall -= beute.kristall;
    pd.ressourcen.tritium -= beute.tritium;
  }
  return beute;
}

/* Kampfberichte und Logzeilen: Verteidiger (Mensch) in seinem Kontext, Angreifer (Mensch) direkt */
function _angriffBerichte(f, berichtDaten, zielBesitzer, istSpieler, kriegerBonus) {
  const { sieger, kapitulation, rundenGefochten, beute } = berichtDaten;
  const [x, y] = f.zielSys.replace('sys_', '').split('_');
  if (istMenschBesitzer(zielBesitzer)) mitSpieler(zielBesitzer, () => {
    erstelleKampfNachricht({ ...berichtDaten, zielBesitzer: f.besitzer, rolle: 'verteidiger', kriegerBonus: null, eigenerAngriff: false });
    log(`⚔️ ${besitzerName(f.besitzer)} hat dich auf ${x},${y} · Pos ${f.zielPos} angegriffen (${sieger === 'angreifer' ? 'Angreifer siegt' : sieger === 'verteidiger' ? 'Verteidigung hält' : 'Unentschieden'}).`);
  });
  if (istSpieler) {
    erstelleKampfNachricht({ ...berichtDaten, zielBesitzer, rolle: 'angreifer', kriegerBonus, eigenerAngriff: true });
    if (sieger === 'angreifer') {
      const txt = kapitulation ? '(Kapitulation)' : `nach ${rundenGefochten} Runde${rundenGefochten !== 1 ? 'n' : ''}`;
      log(`⚔️ Angriff auf ${x},${y} · Pos ${f.zielPos} gewonnen ${txt}. Beute: ⛏️ ${fmt(beute.metall)} · 💎 ${fmt(beute.kristall)} · ☢️ ${fmt(beute.tritium)}.`);
    } else if (sieger === 'verteidiger') {
      log(`⚔️ Angriff auf ${x},${y} · Pos ${f.zielPos} verloren. Überlebende Schiffe kehren zurück.`);
    } else {
      log(`⚔️ Angriff auf ${x},${y} · Pos ${f.zielPos} unentschieden. Keine Beute.`);
    }
  }
}

function _rueckflugAngriff(f, jetzt, verbleibend, ueberlebt, beute, kriegerBonus, extra) {
  const gesamt = Object.values(ueberlebt || {}).reduce((a, b) => a + (b || 0), 0);
  if (gesamt <= 0) return;
  const dauer = _rueckflugDauerMs(f);
  verbleibend.push({
    id: neueFlottenId(jetzt),
    besitzer: f.besitzer,
    schiffe: { ...ueberlebt },
    startPlanetKey: f.zielPlanetKey, startSys: f.zielSys, startPos: f.zielPos,
    zielPlanetKey: f.startPlanetKey, zielSys: f.startSys, zielPos: f.startPos,
    abflug: f.ankunft,
    ankunft: f.ankunft + dauer,
    zweck: 'angriff-rueckflug',
    fracht: beute || { metall: 0, kristall: 0, tritium: 0 },
    kriegerBonus: kriegerBonus || null,
    istWurmloch: !!f.istWurmloch,
    ...(extra || {})
  });
}

function verarbeiteAnkunftAngriffRueckflug(f, jetzt, verbleibend, angekommen) {
  const istSpieler = istMenschBesitzer(f.besitzer);
  const zielPlanet = planetVonBesitzer(f.besitzer, f.zielPlanetKey);
  if (!zielPlanet) { if (istSpieler) log(`⚠️ Angriffs-Rückflugziel verloren. Schiffe gehen verloren.`); return; }
  const fracht = f.fracht || { metall: 0, kristall: 0, tritium: 0 };
  /* Allianzsteuer auf Beute und Krieger-Bonus (allianzsteuer.js); Fracht/Bonus werden dabei verringert */
  const steuerBeute = allianzSteuerAbziehen(f.besitzer, fracht);
  const steuerBonus = f.kriegerBonus ? allianzSteuerAbziehen(f.besitzer, f.kriegerBonus) : null;
  const kriegsBonus = diploKriegsBonusAuszahlen(f); /* Krieg */
  zielPlanet.ressourcen.metall += fracht.metall;
  zielPlanet.ressourcen.kristall += fracht.kristall;
  zielPlanet.ressourcen.tritium += fracht.tritium;
  if (f.kriegerBonus) {
    zielPlanet.ressourcen.metall += f.kriegerBonus.metall;
    zielPlanet.ressourcen.kristall += f.kriegerBonus.kristall;
    zielPlanet.ressourcen.tritium += f.kriegerBonus.tritium;
  }
  for (const k in f.schiffe) {
    const anz = f.schiffe[k];
    if (!anz || anz <= 0) continue;
    zielPlanet.schiffe[k] = (zielPlanet.schiffe[k] || 0) + anz;
  }
  if (istSpieler) {
    if (f.leer) {
      log(`⚔️ Angriff beendet (Ziel verloren). Schiffe kehren leer zurück.`);
    } else {
      const frachtSum = fracht.metall + fracht.kristall + fracht.tritium;
      const bonusSum = f.kriegerBonus ? (f.kriegerBonus.metall + f.kriegerBonus.kristall + f.kriegerBonus.tritium) : 0;
      if (bonusSum > 0) {
        log(`⚔️ Angriff beendet: Beute ⛏️ ${fmt(fracht.metall)} · 💎 ${fmt(fracht.kristall)} · ☢️ ${fmt(fracht.tritium)} gutgeschrieben. Krieger-Bonus +5 %: +${fmt(bonusSum)} gesamt.`);
      } else if (frachtSum > 0) {
        log(`⚔️ Angriff beendet: Beute ⛏️ ${fmt(fracht.metall)} · 💎 ${fmt(fracht.kristall)} · ☢️ ${fmt(fracht.tritium)} gutgeschrieben.`);
      } else {
        log(`⚔️ Angriff beendet (keine Beute).`);
      }
      _allianzSteuerLog(steuerBeute, steuerBonus);
      _kriegsBonusLog(kriegsBonus);
    }
  }
}

function verarbeiteAnkunftSpionage(f, jetzt, verbleibend, angekommen) {
  const istSpieler = istMenschBesitzer(f.besitzer);
  const sys = state.universum.systeme[f.zielSys];
  const zielPlanet = sys && sys.planeten && sys.planeten[f.zielPos];
  if (!zielPlanet || !zielPlanet.besitzer) {
    if (istSpieler) log(`⚠️ Spionageziel verloren. Sonde verglüht.`);
    return;
  }
  const zielBesitzer = zielPlanet.besitzer;
  const info = f.spionageInfo || {};
  const eigeneStufe = info.eigeneStufe || 0;
  const zielStufe = info.zielStufe || 0;
  const sondenAnzahl = (f.schiffe && f.schiffe.spionagesonde) || 0;

  /* Spieler im Urlaubsmodus: Sonden kehren ohne Bericht um */
  const imUrlaub = besitzerImUrlaub(zielBesitzer, f.ankunft);
  /* Spionageabwehr: der Bericht geht noch raus, danach werden entdeckte Sonden bekämpft */
  const abwehr = imUrlaub ? null : spionageAbwehrPruefen(f, zielBesitzer, sondenAnzahl);
  if (!imUrlaub && zielBesitzer !== 'npc') {
    spionageOpferBenachrichtigen(f, zielBesitzer, spionageBereicheBerechnen(sondenAnzahl, eigeneStufe, zielStufe, false), abwehr);
  }
  if (imUrlaub) {
    /* kein Bericht, nur Rückflug */
  }
  else if (!istSpieler) {
    /* KI-Entscheidungen (Aufklärung, PvP, NPC-Angriff) liegen in ki/ki-spionage-auswertung.js */
    kiNachSpionage(f, zielPlanet, zielBesitzer, sondenAnzahl, eigeneStufe, zielStufe);
  }
  else {
    const bericht = erstelleSpionageBericht(zielBesitzer, f.zielSys, f.zielPos, sondenAnzahl, eigeneStufe, zielStufe);
    state.nachrichten.unshift({
      id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      typ: 'spionage', zeit: Date.now(), gelesen: false, titel: 'Spionagebericht',
      zielBesitzer, zielSys: f.zielSys, zielPos: f.zielPos,
      flugId: f.id, /* Spionagefenster findet den Bericht zur Mission */
      sondenAnzahl, eigeneStufe, zielStufe,
      benoetigt: bericht.sichtbar.benoetigt, bericht,
      abwehr, /* Spionageabwehr: { chance, entdeckt, abgeschossen } */
      /* Kopfzeile Flottenstart/-ankunft im Bericht */
      abflug: f.abflug, ankunft: f.ankunft, startSys: f.startSys, startPos: f.startPos,
      startName: f.startPlanetKey && state.planeten[f.startPlanetKey] ? planetAnzeigeName(f.startPlanetKey) : '',
      zielName: planetNameImSystem(zielBesitzer, f.zielSys, f.zielPos)
    });
    if (state.nachrichten.length > 200) state.nachrichten.length = 200;
    const [x, y] = f.zielSys.replace('sys_', '').split('_');
    log(`📬 Spionagebericht empfangen (${x},${y} · Pos ${f.zielPos}).`);
    if (abwehr && abwehr.abgeschossen > 0) log(`💥 Deine Sonden wurden entdeckt: ${abwehr.abgeschossen} von ${sondenAnzahl} abgeschossen.`);
    else if (abwehr && abwehr.entdeckt) log(`👁️ Deine Sonden wurden entdeckt, aber nicht abgeschossen.`);
  }

  const zurueck = sondenAnzahl - ((abwehr && abwehr.abgeschossen) || 0);
  if (zurueck <= 0) return; /* alle Sonden abgeschossen */
  const dauer = f.ankunft - f.abflug;
  verbleibend.push({
    id: neueFlottenId(jetzt),
    besitzer: f.besitzer,
    schiffe: { spionagesonde: zurueck },
    startPlanetKey: planetenSchluessel(f.zielSys, f.zielPos),
    startSys: f.zielSys, startPos: f.zielPos,
    zielPlanetKey: f.startPlanetKey, zielSys: f.startSys, zielPos: f.startPos,
    abflug: f.ankunft, ankunft: f.ankunft + dauer,
    zweck: 'spionage-rueckflug'
  });
  if (istSpieler) log(`🔍 ${zurueck}× Spionagesonde${zurueck !== 1 ? 'n' : ''} kehrt zurück (Ankunft in ${formatZeit(dauer / 1000)}).`);
}

function verarbeiteAnkunftSpionageRueckflug(f, jetzt, verbleibend, angekommen) {
  const istSpieler = istMenschBesitzer(f.besitzer);
  const zielPlanet = planetVonBesitzer(f.besitzer, f.zielPlanetKey);
  if (!zielPlanet) { if (istSpieler) log(`⚠️ Spionage-Rückflugziel verloren. Sonde geht verloren.`); return; }
  const anz = (f.schiffe && f.schiffe.spionagesonde) || 0;
  zielPlanet.schiffe.spionagesonde = (zielPlanet.schiffe.spionagesonde || 0) + anz;
  if (istSpieler) log(`🔍 ${anz}× Spionagesonde${anz !== 1 ? 'n' : ''} zurück im Hangar.`);
}
