'use strict';

const ort = (f, seite) => f[seite + 'PlanetKey'] || `${f[seite + 'Sys']}:${f[seite + 'Pos']}`;
const koordinaten = /^sys_\d+_\d+:\d+$/;
const TOLERANZ = 3000;
const { darf } = require('./strategie');

function aktiv(bot) {
  return darf(bot,'kampf') && bot.config.kiAbfang && bot.config.angreifen && bot._kampfModus() === 'ki' &&
    bot.client.verbunden && !bot.gestoppt && !bot.pausiert;
}

function staerke(bot, schiffe) {
  if (!schiffe || typeof schiffe !== 'object' || Array.isArray(schiffe)) return false;
  const daten = bot.api.schiffDaten();
  return Object.values(schiffe).some(n => n > 0) && Object.entries(schiffe)
    .every(([k,n]) => Object.hasOwn(daten,k) && Number.isSafeInteger(n) && n >= 0);
}

// Bei normalen Angriffen setzt das Spiel den Rückflug auf ankunft + (ankunft - abflug).
// Nach dem Einschlag ist zusätzlich ein passender Verteidigungsbericht erforderlich.
function beobachten(bot) {
  if (!aktiv(bot)) return [];
  const { client, state } = bot, jetzt = client.jetzt(), ich = client.ich?.spielerId;
  const ps = bot._spieler()?.planeten;
  if (!ich || !ps) return [];
  const bisher = state.abfang || [];
  const liste = bisher.filter(a => a.ich === ich && a.heim > jetzt);
  for (const a of bisher.filter(a=>a.ich===ich && a.heim<=jetzt)) {
    const h = state.abfangHistorie ||= [];
    h.unshift({ key:a.key, zeit:a.heim, besitzer:a.besitzer, text:a.ergebnis || (a.erledigt ? a.text : 'Fenster abgelaufen · '+a.text) });
    h.length = Math.min(100,h.length);
  }
  const sichtbar = new Set();
  let neu = liste.length !== bisher.length;
  for (const f of client.zustand.flotten || []) {
    if (f.zweck !== 'angriff' || !/^ki:.+/.test(f.besitzer) || !f.id || f.istWurmloch ||
        !Number.isFinite(f.abflug) || !Number.isFinite(f.ankunft) || f.abflug > jetzt ||
        f.ankunft <= jetzt || f.ankunft <= f.abflug) continue;
    const key = ort(f,'start'), ziel = ort(f,'ziel');
    if (!koordinaten.test(key) || !Object.hasOwn(ps,ziel) || Object.hasOwn(ps,key)) continue;
    const id = `${f.id}:${f.ankunft}`;
    sichtbar.add(id);
    if (liste.some(a => a.id === id)) continue;
    liste.push({ id, ich, key, ziel, besitzer: f.besitzer, einschlag: f.ankunft,
      heim: f.ankunft + (f.ankunft - f.abflug), schiffe: f.schiffe, test: bot.config.kiNurTest,
      text: 'Rückkehr berechnet · prüfe Flugfenster' });
    neu = true;
  }
  for (const a of liste) {
    if (a.erledigt || a.bestaetigt) continue;
    if (jetzt < a.einschlag) {
      if (!sichtbar.has(a.id)) { ende(a, 'Anflug nicht mehr sichtbar'); neu = true; }
      continue;
    }
    const treffer = (bot._spieler().nachrichten || []).filter(b => b.typ === 'kampf' &&
      (b.rolle === 'verteidiger' || b.eigenerAngriff === false) &&
      (b.angreiferBesitzer || b.zielBesitzer) === a.besitzer && ort(b,'ziel') === a.ziel &&
      b.zeit >= a.einschlag - 1000 && b.zeit <= a.einschlag + 10000);
    if (!treffer.length && jetzt < a.einschlag + 10000) continue;
    const eindeutig = liste.filter(x => x.ziel === a.ziel && x.besitzer === a.besitzer &&
      Math.abs(x.einschlag - a.einschlag) <= 11000).length === 1;
    if (!eindeutig || treffer.length !== 1 || !staerke(bot, treffer[0].angreiferUeberlebt)) {
      ende(a, 'Kein eindeutiger Bericht mit Überlebenden');
    } else {
      a.bestaetigt = true;
      a.schiffe = treffer[0].angreiferUeberlebt;
    }
    neu = true;
  }
  state.abfang = liste.sort((a,b) => a.heim - b.heim);
  // Eng aufeinanderfolgende Rückkehrer derselben KI gemeinsam abpassen.
  // Für weiter auseinander liegende Wellen gelten wieder die normalen Zielpausen.
  for (const a of liste) {
    const gruppe = liste.filter(x=>x.key===a.key && x.besitzer===a.besitzer &&
      x.heim>=a.heim && x.heim-a.heim<=30000 && !x.erledigt);
    if (!a.erledigt && !a.abflug && gruppe.length>1) {
      a.wellen = gruppe.length;
      a.letzteHeimkehr = gruppe.at(-1).heim;
    }
  }
  if (neu) bot.store.saveBotState(state);
  return liste;
}

function ende(a, text) {
  a.erledigt = true;
  a.text = text;
}

function bereit(bot, a) {
  return aktiv(bot) && a && !a.erledigt && a.ich === bot.client.ich?.spielerId &&
    a.heim > bot.client.jetzt() && (bot.client.jetzt() < a.einschlag || a.bestaetigt) &&
    staerke(bot, a.schiffe) && !bot._notfallLaeuft &&
    !(bot.client.zustand.flotten || []).some(f => f.zweck === 'angriff' &&
      Object.hasOwn(bot._spieler().planeten, ort(f,'ziel')) && f.ankunft > bot.client.jetzt() &&
      f.ankunft - bot.client.jetzt() <= (bot.config.saveVorlaufSekunden + 6) * 1000);
}

function verstaerken(bot, a, verteidiger) {
  for (const x of bot.state.abfang) {
    if (x.key !== a.key || x.besitzer !== a.besitzer || x.heim > (a.letzteHeimkehr || a.heim) + (bot.config.kiAbfangSek * 1000 + TOLERANZ)) continue;
    if (!staerke(bot, x.schiffe)) return false;
    for (const [k,n] of Object.entries(x.schiffe)) verteidiger.schiffe[k] = (verteidiger.schiffe[k] || 0) + n;
  }
  return true;
}

module.exports = { aktiv, beobachten, bereit, ende, verstaerken, TOLERANZ };
