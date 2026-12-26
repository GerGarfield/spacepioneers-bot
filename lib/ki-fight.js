'use strict';

const plan = require('./angriffsplan');
const raid = require('./raid');
const empfehlung = require('./flotten-empfehlung');
const spielerziele = require('./spielerziele');

function zeitlimit(bot) {
  const z = bot._ztpStatus();
  if (z.aktiv && !z.angriff) return 0;
  const rest = z.aktiv && z.minBisEnde != null ? z.minBisEnde * 30 - new Date().getSeconds() / 2 - bot.config.kiPuffer : Infinity;
  return Math.min(9000, bot.config.maxFlugzeitSekunden, rest);
}

function belegt(bot) {
  const ziele = new Set(bot._eigeneFlotten()
    .filter(f => ['angriff', 'spionage'].includes(f.zweck))
    .map(f => f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`));
  for (const r of raid.lade()) {
    if (r.konto === bot.kontoId && r.status === 'aktiv') ziele.add(`${r.zielSys}:${r.zielPos}`);
  }
  return ziele;
}

function vollstaendig(b, g) {
  if (!b || b.istNpc) return false;
  for (const k of ['flotte', 'verteidigung', 'forschung', 'ressourcen']) {
    if (b.sichtbar?.[k] === false || !b[k] || typeof b[k] !== 'object' || Array.isArray(b[k])) return false;
    if (Object.values(b[k]).some(n => !Number.isFinite(n) || n < 0)) return false;
  }
  return [[b.flotte, g.schiffDaten()], [b.verteidigung, g.verteidigungDaten()]].every(([bestand, daten]) =>
    Object.entries(bestand).every(([k, n]) => Number.isSafeInteger(n) && (!n || Object.hasOwn(daten, k))));
}

// Pro Konto höchstens eine offene Mission. Ein Bericht gehört genau zu einem Sondenflug.
module.exports = async function kiFight(bot, melde, planetenKeyAusName) {
  const { state, client, api: g, config } = bot;
  const modus = bot._kampfModus();
  const spieler = modus === 'spieler';
  const art = spieler ? 'Spieler' : 'KI';
  const auswahl = new Map(config.spielerZiele.map(z => [z.key, z.besitzer]));
  const zielErlaubt = (key, besitzer) => spieler
    ? auswahl.get(key) === besitzer && spielerziele.erlaubt(client, key, besitzer)
    : modus === 'ki' && typeof besitzer === 'string' && /^ki:.+/.test(besitzer);
  const frischMs = config.kiBerichtMin * 60000;
  const bestand = p => Object.fromEntries(g.angriffsTypen().map(k =>
    [k, Math.min(p?.schiffe?.[k] || 0, config.kiLimits[k] ?? Infinity, config.kiAnzahl ?? Infinity)]));
  const frei = sp => {
    if (bot._freieFlottenplaetze(sp) <= config.flotteReserve) return false;
    if (config.kiParallel == null) return true;
    const angriffe = bot._eigeneFlotten().filter(f => f.zweck === 'angriff' &&
      systeme()[f.zielSys]?.planeten?.[f.zielPos]?.besitzer !== 'npc');
    return angriffe.length < config.kiParallel;
  };
  const jetzt = () => client.jetzt();
  const systeme = () => client.zustand?.universum?.systeme;
  const spielerId = client.ich?.spielerId;
  const aktiv = () => !bot.gestoppt && !bot.pausiert && client.verbunden && bot.config === config &&
    bot._kampfModus() === modus && config.angreifen && spielerId && client.ich?.spielerId === spielerId &&
    bot._spieler() && systeme() && zeitlimit(bot) > 0;
  if (!aktiv()) return;
  const speichern = () => bot.store.saveBotState(state);
  const quellen = () => {
    const alle = plan.liste(bot.kontoId);
    if (alle.length) return plan.reifeEintraege(bot.kontoId);
    const planetKey = planetenKeyAusName(config.angriffsPlanet, bot._spieler());
    if (jetzt() - (state.kiStart?.[planetKey] || 0) < config.kiPause * 60000) return [];
    return [{ planetKey, umkreis: config.kiRadius }];
  };
  const passt = m => aktiv() && m.spielerId === spielerId && zielErlaubt(m.key, m.besitzer) &&
    systeme()[m.zielSys]?.planeten?.[m.zielPos]?.besitzer === m.besitzer &&
    quellen().some(e => e.id === m.planId && e.planetKey === m.start && e.umkreis >= m.dist) &&
    !belegt(bot).has(m.key);
  const bereit = (m, schiffe, flug) => {
    if (!passt(m)) return false;
    const sp = bot._spieler(), p = sp.planeten[m.start];
    return p && sp.aktiverPlanet === m.start && frei(sp) &&
      flug?.flugzeit > 0 && flug.flugzeit <= zeitlimit(bot) && flug.tritium + config.kiReserve <= p.ressourcen.tritium &&
      Object.entries(schiffe).every(([k, n]) => n > 0 && n <= p.schiffe[k]);
  };
  const m = state.kiMission;
  if (m) {
    const fertig = grund => {
      delete state.kiMission;
      speichern();
      if (grund) melde(`${art} ${m.key}: ${grund} – kein Angriff.`);
    };
    if (!zielErlaubt(m.key, m.besitzer)) return fertig('Ziel nicht freigegeben');
    if (jetzt() > m.ankunft + frischMs + 2000) return fertig('Kein aktueller Bericht');
    const bericht = () => bot.berichte.hole('spionage', 200).find(b => b.flugId === m.flugId);
    const b = bericht();
    if (!b) return;
    const frisch = () => b.zeit >= m.startzeit && b.zeit <= jetzt() + 2000 && jetzt() - b.zeit <= frischMs;
    if (!frisch() || b.zielBesitzer !== m.besitzer || b.zielSys !== m.zielSys || b.zielPos !== m.zielPos ||
        !vollstaendig(b.bericht, g)) return fertig('Bericht unvollständig oder unpassend');
    if (!passt(m)) return fertig('Ziel oder Freigabe geändert');
    const sp = bot._spieler(), f = sp.forschung || {};
    if (!frei(sp)) return;
    const verteidiger = g.ausSpionage(b);
    // Bei unbekannter Klasse den stärkeren Gegner annehmen.
    const gegner = spieler ? client.zustand.spieler[m.besitzer] : client.zustand.ki?.[m.besitzer.slice(3)];
    if (!gegner?.klasse) verteidiger.krieger = true;
    const p = sp.planeten[m.start];
    const r = await empfehlung(g, { verteidiger, planet: { ...p, schiffe: bestand(p) }, dist: m.dist,
      krieger: sp.klasse === 'krieger', maxSekunden: zeitlimit(bot), durchlaeufe: config.kiLaeufe, regeln: config,
      tech: { waffen: f.waffensystem || 0, schild: f.schildsysteme || 0, panzerung: f.materialforschung || 0 } });
    const bilanz = r.ok && `${Math.round(r.quote * 100)} % Siege, Netto ${Math.round(r.netto)}, Ø Verluste ${Math.round(r.verlust)} RS`;
    if (!r.sicher) return fertig(r.ok ? bilanz : r.grund);
    if (r.ergebnis.durchlaeufe < config.kiLaeufe) return fertig('Zu wenige Simulationsläufe');
    if (config.kiNurTest || m.nurTest) return fertig(`Testmodus: ${bilanz}`);
    if (!passt(m) || !await bot._planetWechseln(m.start) || !bereit(m, r.schiffe, r.flug) ||
        !frisch() || bericht()?.id !== b.id) return fertig('Startbedingungen geändert');
    // Vor dem Senden verbrauchen: auch bei Verbindungsabbruch nicht erneut abschicken.
    fertig();
    const res = await client.befehl('angriff', { zielSys: m.zielSys, zielPos: m.zielPos, schiffe: r.schiffe });
    if (!res?.ok) return melde(`${art} ${m.key}: Angriff nicht bestätigt (${res?.grund || 'Verbindung'}).`);
    if (m.planId) plan.markiereAngegriffen(m.planId);
    (state.kiStart ||= {})[m.start] = jetzt();
    speichern();
    melde(`⚔ ${art} ${m.start} → ${m.key}: ${r.anzahl} Schiffe · ${Math.round(r.quote * 100)} % Siege · Netto ${Math.round(r.netto)}`);
    return;
  }

  const sp = bot._spieler(), sonden = config.sondenProZiel;
  if ((spieler && !auswahl.size) || !frei(sp) || !Number.isSafeInteger(sonden) || sonden < 1) return;
  const tabu = belegt(bot);
  const max = zeitlimit(bot);
  const zeit = jetzt();
  for (const e of quellen()) {
    const start = e.planetKey, p = sp.planeten[start];
    if (!(p?.schiffe?.spionagesonde >= sonden)) continue;
    const typen = Object.entries(bestand(p)).filter(([, n]) => n > 0).map(([k]) => k);
    if (!typen.length) continue;
    let ziel;
    for (const [zielSys, sys] of Object.entries(systeme())) {
      for (const [pos, pl] of Object.entries(sys.planeten || {})) {
        const besitzer = pl?.besitzer, key = `${zielSys}:${pos}`, zielPos = Number(pos);
        if (!zielErlaubt(key, besitzer) || tabu.has(key) ||
            zeit - (state.gespaht[key] || 0) < config.kiScanMin * 60000) continue;
        const dist = g.dist(start, zielSys, zielPos);
        if (!(dist > 0 && dist <= e.umkreis) || (ziel && dist >= ziel.dist)) continue;
        const flug = g.sondenKosten(sonden, dist);
        if (flug.flugzeit > max || flug.tritium > p.ressourcen.tritium) continue;
        if (!typen.some(k => {
          const a = g.flugzeit({ [k]: 1 }, dist, 100, true);
          return a.flugzeit + flug.flugzeit / 2 <= max && a.tritium <= (config.kiTritium ?? Infinity) &&
            a.tritium + flug.tritium + config.kiReserve <= p.ressourcen.tritium;
        })) continue;
        ziel = { start, spielerId, planId: e.id, zielSys, zielPos, key, besitzer, dist, flug };
      }
    }
    if (!ziel) continue;
    if (!await bot._planetWechseln(start) || !bereit(ziel, { spionagesonde: sonden }, ziel.flug)) return;
    const startzeit = jetzt();
    const r = await client.befehl('spionage', { startPlanet: start, zielSys: ziel.zielSys, zielPos: ziel.zielPos, sonden });
    state.gespaht[ziel.key] = startzeit;
    if (r?.ok && r.flugId && Number.isFinite(r.ankunft)) {
      state.kiMission = { ...ziel, startzeit, flugId: r.flugId, ankunft: r.ankunft, nurTest: config.kiNurTest };
      melde(`🛰 ${art} ${p.name} → ${ziel.key}: ${sonden} Sonden, warte auf Bericht.`);
    } else melde(`${art} ${ziel.key}: ${r?.grund || 'Sondenflug nicht eindeutig bestätigt'} – kein Angriff.`);
    speichern();
    return;
  }
};
