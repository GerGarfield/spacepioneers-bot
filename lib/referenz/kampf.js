/* =========================================================
   kampf.js — Rundbasiertes Kampfsystem (OGame-Stil)
   - 6 Runden, zufällige Ziele, volle Schildregen
   - Runden werden für den Kampfbericht mitgeschrieben (Schüsse, Schaden,
     Schild-Absorption, Abschüsse je Einheit); Rechnung unverändert
   ========================================================= */

const KAMPF_MAX_RUNDEN = 6;
const KAMPF_TRUEMMER_METALL = 0.5;
const KAMPF_TRUEMMER_KRISTALL = 0.5;
const KAMPF_VERTEIDIGUNG_WIEDERAUFBAU = 0.7;
const KAMPF_BEUTE_NORMAL = 0.5;
const KAMPF_BEUTE_KAPITULATION = 0.6;

function _kampfStruktur(def, forschung, klasse) {
  if (!def.struktur) return 0;
  let m = forschung.materialforschung || 0;
  if (klasse === 'krieger') m += 1;
  return Math.ceil(def.struktur * (1 + 0.10 * m));
}
function _kampfSchild(def, forschung, klasse) {
  if (!def.schild) return 0;
  let sch = forschung.schildsysteme || 0;
  if (klasse === 'krieger') sch += 1;
  return Math.ceil(def.schild * (1 + 0.10 * sch));
}
function _kampfAngriff(def, forschung, klasse) {
  if (!def.angriff) return 0;
  let w = forschung.waffensystem || 0;
  if (klasse === 'krieger') w += 1;
  const anz = def.anzahlWaffen || 1;
  return Math.ceil(def.angriff * anz * (1 + 0.10 * w));
}

function erstelleKampfEinheiten(counts, forschung, klasse, istVerteidigung) {
  const map = istVerteidigung ? VERTEIDIGUNG : SCHIFFE;
  const liste = [];
  for (const key in counts) {
    const count = counts[key] || 0;
    if (count <= 0) continue;
    const def = map[key];
    if (!def) continue;
    const maxStruktur = _kampfStruktur(def, forschung, klasse);
    const maxSchild = _kampfSchild(def, forschung, klasse);
    const angriff = _kampfAngriff(def, forschung, klasse);
    for (let i = 0; i < count; i++) {
      liste.push({ key, def, maxStruktur, maxSchild, angriff, struktur: maxStruktur, schild: maxSchild });
    }
  }
  return liste;
}

function berechneSchildgeneratorBonus(verteidigungCounts, forschung, klasse) {
  let bonus = 0;
  for (const key in verteidigungCounts) {
    const def = VERTEIDIGUNG[key];
    if (!def || !def.istSchildgenerator) continue;
    const anz = verteidigungCounts[key] || 0;
    if (anz <= 0) continue;
    bonus += _kampfSchild(def, forschung, klasse) * anz;
  }
  return bonus;
}

function wendeSchildgeneratorBonusAn(verteidigerListe, bonus) {
  if (bonus <= 0) return;
  for (const e of verteidigerListe) {
    e.maxSchild += bonus;
    e.schild = e.maxSchild;
  }
}

function _shuffeln(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

/* eine Salve: alle lebenden Schützen feuern je einmal auf zufällige lebende Ziele.
   feuer (optional) sammelt für den Kampfbericht je Einheitentyp: Schützen, Schüsse, Schaden,
   davon von Schilden absorbiert, Hüllenschaden, Abschüsse; ungenutzt = Schüsse ohne Ziel mehr.
   Das Mitschreiben verändert die Rechnung nicht (gleiche Zufallszahlen in gleicher Reihenfolge). */
function _kampfSalve(schuetzen, ziele, feuer) {
  const lebende = ziele.filter(e => e.struktur > 0);
  const schuesse = [];
  for (const e of schuetzen) {
    if (e.struktur <= 0 || e.angriff <= 0) continue;
    schuesse.push({ schaden: e.angriff, key: e.key });
    if (feuer) _kampfFeuerZeile(feuer, e.key).einheiten++;
  }
  _shuffeln(schuesse);
  let abgegeben = 0;
  for (const s of schuesse) {
    if (lebende.length === 0) break;
    abgegeben++;
    const idx = Math.floor(Math.random() * lebende.length);
    const ziel = lebende[idx];
    const absorbiert = Math.min(s.schaden, ziel.schild);
    const effektiv = Math.max(0, s.schaden - ziel.schild);
    const huelle = Math.min(effektiv, Math.max(0, ziel.struktur));
    ziel.schild = Math.max(0, ziel.schild - s.schaden);
    if (effektiv > 0) ziel.struktur -= effektiv;
    const zerstoert = ziel.struktur <= 0;
    if (zerstoert) {
      lebende[idx] = lebende[lebende.length - 1];
      lebende.pop();
    }
    if (feuer) {
      const z = _kampfFeuerZeile(feuer, s.key);
      z.schuesse++; z.schaden += s.schaden; z.absorbiert += absorbiert; z.huelle += huelle;
      if (zerstoert) z.abschuesse++;
    }
  }
  if (feuer) feuer.ungenutzt = schuesse.length - abgegeben;
}
function _kampfFeuerZeile(feuer, key) {
  if (!feuer.einheiten[key]) feuer.einheiten[key] = { einheiten: 0, schuesse: 0, schaden: 0, absorbiert: 0, huelle: 0, abschuesse: 0 };
  return feuer.einheiten[key];
}

/* protokoll (optional, 1.13): { angreifer: {einheiten, ungenutzt}, verteidiger: {…}, explodiert: { angreifer: {}, verteidiger: {} } } */
function simuliereKampfRunde(angreifer, verteidiger, rundenNr, protokoll) {
  // Angreifer feuert, danach feuern die noch lebenden Verteidiger zurück
  _kampfSalve(angreifer, verteidiger, protokoll ? protokoll.angreifer : null);
  _kampfSalve(verteidiger, angreifer, protokoll ? protokoll.verteidiger : null);

  // Terrordrohnen: alle Überlebenden explodieren nach Runde 1
  if (rundenNr === 1) {
    for (const [liste, seite] of [[angreifer, 'angreifer'], [verteidiger, 'verteidiger']]) {
      for (const e of liste) {
        if (e.struktur > 0 && e.key === 'terrordrohne') {
          e.struktur = 0;
          if (protokoll) protokoll.explodiert[seite].terrordrohne = (protokoll.explodiert[seite].terrordrohne || 0) + 1;
        }
      }
    }
  }

  // Schilde regenerieren voll
  for (const e of angreifer) if (e.struktur > 0) e.schild = e.maxSchild;
  for (const e of verteidiger) if (e.struktur > 0) e.schild = e.maxSchild;
}

/* Werte je Einheit (mit Forschung, Klasse, Schildgenerator) für den Kampfbericht */
function _kampfWerte(liste) {
  const w = {};
  for (const e of liste) if (!w[e.key]) w[e.key] = { angriff: e.angriff, schild: e.maxSchild, struktur: e.maxStruktur };
  return w;
}
/* Techstufen, wie sie im Kampf zählen (Krieger: +1 auf alle drei) */
function kampfTechStufen(forschung, klasse) {
  const f = forschung || {}, k = klasse === 'krieger' ? 1 : 0;
  return { waffen: (f.waffensystem || 0) + k, schild: (f.schildsysteme || 0) + k, panzerung: (f.materialforschung || 0) + k, krieger: !!k };
}

function _zaehleProTyp(liste) {
  const r = {};
  for (const e of liste) if (e.struktur > 0) r[e.key] = (r[e.key] || 0) + 1;
  return r;
}
function _summe(obj) { let s = 0; for (const k in obj) s += obj[k] || 0; return s; }
function _differenz(vorher, nachher) {
  const d = {};
  for (const k in vorher) {
    const diff = (vorher[k] || 0) - (nachher[k] || 0);
    if (diff > 0) d[k] = diff;
  }
  return d;
}

function berechneTruemmerfeldAusVerlusten(...verlustListen) {
  let metall = 0, kristall = 0;
  for (const v of verlustListen) {
    for (const k in v) {
      const def = SCHIFFE[k] || VERTEIDIGUNG[k];
      if (!def) continue;
      metall += def.kosten.metall * v[k] * KAMPF_TRUEMMER_METALL;
      kristall += def.kosten.kristall * v[k] * KAMPF_TRUEMMER_KRISTALL;
    }
  }
  return { metall: Math.floor(metall), kristall: Math.floor(kristall) };
}

function berechneVerteidigungWiederaufbau(verluste) {
  const r = {};
  for (const k in verluste) {
    const anz = Math.floor((verluste[k] || 0) * KAMPF_VERTEIDIGUNG_WIEDERAUFBAU);
    if (anz > 0) r[k] = anz;
  }
  return r;
}

/* Verteidigung: nur die endgültig zerstörten Anlagen (Verluste minus Wiederaufbau) gehen ins
   Trümmerfeld. weitere = Verlustlisten der Schiffe, die voll eingehen. */
function verteidigungNettoVerluste(verlusteVD) {
  const wieder = berechneVerteidigungWiederaufbau(verlusteVD), netto = {};
  for (const k in verlusteVD) { const n = (verlusteVD[k] || 0) - (wieder[k] || 0); if (n > 0) netto[k] = n; }
  return netto;
}
function verteidigungTruemmerfeld(verlusteVD, weitere) {
  return berechneTruemmerfeldAusVerlusten(...(weitere || []), verteidigungNettoVerluste(verlusteVD || {}));
}
/* Kapitulation nur auf Angebot des Angreifers (beim Start gewählt). annahme = Stand seines
   letzten Spionageberichts { schiffe, verteidigung } (beim Start in der Flotte gespeichert).
   Steht auf dem Planeten von irgendeiner Einheit mehr als angenommen, wird gekämpft. */
function kapitulationMehrAlsAngenommen(annahme, vSchiffe, vDef) {
  const a = annahme || {};
  const mehr = (ist, soll) => Object.keys(ist || {}).some(k => (ist[k] || 0) > ((soll && soll[k]) || 0));
  return mehr(vSchiffe, a.schiffe) || mehr(vDef, a.verteidigung);
}
/* Ergebnis: { kapitulation: bool, grund: 'nicht_angeboten'|'staerker'|'bedingung'|'ok' } */
function kapitulationEntscheiden(annahme, angreiferSchiffe, angreiferInfo, vSchiffe, vDef, verteidigerInfo) {
  if (!annahme) return { kapitulation: false, grund: 'nicht_angeboten' };
  if (kapitulationMehrAlsAngenommen(annahme, vSchiffe, vDef)) return { kapitulation: false, grund: 'staerker' };
  if (!pruefeKapitulation(angreiferSchiffe, angreiferInfo, vSchiffe, vDef, verteidigerInfo)) return { kapitulation: false, grund: 'bedingung' };
  return { kapitulation: true, grund: 'ok' };
}

function simuliereKampf(angreiferSchiffe, angreiferInfo, verteidigerSchiffe, verteidigerVerteidigung, verteidigerInfo, maxRunden) {
  maxRunden = maxRunden || KAMPF_MAX_RUNDEN;
  const angreifer = erstelleKampfEinheiten(angreiferSchiffe, angreiferInfo.forschung, angreiferInfo.klasse, false);
  const vSchiffe = erstelleKampfEinheiten(verteidigerSchiffe, verteidigerInfo.forschung, verteidigerInfo.klasse, false);
  const vDef = erstelleKampfEinheiten(verteidigerVerteidigung, verteidigerInfo.forschung, verteidigerInfo.klasse, true);
  const sgBonus = berechneSchildgeneratorBonus(verteidigerVerteidigung, verteidigerInfo.forschung, verteidigerInfo.klasse);
  wendeSchildgeneratorBonusAn(vDef, sgBonus);
  const alleV = [...vSchiffe, ...vDef];

  const aAnfang = _zaehleProTyp(angreifer);
  const vSAnfang = _zaehleProTyp(vSchiffe);
  const vDAnfang = _zaehleProTyp(vDef);

  const rundenLog = [];
  let rundenGefochten = 0;
  let letzterAStand = { ...aAnfang };
  let letzterVStand = { ...vSAnfang, ...vDAnfang };

  for (let runde = 1; runde <= maxRunden; runde++) {
    const aU = angreifer.filter(e => e.struktur > 0).length;
    const vU = alleV.filter(e => e.struktur > 0).length;
    if (aU === 0 || vU === 0) break;
    const protokoll = { angreifer: { einheiten: {}, ungenutzt: 0 }, verteidiger: { einheiten: {}, ungenutzt: 0 }, explodiert: { angreifer: {}, verteidiger: {} } };
    simuliereKampfRunde(angreifer, alleV, runde, protokoll);
    rundenGefochten = runde;

    const aJetzt = _zaehleProTyp(angreifer);
    const vSJetzt = _zaehleProTyp(vSchiffe);
    const vDJetzt = _zaehleProTyp(vDef);
    const vJetzt = { ...vSJetzt, ...vDJetzt };
    rundenLog.push({
      runde,
      angreiferVerluste: _differenz(letzterAStand, aJetzt),
      verteidigerVerluste: _differenz(letzterVStand, vJetzt),
      angreiferUeberlebt: Object.values(aJetzt).reduce((a, b) => a + b, 0),
      verteidigerUeberlebt: Object.values(vJetzt).reduce((a, b) => a + b, 0),
      /* für die aufklappbaren Runden im Kampfbericht */
      details: {
        angreiferVorher: { ...letzterAStand },
        verteidigerVorher: { ...letzterVStand },
        angreiferFeuer: protokoll.angreifer,
        verteidigerFeuer: protokoll.verteidiger,
        explodiert: protokoll.explodiert
      }
    });
    letzterAStand = aJetzt;
    letzterVStand = vJetzt;
  }

  const aEnd = _zaehleProTyp(angreifer);
  const vSEnd = _zaehleProTyp(vSchiffe);
  const vDEnd = _zaehleProTyp(vDef);

  const aTot = angreifer.every(e => e.struktur <= 0);
  const vTot = alleV.every(e => e.struktur <= 0);
  let sieger;
  if (aTot && vTot) sieger = 'unentschieden';
  else if (vTot) sieger = 'angreifer';
  else if (aTot) sieger = 'verteidiger';
  else sieger = 'unentschieden';

  const verlusteA = _differenz(aAnfang, aEnd);
  const verlusteVS = _differenz(vSAnfang, vSEnd);
  const verlusteVD = _differenz(vDAnfang, vDEnd);

  return {
    sieger, rundenGefochten, rundenLog,
    angreiferUeberlebt: aEnd,
    verteidigerSchiffeUeberlebt: vSEnd,
    verteidigerDefUeberlebt: vDEnd,
    verlusteAngreifer: verlusteA,
    verlusteVerteidigerSchiffe: verlusteVS,
    verlusteVerteidigerDef: verlusteVD,
    truemmerfeld: verteidigungTruemmerfeld(verlusteVD, [verlusteA, verlusteVS]),
    wiederaufgebaut: berechneVerteidigungWiederaufbau(verlusteVD),
    schildgeneratorBonus: sgBonus,
    werte: { angreifer: _kampfWerte(angreifer), verteidiger: _kampfWerte(alleV) }
  };
}

/* Kapitulation prüfen: würde Angreifer in 1 Runde siegen ohne eigene Verluste? */
function pruefeKapitulation(angreiferSchiffe, angreiferInfo, verteidigerSchiffe, verteidigerVerteidigung, verteidigerInfo) {
  const vAnz = _summe(verteidigerSchiffe) + _summe(verteidigerVerteidigung);
  if (vAnz === 0) return true;

  const aClone = erstelleKampfEinheiten(angreiferSchiffe, angreiferInfo.forschung, angreiferInfo.klasse, false);
  const vSClone = erstelleKampfEinheiten(verteidigerSchiffe, verteidigerInfo.forschung, verteidigerInfo.klasse, false);
  const vDClone = erstelleKampfEinheiten(verteidigerVerteidigung, verteidigerInfo.forschung, verteidigerInfo.klasse, true);
  const sg = berechneSchildgeneratorBonus(verteidigerVerteidigung, verteidigerInfo.forschung, verteidigerInfo.klasse);
  wendeSchildgeneratorBonusAn(vDClone, sg);
  const alleVClone = [...vSClone, ...vDClone];

  simuliereKampfRunde(aClone, alleVClone, 1);

  const aUeb = aClone.filter(e => e.struktur > 0).length;
  const vUeb = alleVClone.filter(e => e.struktur > 0).length;
  const aStart = _summe(angreiferSchiffe);
  return vUeb === 0 && aUeb === aStart;
}

/* Nur Recycler (ggf. + Mutterschiff) erlauben Recyclen */
function flottenKannRecyclen(schiffe) {
  let hatRecycler = false;
  for (const key in schiffe) {
    const anz = schiffe[key];
    if (!anz || anz <= 0) continue;
    if (key === 'recycler' || key === 'megarecycler') { hatRecycler = true; continue; }
    if (key === 'mutterschiff') continue;
    return false;
  }
  return hatRecycler;
}