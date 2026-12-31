'use strict';

const plan = require('./angriffsplan');
const raid = require('./raid');
const empfehlung = require('./flotten-empfehlung');
const spielerziele = require('./spielerziele');
const abfang = require('./abfang');
const taktik = require('./taktik');
const strategie = require('./strategie');
const chronik = require('./chronik');
const moduleRegeln = require('./module');
const farm=require('./farm');
const notfall=require('./notfall');
const operation=require('./ki-operation');

function zeitlimit(bot) {
  const z = bot._ztpStatus();
  if (z.aktiv && (!z.angriff || z.saveflug)) return 0;
  const rest = z.aktiv && z.minBisEnde != null ? z.minBisEnde * 30 - new Date().getSeconds() / 2 - bot.config.kiPuffer : Infinity;
  return Math.min(21600, bot.config.maxFlugzeitSekunden, rest);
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
module.exports = async function kiFight(bot, melde, planetenKeyAusName, schnell = false) {
  const { state, client, api: g, config } = bot;
  const modus = bot._kampfModus();
  const spieler = modus === 'spieler';
  const art = spieler ? 'Spieler' : 'KI';
  const auswahl = new Map(config.spielerZiele.map(z => [z.key, z.besitzer]));
  const inaktive = new Map((config.inaktiveZiele || []).map(z=>[z.key,z.besitzer]));
  const regeln=moduleRegeln.filter(bot), plus=config.plus || moduleRegeln.standard;
  const zielErlaubt = (key, besitzer) => {
    if (typeof besitzer!=='string' || !regeln(key,besitzer) || client.spielerMeta?.[besitzer]?.urlaub) return false;
    if (inaktive.has(key)) return inaktive.get(key)===besitzer && spielerziele.inaktiv(client,key,besitzer);
    if (spielerziele.inaktiv(client,key,besitzer)) return false;
    return spieler ? auswahl.get(key)===besitzer && spielerziele.erlaubt(client,key,besitzer)
      : modus==='ki' && /^ki:.+/.test(besitzer);
  };
  const frischMs = config.kiBerichtMin * 60000;
  const bestand = p => Object.fromEntries(g.angriffsTypen().map(k =>
    [k, Math.min(Math.floor((p?.schiffe?.[k] || 0)*plus.anteil/100), config.kiLimits[k] ?? Infinity, config.kiAnzahl ?? Infinity)]));
  const frei = sp => {
    if (bot._freieFlottenplaetze(sp) <= strategie.reserve(bot,'Kampf')) return false;
    if (config.kiParallel == null) return true;
    const angriffe = bot._eigeneFlotten().filter(f => f.zweck === 'angriff' &&
      systeme()[f.zielSys]?.planeten?.[f.zielPos]?.besitzer !== 'npc');
    return angriffe.length < config.kiParallel;
  };
  const jetzt = () => client.jetzt();
  const gefahr=()=>Object.keys(notfall.bedrohungen(client,jetzt())).length>0;
  const plaene = abfang.aktiv(bot) ? (state.abfang || []).filter(a => a.heim > jetzt() && a.ich === client.ich?.spielerId) : [];
  const ankunft = a => (a.letzteHeimkehr || a.heim) + config.kiAbfangSek * 1000;
  const systeme = () => client.zustand?.universum?.systeme;
  const spielerId = client.ich?.spielerId;
  const aktiv = () => !bot.gestoppt && !bot.pausiert && client.verbunden && bot.config === config &&
    bot._kampfModus() === modus && config.angreifen && spielerId && client.ich?.spielerId === spielerId &&
    bot._spieler() && systeme() && zeitlimit(bot) > 0 && strategie.darf(bot,'kampf') && !moduleRegeln.gebremst(bot);
  if (!aktiv()) {
    if (config.angreifen && !schnell) strategie.notiz(bot,`${art}: Kein aktives Flugfenster oder noch keine aktuellen Spieldaten.`);
    return;
  }
  const speichern = () => bot.store.saveBotState(state);
  const quellen = () => {
    const alle = plan.liste(bot.kontoId);
    if (alle.length) {
      const reif=plan.reifeEintraege(bot.kontoId);
      if (plus.verteilen) reif.sort((a,b)=>(a.prioritaet-b.prioritaet) || (state.kiStart?.[a.planetKey] || 0)-(state.kiStart?.[b.planetKey] || 0));
      return reif;
    }
    const planetKey = planetenKeyAusName(config.angriffsPlanet, bot._spieler());
    if (jetzt() - (state.kiStart?.[planetKey] || 0) < config.kiPause * 60000) return [];
    return [{ planetKey, umkreis: config.kiRadius }];
  };
  const passt = (m,nurSonde=false) => aktiv() && m.spielerId === spielerId &&
    (nurSonde?spielerziele.inaktiv(client,m.key,m.besitzer):zielErlaubt(m.key, m.besitzer)) &&
    (!m.inaktiv || (!gefahr() && (!m.manager || plus.farmAktiv))) &&
    (m.abfangId || regeln(m.key,m.besitzer,m.start)) &&
    systeme()[m.zielSys]?.planeten?.[m.zielPos]?.besitzer === m.besitzer &&
    quellen().some(e => e.id === m.planId && e.planetKey === m.start && e.umkreis >= m.dist) &&
    (m.gruppe ? (m.verband?plus.verband && !gefahr() && modus==='ki' && m.besitzer.startsWith('ki:'):config.strategie?.synchron) && m.start!==m.gruppe.start && taktik.treffer(bot,m.gruppe) &&
      !bot._eigeneFlotten().some(f=>f.zweck==='spionage' && f.zielPlanetKey===m.key) &&
      !raid.lade().some(r=>r.konto===bot.kontoId && r.status==='aktiv' && `${r.zielSys}:${r.zielPos}`===m.key)
      : !belegt(bot).has(m.key));
  const bereit = (m, schiffe, flug,nurSonde=false) => {
    if (!passt(m,nurSonde)) return false;
    const sp = bot._spieler(), p = sp.planeten[m.start];
    return p && sp.aktiverPlanet === m.start && frei(sp) &&
      flug?.flugzeit > 0 && flug.flugzeit <= zeitlimit(bot) && flug.tritium + config.kiReserve <= p.ressourcen.tritium &&
      Object.entries(schiffe).every(([k, n]) => n > 0 && n <= p.schiffe[k]);
  };
  const m = state.kiMission;
  if (m) {
    const a = plaene.find(x => x.id === m.abfangId);
    const fertig = grund => {
      if (a && m.gruppe && grund) a.ergebnis += ' · Zweitflug: '+grund;
      if (a) abfang.ende(a, grund || 'Start angefragt');
      delete state.kiMission;
      speichern();
      if (grund) melde(`${art} ${m.key}: ${grund} – kein Angriff.`);
    };
    if (m.vorhut) {
      const ab=operation.termin(bot,m);
      if (ab===null || a || m.gruppe || plaene.some(x=>x.key===m.key)) return fertig('Recycler nicht bestätigt oder Zeitfenster geändert');
      if (jetzt()<ab) return;
    }
    if (m.abfangId && (!a || a.erledigt || a.key !== m.key || a.besitzer !== m.besitzer)) return fertig('Abfangfenster geschlossen');
    if (m.gruppe && !taktik.treffer(bot,m.gruppe) && jetzt()-m.gruppe.zeit<3000) return;
    if (m.verband && (!plus.verband || gefahr() || !taktik.treffer(bot,m.gruppe))) return fertig('Verband nicht bestätigt');
    if (m.verband && jetzt()<m.wecker) return;
    const uebernahme = !m.verband && !m.abfangId && plaene.find(x => x.key === m.key && x.besitzer === m.besitzer && !x.erledigt);
    if (uebernahme) {
      m.abfangId = uebernahme.id;
      uebernahme.text = 'Laufenden Scan für Abfangen übernommen';
      speichern();
      return;
    }
    if (!a && plaene.some(x => x.key === m.key)) return fertig('Ziel für Abfangplanung gesperrt');
    if (a && (!abfang.bereit(bot, a) || jetzt() < m.wecker)) return;
    if (a && m.wecker && jetzt() > m.wecker + abfang.TOLERANZ) return fertig('Startfenster verpasst');
    if (!zielErlaubt(m.key, m.besitzer)) return fertig('Ziel nicht freigegeben');
    if (jetzt() > m.ankunft + frischMs + 2000) return fertig('Kein aktueller Bericht');
    const bericht = () => bot.berichte.hole('spionage', 200).find(b => b.flugId === m.flugId);
    const b = bericht();
    if (!b) return;
    const frisch = () => b.zeit >= m.startzeit && b.zeit <= jetzt() + 2000 && jetzt() - b.zeit <= frischMs;
    if (!frisch() || b.zielBesitzer !== m.besitzer || b.zielSys !== m.zielSys || b.zielPos !== m.zielPos ||
        !vollstaendig(b.bericht, g)) return fertig('Bericht unvollständig oder unpassend');
    if (!!m.inaktiv!==inaktive.has(m.key) || !passt(m)) return fertig('Ziel oder Freigabe geändert');
    if (m.inaktiv) {
      const lager=b.bericht.ressourcen;
      if (!['metall','kristall','tritium'].every(k=>Number.isFinite(lager[k])) ||
          !(lager.metall+lager.kristall+lager.tritium>=config.inaktivMinimum))
        return fertig('Inaktiv: Rohstoffschwelle nicht erreicht oder Lager unvollständig');
    }
    const sp = bot._spieler(), f = sp.forschung || {};
    if (!frei(sp)) return;
    const verteidiger = g.ausSpionage(b);
    if (m.verband) {
      const lager=verteidiger.ressourcen, summe=Object.values(lager).reduce((n,v)=>n+v,0);
      const anteil=Math.max(0,1-g.ladekapazitaet(m.gruppe.schiffe)/Math.max(1,summe));
      verteidiger.ressourcen=Object.fromEntries(Object.entries(lager).map(([k,v])=>[k,Math.floor(v*anteil)]));
    }
    if (a && !abfang.verstaerken(bot, a, verteidiger)) return fertig('Rückkehrstärke unbekannt');
    // Bei unbekannter Klasse den stärkeren Gegner annehmen.
    const gegner = spieler || m.inaktiv ? client.zustand.spieler[m.besitzer] : client.zustand.ki?.[m.besitzer.slice(3)];
    if (!gegner?.klasse) verteidiger.krieger = true;
    const zielzeit = m.gruppe ? taktik.treffer(bot,m.gruppe).ankunft + 1000 : a ? ankunft(a) : Infinity;
    const rest = (zielzeit - jetzt()) / 1000;
    const op=config.kiOperation && !spieler && !m.inaktiv && m.besitzer.startsWith('ki:');
    const simuliere = (p,dist) => empfehlung(g, { verteidiger, planet: { ...p, schiffe: bestand(p) }, dist,
      operation:op?operation.planer(bot,m,b,zeitlimit(bot),!!(a||m.gruppe)):null,
      minSekunden: a ? Math.max(0, (zielzeit - b.zeit - frischMs) / 1000) : 0,
      krieger: sp.klasse === 'krieger', maxSekunden: Math.min(zeitlimit(bot), rest + abfang.TOLERANZ / 1000), durchlaeufe: config.kiLaeufe, regeln: config,
      tech: { waffen: f.waffensystem || 0, schild: f.schildsysteme || 0, panzerung: f.materialforschung || 0 } });
    let r=m.vorhut?.r || await simuliere(sp.planeten[m.start],m.dist);
    if (m.manager && !a) {
      let beste=null;
      const ertrag=x=>x.netto/Math.max(1,x.flug.flugzeit);
      for (const e of quellen()) {
        const start=e.planetKey, p=sp.planeten[start];
        if (!p || start===m.start || !regeln(m.key,m.besitzer,start)) continue;
        if (!frisch() || !passt(m)) return fertig('Startbedingungen geändert');
        const dist=g.dist(start,m.zielSys,m.zielPos);
        if (!(dist>0 && dist<=e.umkreis)) continue;
        const mix=await simuliere(p,dist);
        if (mix.sicher && (!r.sicher || ertrag(mix)>ertrag(r))) {
          beste={start,dist,planId:e.id};
          r=mix;
        } else if (!r.ok && mix.ok) r=mix;
      }
      if (beste) Object.assign(m,beste);
    }
    const bilanz = r.ok && `${Math.round(r.quote * 100)} % Siege, Netto ${Math.round(r.netto)}, Ø Verluste ${Math.round(r.verlust)} RS`+
      (op?` · ${operation.anzahl(r.schiffe)} Frachter, Deckung ${Math.floor(r.deckung)} %, TF netto ${r.bergung?.ertrag||0}`:'');
    if (op) state.kiKalkulation={zeit:jetzt(),text:`${m.key} · `+(config.kiNurTest||m.nurTest?'Test · ':'')+
      (r.ok?`${r.sicher?'Plan':r.gruende.join(', ')} · ${bilanz}`:r.grund)};
    if (!r.sicher) {
      if (op && r.bedarf!=null && config.kiNachschub && !config.kiNurTest && !m.nurTest && !a && passt(m)) {
        const kap=g.ladekapazitaet({grosser_frachter:1});
        const bis=Math.min(config.kiFrachtMax,config.kiLimits.grosser_frachter??Infinity,config.kiAnzahl??Infinity,
          Math.max(config.kiFrachtMin,Math.ceil(r.bedarf/kap)))+config.kiFrachtReserve;
        if (kap>0 && bis>config.kiFrachtReserve && bis<=100000)
          state.kiBedarf={planet:m.start,bis,ich:spielerId,ende:jetzt()+1800000};
      }
      if (m.inaktiv && plus.farmAktiv && r.ok && passt(m))
        (state.farmRisiko ||= {})[m.key]={zeit:jetzt(),id:m.besitzer};
      return fertig(r.ok ? bilanz+(op?' · '+r.gruende.join(', '):'') : r.grund);
    }
    if (r.ergebnis.durchlaeufe < config.kiLaeufe) return fertig('Zu wenige Simulationsläufe');
    if (a) {
      a.start = m.start;
      a.abflug = zielzeit - r.flug.flugzeit * 1000;
      a.text = `Abflug geplant · ${bilanz}`;
    }
    if (config.kiNurTest || m.nurTest || a?.test) return fertig(`Testmodus: ${bilanz}`);
    if (!a && !m.verband && !r.bergung) {
      const alt=r.flug;
      r.flug=moduleRegeln.tempo(bot,r.schiffe,m.dist,r.flug,zeitlimit(bot));
      r.netto+=alt.tritium-r.flug.tritium;
    }
    if (m.verband) {
      m.wecker=zielzeit-r.flug.flugzeit*1000;
      if (m.wecker>b.zeit+frischMs) return fertig('Bericht vor Zweitstart abgelaufen');
      if (jetzt()<m.wecker) return;
    }
    if (a && jetzt() < a.abflug) {
      m.wecker = a.abflug;
      speichern();
      return;
    }
    if (!passt(m) || !await bot._planetWechseln(m.start)) return fertig('Startbedingungen geändert');
    const flug = g.flugzeit(r.schiffe, m.dist, r.flug.prozent || 100, true);
    if (!bereit(m, r.schiffe, flug) || flug.flugzeit !== r.flug.flugzeit ||
        flug.tritium !== r.flug.tritium || flug.tritium > (config.kiTritium ?? Infinity) ||
        !frisch() || bericht()?.id !== b.id) return fertig('Startbedingungen geändert');
    if (a) {
      abfang.beobachten(bot);
      if (!abfang.bereit(bot,a) ||
          jetzt() < a.abflug || jetzt() - a.abflug > abfang.TOLERANZ) return fertig('Abfangzeit oder Startbedingungen geändert');
    }
    if (m.verband && (jetzt()-m.wecker>abfang.TOLERANZ || jetzt()<m.wecker)) return fertig('Verbandstermin verpasst');
    const sender=bot.kiStartClient?bot.kiStartClient(m,'angriff',flug.tritium):client;
    if (!sender) {
      strategie.notiz(bot,`${art}: Lockplanet noch reserviert · warte auf Freigabe.`);
      return;
    }
    if (op) {
      const p=bot._spieler().planeten[m.start];
      if (operation.anzahl(p.schiffe)-operation.anzahl(r.schiffe)<config.kiFrachtReserve ||
          !Object.entries(r.schiffe).every(([k,n])=>n<=bestand(p)[k])) return fertig('Flottenreserve geändert');
    }
    if (r.bergung && !m.vorhut) {
      if (jetzt()+(r.bergung.vorlauf+3)*1000>b.zeit+frischMs ||
          !await operation.voraus(bot,m,r,()=>passt(m) && frisch() && bericht()?.id===b.id &&
            jetzt()+(r.bergung.vorlauf+2)*1000<=b.zeit+frischMs && r.bergung.flugzeit<=zeitlimit(bot)))
        return fertig('Recycler-Vorflug nicht freigegeben oder nicht bestätigt');
      melde(`♻ KI ${m.key}: Recycler gestartet · warte auf bestätigtes Zeitfenster.`);
      return;
    }
    if (m.vorhut) {
      const ab=operation.termin(bot,m);
      if (!op || ab===null || jetzt()<ab || gefahr() || bot._notfallLaeuft) return fertig('Bergungsfenster verpasst');
    }
    // Vor dem Senden verbrauchen: auch bei Verbindungsabbruch nicht erneut abschicken.
    fertig();
    const startzeit = jetzt();
    const vorher=op?bot._eigeneFlotten().map(f=>f.id):[];
    const res = await sender.befehl('angriff', { zielSys: m.zielSys, zielPos: m.zielPos, schiffe: r.schiffe,
      ...(r.flug.prozent?{geschwindigkeit:r.flug.prozent}:{}) });
    if (a) {
      a.text = res?.ok ? `Abfangangriff gestartet · ${r.anzahl} Schiffe` : 'Abfangstart nicht bestätigt';
      a.ergebnis = m.gruppe ? a.ergebnis+' · Zweitflug: '+a.text : a.text;
      if (res?.ok && a.letzteHeimkehr) for (const x of plaene) {
        if (x!==a && !x.erledigt && x.key===a.key && x.besitzer===a.besitzer && x.heim<=a.letzteHeimkehr)
          abfang.ende(x,'In gemeinsamem Abfangflug berücksichtigt');
      }
      speichern();
    }
    if (!res?.ok) return melde(`${art} ${m.key}: Angriff nicht bestätigt (${res?.grund || 'Verbindung'}).`);
    if (op) operation.eintragen(bot,m,r,res,startzeit,vorher);
    if (m.planId) plan.markiereAngegriffen(m.planId);
    (state.kiStart ||= {})[m.start] = jetzt();
    if (!a && plus.wellen>1 && !state.folge) {
      const nummer=(m.welle || 1)+1;
      if (nummer<=plus.wellen) state.folge={key:m.key,besitzer:m.besitzer,nummer,
        ab:jetzt()+Math.max(plus.abstand*60000,r.flug.flugzeit*1000+10000),spielerId};
    }
    const gruppe = r.bergung?null:taktik.vormerken(bot,m.start,m.key,startzeit,res.flugzeit || r.flug.flugzeit,r.schiffe,a);
    const verband=!a && modus==='ki' && plus.verband && m.besitzer.startsWith('ki:') && !gefahr();
    if (!m.gruppe && gruppe && ((a && config.strategie?.synchron) || verband) && config===bot.config) {
      // Genau ein explizit gekoppelter Zweitflug. Derselbe Bericht, eigene Simulation,
      // eigener freigegebener Startplanet und eine eindeutig sichtbare erste Welle.
      for (const e of quellen()) {
        if (e.planetKey===m.start || !e.id) continue;
        const dist = g.dist(e.planetKey,m.zielSys,m.zielPos);
        const schiffe = bestand(bot._spieler().planeten[e.planetKey]);
        if (!(dist>0 && dist<=e.umkreis) || !Object.keys(schiffe).some(k=>schiffe[k]>0 &&
          g.flugzeit({[k]:1},dist,100,true).flugzeit<=r.flug.flugzeit)) continue;
        if (verband && !regeln(m.key,m.besitzer,e.planetKey)) continue;
        state.kiMission = { ...m, gruppe, verband, planId:e.id, start:e.planetKey, dist, wecker:0 };
        if (a) {a.erledigt = false;a.text += ' · prüfe Zweitflug';}
        break;
      }
    }
    speichern();
    melde(`⚔ ${art} ${m.start} → ${m.key}: ${r.anzahl} Schiffe · ${Math.round(r.quote * 100)} % Siege · Netto ${Math.round(r.netto)}`);
    return;
  }

  const sp = bot._spieler(), sonden = config.sondenProZiel;
  if (spieler && !auswahl.size && !inaktive.size && !bot.farmSonde) return strategie.notiz(bot,'Spielermodus: keine Ziele freigegeben.');
  if (!frei(sp) || !bot._sondenplatz(sp)) return strategie.notiz(bot,`${art}: Platzreserve, Parallelgrenze oder Sondenlimit erreicht.`);
  if (!Number.isSafeInteger(sonden) || sonden < 1) return;
  const tabu = belegt(bot);
  const max = zeitlimit(bot);
  const zeit = jetzt();
  if (bot.farmSonde && (bot.farmSonde.bis<=zeit || bot.farmSonde.ich!==spielerId ||
      !spielerziele.inaktiv(client,bot.farmSonde.key,bot.farmSonde.besitzer))) delete bot.farmSonde;
  const wunsch=bot.farmSonde;
  const bewerten=plus.farmAktiv && inaktive.size?farm.analyse(bot,zeit):null;
  const offen = plaene.filter(a => !a.erledigt);
  const starts = quellen();
  const score = offen.length ? () => 0 : chronik.rangfolge(bot);
  const folge=state.folge;
  if (folge && (folge.nummer>plus.wellen || folge.spielerId!==spielerId || zeit>folge.ab+86400000 ||
      !zielErlaubt(folge.key,folge.besitzer))) delete state.folge;
  let reserviert = false;
  for (const ab of offen) {
    if (!abfang.bereit(bot, ab)) continue;
    if (zeit - (state.gespaht[ab.key] || 0) < config.kiScanMin * 60000) {
      ab.text = 'Scanpause aktiv';
      continue;
    }
    ab.text = 'Warte auf freie Flotte, Sonden oder passende Reichweite';
    if (await scannen(ab)) return;
  }
  if (!schnell && !reserviert && !await scannen(null)) {
    const grund = !starts.length ? 'Keine freigegebene Quelle mit abgelaufener Pause' :
      !starts.some(e => sp.planeten[e.planetKey]?.schiffe?.spionagesonde>=sonden) ?
        'Zu wenige Sonden an den Startplaneten' : 'Kein Ziel erfüllt Reichweite, Scanpause, Zeit und Flottenlimits';
    strategie.notiz(bot,`${art}: ${grund}.`);
  }

  async function scannen(ab) {
  let beste=null;
  if (!ab && (bewerten || wunsch) && !gefahr()) {
    const daten=[];
    for (const [key,besitzer] of wunsch?[[wunsch.key,wunsch.besitzer]]:inaktive) {
      if ((!wunsch && !zielErlaubt(key,besitzer)) || tabu.has(key) || plaene.some(x=>x.key===key) ||
          zeit-(state.gespaht[key] || 0)<config.kiScanMin*60000) continue;
      const info=bewerten?.(key,besitzer);
      if (!wunsch && (info.fruehestens>zeit || score(key,besitzer)===-Infinity)) continue;
      const welle=state.folge?.key===key && state.folge.besitzer===besitzer;
      if (welle && zeit<state.folge.ab) continue;
      const [zielSys,pos]=key.split(':');
      daten.push({key,besitzer,info,welle,zielSys,zielPos:+pos});
    }
    for (const e of starts) {
      const start=e.planetKey, p=sp.planeten[start];
      if (wunsch?.start && wunsch.start!==start) continue;
      if (!(p?.schiffe?.spionagesonde>=sonden)) continue;
      const typen=Object.entries(bestand(p)).filter(([,n])=>n>0);
      for (const {key,besitzer,info,welle,zielSys,zielPos} of daten) {
        if (!regeln(key,besitzer,start)) continue;
        const dist=g.dist(start,zielSys,zielPos);
        if (!(dist>0 && dist<=e.umkreis)) continue;
        const flug=g.sondenKosten(sonden,dist), budget=p.ressourcen.tritium-config.kiReserve-flug.tritium;
        if (!(budget>=0 && flug.flugzeit<=max)) continue;
        const zeiten=typen.map(([k])=>g.flugzeit({[k]:1},dist,100,true))
          .filter(f=>f.tritium<=Math.min(budget,config.kiTritium ?? Infinity) && f.flugzeit+flug.flugzeit/2<=max);
        if (!wunsch && !zeiten.length) continue;
        const dauer=flug.flugzeit+2*(wunsch?0:Math.min(...zeiten.map(f=>f.flugzeit)));
        const ertrag=info?.mittel || Math.max(info?.lager || 0,config.inaktivMinimum)*g.beuteRate();
        const wert=wunsch?-dauer:welle?Number.MAX_SAFE_INTEGER:(ertrag-flug.tritium)/Math.max(1,dauer);
        if (!beste || wert>beste.wert || (wert===beste.wert && dist<beste.dist))
          beste={start,spielerId,planId:e.id,zielSys,zielPos,key,besitzer,dist,flug,wert,inaktiv:true,
            manager:!wunsch,welle:welle?state.folge.nummer:1};
      }
    }
  }
  if (beste) return senden(beste,!!wunsch);
  if (!ab && wunsch) {
    strategie.notiz(bot,'Einzelspionage wartet auf einen zulässigen Start.');
    return true;
  }
  for (const e of starts) {
    const start = e.planetKey, p = sp.planeten[start];
    if (!(p?.schiffe?.spionagesonde >= sonden)) continue;
    if (config.kiOperation && !spieler && !config.kiNachschub &&
        operation.anzahl(p.schiffe)<config.kiFrachtMin+config.kiFrachtReserve && !inaktive.size) {
      strategie.notiz(bot,`KI ${p.name}: Warte auf verfügbare Frachter.`);
      continue;
    }
    const typen = Object.entries(bestand(p)).filter(([, n]) => n > 0).map(([k]) => k);
    if (!typen.length) continue;
    let ziel;
    const sysKey = ab?.key.split(':')[0];
    const scanSysteme = ab ? [[sysKey, systeme()[sysKey] || {}]] : Object.entries(systeme());
    for (const [zielSys, sys] of scanSysteme) {
      for (const [pos, pl] of Object.entries(sys.planeten || {})) {
        const besitzer = pl?.besitzer, key = `${zielSys}:${pos}`, zielPos = Number(pos);
        if (!ab && bewerten && inaktive.has(key)) continue;
        if (ab ? key !== ab.key || besitzer !== ab.besitzer : plaene.some(x => x.key === key)) continue;
        if (!zielErlaubt(key, besitzer) || (!ab && !regeln(key,besitzer,start)) || tabu.has(key) ||
            zeit - (state.gespaht[key] || 0) < config.kiScanMin * 60000) continue;
        const dist = g.dist(start, zielSys, zielPos);
        const welle=!ab && state.folge?.key===key && state.folge.besitzer===besitzer;
        if (welle && zeit<state.folge.ab) continue;
        const wert = welle?Number.MAX_SAFE_INTEGER:score(key,besitzer);
        if (!(dist > 0 && dist <= e.umkreis) || wert===-Infinity ||
            (ziel && (wert < ziel.wert || (wert===ziel.wert && dist >= ziel.dist)))) continue;
        const flug = g.sondenKosten(sonden, dist);
        if (flug.flugzeit > max || flug.tritium > p.ressourcen.tritium) continue;
        const zeiten = [];
        for (const k of typen) {
          const a = g.flugzeit({ [k]: 1 }, dist, 100, true);
          if (a.flugzeit + flug.flugzeit / 2 <= max && a.tritium <= (config.kiTritium ?? Infinity) &&
            a.tritium + flug.tritium + config.kiReserve <= p.ressourcen.tritium) zeiten.push(a.flugzeit);
        }
        if (!zeiten.length) continue;
        if (ab) {
          const moeglich = zeiten.filter(t => zeit + (t + flug.flugzeit + 2) * 1000 <= ankunft(ab));
          if (!moeglich.length) continue;
          const scan = ankunft(ab) - (Math.max(...moeglich) + flug.flugzeit + 15) * 1000;
          if (zeit < scan) {
            reserviert = true;
            ab.text = `Sondenstart geplant ab ${new Date(scan).toLocaleTimeString('de-DE')}`;
            continue;
          }
        }
        ziel = { start, spielerId, planId: e.id, zielSys, zielPos, key, besitzer, dist, flug, wert,
          inaktiv:inaktive.has(key),welle:welle?state.folge.nummer:1 };
      }
    }
    if (!ziel) continue;
    return senden(ziel,false);
  }
  async function senden(ziel,nurSonde) {
    const start=ziel.start, p=sp.planeten[start];
    if (!await bot._planetWechseln(start) || !bereit(ziel, { spionagesonde: sonden }, ziel.flug,nurSonde) || !bot._sondenplatz(bot._spieler())) return true;
    if (ab && !abfang.bereit(bot, ab)) return true;
    const sender=bot.kiStartClient?bot.kiStartClient(ziel,'spionage',ziel.flug.tritium):client;
    if (!sender) {
      strategie.notiz(bot,`${art}: Lockplanet reserviert · keine Scanpause gesetzt.`);
      return true;
    }
    if (nurSonde) {
      if (wunsch!==bot.farmSonde || wunsch.bis<=jetzt()) return true;
      delete bot.farmSonde;
    }
    const startzeit = jetzt();
    const r = await sender.befehl('spionage', { startPlanet: start, zielSys: ziel.zielSys, zielPos: ziel.zielPos, sonden });
    state.gespaht[ziel.key] = startzeit;
    if (nurSonde) {
      melde(`${ziel.key}: Einzelspionage ${r?.ok?'gestartet':'nicht bestätigt'} · kein Folgeangriff.`);
    } else if (r?.ok && r.flugId && Number.isFinite(r.ankunft)) {
      state.kiMission = { ...ziel, startzeit, flugId: r.flugId, ankunft: r.ankunft, nurTest: config.kiNurTest };
      if (ziel.welle>1) delete state.folge;
      if (ab) {
        state.kiMission.abfangId = ab.id;
        ab.text = 'Sonden unterwegs · warte auf Bericht';
      }
      melde(`🛰 ${art} ${p.name} → ${ziel.key}: ${sonden} Sonden, warte auf Bericht.`);
    } else {
      if (ab) abfang.ende(ab, 'Sondenflug nicht bestätigt');
      melde(`${art} ${ziel.key}: ${r?.grund || 'Sondenflug nicht eindeutig bestätigt'} – kein Angriff.`);
    }
    speichern();
    return true;
  }
  }
};
