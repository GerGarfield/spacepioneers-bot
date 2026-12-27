'use strict';

const STANDARD = { saveVorlaufSekunden: 30, saveRueckrufMinuten: 3 };
const PUFFER = 3000; // Tick, Wechsel des aktiven Planeten und Netzlaufzeit

function bedrohungen(client, jetzt) {
  const id = client.ich?.spielerId;
  const z = client.zustand;
  const planeten = z?.spieler?.[id]?.planeten;
  const out = {};
  if (!planeten) return out;
  for (const f of z.flotten || []) {
    if (f.besitzer === id || !['angriff', 'spionage'].includes(f.zweck)) continue;
    const key = f.zielPlanetKey || `${f.zielSys}:${f.zielPos}`;
    if (!Object.hasOwn(planeten, key) || !Number.isFinite(f.ankunft) || f.ankunft <= jetzt) continue;
    (out[key] ||= []).push({
      id: f.id, planet: planeten[key].name || key, besitzer: client.spielerNamen?.[f.besitzer] || f.besitzer || '?',
      zweck: f.zweck, schiffe: f.schiffe || {}, ankunft: f.ankunft, abflug: f.abflug
    });
  }
  for (const liste of Object.values(out)) liste.sort((a, b) => a.ankunft - b.ankunft);
  return out;
}

// Bei eng gestaffelten Wellen nicht zwischen den Angriffen zurückfliegen.
function rueckrufZeit(start, impact, angriffe, config) {
  const nachlauf = config.saveRueckrufMinuten * 60000;
  let zeit = impact + nachlauf;
  for (const f of angriffe) {
    if (f.zweck !== 'angriff' || f.ankunft <= impact) continue;
    if (f.ankunft > zeit + (zeit - start) + config.saveVorlaufSekunden * 1000 + PUFFER) break;
    zeit = f.ankunft + nachlauf;
  }
  return zeit;
}

function route(bot, pk, schiffe, mindestens, bedroht) {
  const sp = bot._spieler();
  const tritium = sp.planeten[pk].ressourcen?.tritium || 0;
  const ziele = Object.keys(sp.planeten).filter(k => k !== pk && !bedroht[k]?.some(f => f.zweck === 'angriff'));
  let beste = null;
  for (const zielKey of [...ziele, pk]) {
    const [zielSys, pos] = zielKey.split(':');
    const dist = bot.api.dist(pk, zielSys, Number(pos));
    if (!Number.isFinite(dist)) continue;
    for (const prozent of (bot.config.saveflugStufen || []).map(Number)) {
      if (!(prozent >= 5 && prozent <= 100 && prozent % 5 === 0)) continue;
      const fz = bot.api.saveflugKosten(schiffe, dist, prozent);
      if (fz.tritium > tritium || !(fz.flugzeit * 1000 > mindestens + PUFFER)) continue;
      if (!beste || fz.tritium < beste.tritium) beste = { zielKey, zielSys, zielPos: Number(pos), prozent, ...fz };
    }
  }
  return beste;
}

// Das Spiel bestätigt Starts oft ohne ID. Nur eine eindeutig neue, vollständig
// passende Flotte aus dem bestätigten Startintervall darf gebunden werden.
function passt(s, f) {
  if (!s.notfall || !f.id || f.zweck !== 'saveflug' || f.sammel || f.besitzer !== s.spielerId ||
      f.startPlanetKey !== s.planetKey || f.zielPlanetKey !== s.zielKey ||
      f.abflug < s.startedAt - 1000 || f.abflug > s.bestaetigt + 1000 ||
      !Number.isFinite(f.abflug) || !Number.isFinite(f.ankunft) ||
      f.ankunft - f.abflug !== s.flugzeit * 1000 || f.geschwindigkeitsProzent !== s.prozent ||
      s.vorher.includes(f.id) || (s.flotteId && s.flotteId !== f.id)) return false;
  return Object.entries(s.schiffe).every(([k, n]) => f.schiffe?.[k] === n) &&
    Object.keys(f.schiffe || {}).every(k => !f.schiffe[k] || s.schiffe[k] === f.schiffe[k]);
}

function wertschutz(bot,pk,schiffe,dauer,gefahr) {
  const daten=bot.api.schiffDaten();
  const wert=k=>Object.values(daten[k]?.kosten || {}).reduce((a,b)=>a+b,0);
  let beste, auswahl={};
  for (const typ of Object.keys(schiffe).sort((a,b)=>wert(b)-wert(a))) {
    let min=0,max=schiffe[typ];
    while (min<max) {
      const n=Math.ceil((min+max)/2);
      const test={...auswahl,[typ]:n};
      const r=route(bot,pk,test,dauer,gefahr);
      if (r) { min=n; beste={schiffe:test,route:r}; }
      else max=n-1;
    }
    if (min) auswahl=beste.schiffe;
  }
  return beste;
}
module.exports = { STANDARD, PUFFER, bedrohungen, rueckrufZeit, route, passt, wertschutz };
