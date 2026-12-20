/* =========================================================
   kampfsimulator.js — Kampfsimulator
   Rechnet frei eingegebene Flotten gegeneinander, genau wie ein echter Angriff
   (pruefeKapitulation → simuliereKampf aus kampf.js, Beute wie flotten-ankunft-kampf.js).
   Ändert nichts am Spielstand. Weil der Kampf Zufall enthält (Zielwahl), wird er
   mehrfach gerechnet und gemittelt.
   ========================================================= */

const KAMPFSIM_MAX_DURCHLAEUFE = 100;
const KAMPFSIM_MAX_EINHEITEN_X_LAEUFE = 3000000; /* Schutz gegen sehr lange Rechenzeit im Browser */

/* Eingabe säubern: nur bekannte Einheiten, ganze Zahlen ≥ 0 */
function _ksZahlen(obj, map) {
  const r = {};
  for (const k in (obj || {})) {
    if (!map[k]) continue;
    const n = Math.floor(Number(obj[k]) || 0);
    if (n > 0) r[k] = n;
  }
  return r;
}
function _ksTech(t) {
  const z = v => Math.max(0, Math.min(99, Math.floor(Number(v) || 0)));
  t = t || {};
  return { waffensystem: z(t.waffen), schildsysteme: z(t.schild), materialforschung: z(t.panzerung) };
}
function _ksWert(einheiten) {
  const w = { metall: 0, kristall: 0, tritium: 0 };
  for (const k in einheiten) {
    const def = SCHIFFE[k] || VERTEIDIGUNG[k];
    if (!def || !def.kosten) continue;
    for (const r in w) w[r] += (def.kosten[r] || 0) * einheiten[k];
  }
  return w;
}
function _ksAddiere(ziel, quelle) { for (const k in quelle) ziel[k] = (ziel[k] || 0) + (quelle[k] || 0); }
function _ksMittel(summe, n) { const r = {}; for (const k in summe) { const v = summe[k] / n; if (v > 0) r[k] = Math.round(v * 10) / 10; } return r; }

/* Angreiferschiffe: wie in der Flottenzentrale bei Angriffen — flugfähig, ohne Sonden, Kolonieschiffe und Terraformer */
function kampfsimAngreiferSchiffe() {
  return Object.keys(SCHIFFE).filter(k => SCHIFFE[k].geschwindigkeit && k !== 'spionagesonde' && k !== 'kolonieschiff' && !SCHIFFE[k].istTerraformer);
}

/* Simulierte Angreiferflotte für den Flottenbefehl: je Schiffstyp die simulierte Anzahl,
   höchstens der Bestand des Planeten. gekuerzt nennt die Typen, von denen zu wenig da ist. */
function kampfsimFlottenauswahl(gewuenscht, bestand) {
  const erlaubt = kampfsimAngreiferSchiffe();
  const auswahl = {}, gekuerzt = [];
  for (const k in (gewuenscht || {})) {
    const will = Math.max(0, Math.floor(Number(gewuenscht[k]) || 0));
    if (!will || !erlaubt.includes(k)) continue;
    const hat = Math.max(0, Math.floor(Number((bestand || {})[k]) || 0));
    const n = Math.min(will, hat);
    if (n > 0) auswahl[k] = n;
    if (n < will) gekuerzt.push({ key: k, gewollt: will, hat });
  }
  return { auswahl, gekuerzt };
}

/* eingabe = {
     angreifer:   { schiffe: {key: n}, tech: { waffen, schild, panzerung }, krieger: bool },
     verteidiger: { schiffe: {...}, verteidigung: {...}, tech: {...}, krieger: bool, ressourcen: { metall, kristall, tritium } }
   }
   durchlaeufe: 1 … KAMPFSIM_MAX_DURCHLAEUFE (wird bei sehr großen Flotten verringert) */
function kampfSimulieren(eingabe, durchlaeufe) {
  eingabe = eingabe || {};
  const ea = eingabe.angreifer || {}, ev = eingabe.verteidiger || {};
  const flieger = {};
  for (const k of kampfsimAngreiferSchiffe()) flieger[k] = SCHIFFE[k];
  const aSchiffe = _ksZahlen(ea.schiffe, flieger);
  const vSchiffe = _ksZahlen(ev.schiffe, SCHIFFE);
  const vDef = _ksZahlen(ev.verteidigung, VERTEIDIGUNG);
  if (_summe(aSchiffe) <= 0) return { ok: false, grund: 'Bitte mindestens ein Schiff für den Angreifer eingeben.' };

  const aInfo = { forschung: _ksTech(ea.tech), klasse: ea.krieger ? 'krieger' : null };
  const vInfo = { forschung: _ksTech(ev.tech), klasse: ev.krieger ? 'krieger' : null };
  const vr = ev.ressourcen || {};
  const vRess = { metall: Math.max(0, Math.floor(Number(vr.metall) || 0)), kristall: Math.max(0, Math.floor(Number(vr.kristall) || 0)), tritium: Math.max(0, Math.floor(Number(vr.tritium) || 0)) };

  const einheiten = _summe(aSchiffe) + _summe(vSchiffe) + _summe(vDef);
  let n = Math.max(1, Math.min(KAMPFSIM_MAX_DURCHLAEUFE, Math.floor(Number(durchlaeufe) || 20)));
  const gewuenscht = n;
  n = Math.max(1, Math.min(n, Math.floor(KAMPFSIM_MAX_EINHEITEN_X_LAEUFE / Math.max(1, einheiten))));

  /* Ladekapazität des Angreifers: mit den Forschungen/Klasse des eigenen Spielers (wie beim echten Angriff) */
  const rk = (state && state.aktuellerSpieler) ? rechenKontextBesitzer(state.aktuellerSpieler) : undefined;

  const siege = { angreifer: 0, verteidiger: 0, unentschieden: 0 };
  let kapitulationen = 0, runden = 0;
  const sVA = {}, sVVS = {}, sVVD = {}, sAUeb = {}, sVSUeb = {}, sVDUeb = {}, sWieder = {};
  const sTf = { metall: 0, kristall: 0 }, sBeute = { metall: 0, kristall: 0, tritium: 0 }, sBonus = { metall: 0, kristall: 0, tritium: 0 };
  let beispiel = null;

  for (let i = 0; i < n; i++) {
    /* Kapitulation nur, wenn angeboten (Annahme = die eingegebene Verteidigung) */
    const kap = !!eingabe.kapitulation && pruefeKapitulation(aSchiffe, aInfo, vSchiffe, vDef, vInfo);
    let sieger, aUeb, vSUeb, vDUeb, vlA = {}, vlVS = {}, vlVD = {}, tf = { metall: 0, kristall: 0 }, wieder = {};
    if (kap) {
      kapitulationen++;
      sieger = 'angreifer'; aUeb = { ...aSchiffe }; vSUeb = { ...vSchiffe }; vDUeb = { ...vDef };
    } else {
      const r = simuliereKampf(aSchiffe, aInfo, vSchiffe, vDef, vInfo);
      if (!beispiel) beispiel = r;
      sieger = r.sieger; aUeb = r.angreiferUeberlebt; vSUeb = r.verteidigerSchiffeUeberlebt; vDUeb = r.verteidigerDefUeberlebt;
      vlA = r.verlusteAngreifer; vlVS = r.verlusteVerteidigerSchiffe; vlVD = r.verlusteVerteidigerDef;
      tf = r.truemmerfeld; wieder = r.wiederaufgebaut; runden += r.rundenGefochten;
    }
    siege[sieger]++;
    _ksAddiere(sVA, vlA); _ksAddiere(sVVS, vlVS); _ksAddiere(sVVD, vlVD);
    _ksAddiere(sAUeb, aUeb); _ksAddiere(sVSUeb, vSUeb); _ksAddiere(sVDUeb, vDUeb); _ksAddiere(sWieder, wieder);
    sTf.metall += tf.metall; sTf.kristall += tf.kristall;

    if (sieger === 'angreifer') {
      const rate = kap ? KAMPF_BEUTE_KAPITULATION : KAMPF_BEUTE_NORMAL;
      const maxB = { metall: Math.floor(vRess.metall * rate), kristall: Math.floor(vRess.kristall * rate), tritium: Math.floor(vRess.tritium * rate) };
      const ladekap = flottenLadekapazitaet(aUeb, rk);
      const ges = maxB.metall + maxB.kristall + maxB.tritium;
      let b = maxB;
      if (ges > ladekap) { const f = ges > 0 ? ladekap / ges : 0; b = { metall: Math.floor(maxB.metall * f), kristall: Math.floor(maxB.kristall * f), tritium: Math.floor(maxB.tritium * f) }; }
      _ksAddiere(sBeute, b);
      if (ea.krieger) _ksAddiere(sBonus, { metall: Math.floor(b.metall * 0.05), kristall: Math.floor(b.kristall * 0.05), tritium: Math.floor(b.tritium * 0.05) });
    }
  }

  const rund = o => { const r = {}; for (const k in o) r[k] = Math.round(o[k] / n); return r; };
  const verlusteAngreifer = _ksMittel(sVA, n);
  const verlusteVerteidigerSchiffe = _ksMittel(sVVS, n);
  const verlusteVerteidigerDef = _ksMittel(sVVD, n);
  const beute = rund(sBeute), kriegerBonus = rund(sBonus), truemmerfeld = rund(sTf);
  const wertVerlustAngreifer = _ksWert(verlusteAngreifer);
  const wertVerlustVerteidiger = _ksWert({ ...verlusteVerteidigerSchiffe });
  _ksAddiere(wertVerlustVerteidiger, _ksWert(_ksMittel(_ksDiff(sVVD, sWieder), n)));
  for (const r in wertVerlustAngreifer) wertVerlustAngreifer[r] = Math.round(wertVerlustAngreifer[r]);
  for (const r in wertVerlustVerteidiger) wertVerlustVerteidiger[r] = Math.round(wertVerlustVerteidiger[r]);

  /* Bilanz des Angreifers: Beute (+ Krieger-Bonus) minus eigene Verluste; das Trümmerfeld getrennt (muss erst recycelt werden) */
  const summe = o => (o.metall || 0) + (o.kristall || 0) + (o.tritium || 0);
  const bilanz = summe(beute) + summe(kriegerBonus) - summe(wertVerlustAngreifer);

  return {
    ok: true, durchlaeufe: n, gewuenscht, gekuerzt: n < gewuenscht,
    siege, quoten: { angreifer: siege.angreifer / n, verteidiger: siege.verteidiger / n, unentschieden: siege.unentschieden / n },
    kapitulation: kapitulationen / n,
    rundenSchnitt: (n - kapitulationen) > 0 ? Math.round(runden / (n - kapitulationen) * 10) / 10 : 0,
    start: { angreifer: aSchiffe, verteidigerSchiffe: vSchiffe, verteidigerDef: vDef },
    verlusteAngreifer, verlusteVerteidigerSchiffe, verlusteVerteidigerDef,
    angreiferUeberlebt: _ksMittel(sAUeb, n), verteidigerSchiffeUeberlebt: _ksMittel(sVSUeb, n), verteidigerDefUeberlebt: _ksMittel(sVDUeb, n),
    wiederaufgebaut: _ksMittel(sWieder, n),
    truemmerfeld, beute, kriegerBonus,
    wertVerlustAngreifer, wertVerlustVerteidiger,
    bilanz, bilanzMitTruemmern: bilanz + summe(truemmerfeld),
    techStufen: { angreifer: kampfTechStufen(aInfo.forschung, aInfo.klasse), verteidiger: kampfTechStufen(vInfo.forschung, vInfo.klasse) },
    werte: beispiel ? beispiel.werte : null
  };
}
function _ksDiff(a, b) { const r = {}; for (const k in a) { const d = (a[k] || 0) - (b[k] || 0); if (d > 0) r[k] = d; } return r; }

/* Eingabe aus einem Spionagebericht (nur was der Bericht zeigt) */
function kampfsimAusSpionage(msg) {
  const b = (msg && msg.bericht) || {};
  const f = b.forschung || null;
  return {
    schiffe: b.flotte ? { ...b.flotte } : {},
    verteidigung: b.verteidigung ? { ...b.verteidigung } : {},
    tech: f ? { waffen: f.waffensystem || 0, schild: f.schildsysteme || 0, panzerung: f.materialforschung || 0 } : null,
    krieger: (msg && msg.zielBesitzer && msg.zielBesitzer !== 'npc') ? besitzerKlasse(msg.zielBesitzer) === 'krieger' : false,
    ressourcen: b.ressourcen ? { ...b.ressourcen } : { metall: 0, kristall: 0, tritium: 0 },
    fehlt: { flotte: !b.flotte && !b.istNpc, verteidigung: !b.verteidigung && !b.istNpc, forschung: !f && !b.istNpc }
  };
}
