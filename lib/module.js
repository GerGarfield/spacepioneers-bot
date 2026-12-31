'use strict';
// Ein Schema für Eingabefelder und serverseitige Grenzen. Ein POST ändert nur eine Gruppe.
const gruppen = {
  pilot: {
    dynamik:['Autopilot · Standardprofil nach Bedarf einschränken',false],
    flotteAb:['Farming ab so vielen Angriffsschiffen vor Ort',50,1,1000000],
    notReserve:['Wirtschaft unter diesem Tritiumbestand im Imperium',50000,0,1e12],
    freunde:['Freundesliste · Spielername, ID oder @Allianz · automatische Ziele sperren',''],
    verband:['Verbandsflug · zweiten Start für simulierte KI-Angriffe planen',false],
    jaeger:['Flottenjäger · feindliche Bewegungen und Rückkehrer beobachten',false],
    rache:['Angreifer automatisch auf die Beobachtungsliste setzen',false],
    rueckzug:['Bei neuer Gefahr auf dem Weg zum Angriff warnen',false],
    brecher:['Verteidigungsbrecher · mehr gemischte Flotten simulieren',false],
    wiederanlauf:['Nach Neustart zuvor laufenden Bot fortsetzen',false]
  },
  minister: {
    minenOrte:['Wirtschaftlicher Minenausbau auf diesen Planeten',[]],
    metallZiel:['Metallmine bis Stufe (0 = aus)',0,0,60],
    kristallZiel:['Kristallmine bis Stufe (0 = aus)',0,0,60],
    tritiumZiel:['Tritiummine bis Stufe (0 = aus)',0,0,60],
    tagMetall:['Tagesziel Metall',0,0,1e12],
    tagKristall:['Tagesziel Kristall',0,0,1e12],
    tagTritium:['Tagesziel Tritium',0,0,1e12],
    lagerGrenze:['Überschuss ab Bestand je Rohstoff abführen (0 = aus)',0,0,1e12],
    versorgen:['Missionsbedarf und neue Kolonien aus freigegebenen Transportquellen versorgen',false]
  },
  funk: {
    morgens:['Discord · Morgenbericht um 08:00 Uhr',false],
    abends:['Discord · Tagesbilanz um 22:00 Uhr',false],
    grossTF:['Discord · neue Trümmerfelder ab Metall + Kristall (0 = aus)',0,0,1e12],
    jackpot:['Discord · Einzelbeute ab Rohstoffmenge (0 = aus)',0,0,1e12],
    befehle:['Discord-Bot · Statusbefehle freigeben',false],
    fernsteuerung:['Discord-Bot · zusätzlich /save und /pause erlauben',false]
  },
  farm: {
    farmAktiv:['Freigegebene Inaktive bevorzugen und Startplaneten vergleichen',false],
    farmPause:['Sperre nach Niederlage, negativer Bilanz oder unsicherer Simulation (Min.)',360,0,10080],
    farmWarten:['Unter der Rohstoffgrenze auf geschätzte Nachproduktion warten',true],
    farmMeldung:['Neu inaktive und wieder aktive Spieler melden',false]
  },
  routen: {
    lernen:['Ertrag und Verluste der letzten Kämpfe gewichten',false],
    sperren:['Sperrliste · Namen, IDs, Systeme, Planeten oder @Allianz',''],
    erlauben:['Zusätzliche Positivliste · leer = keine weitere Einschränkung',''],
    bremse:['Verlustgrenze pro Kalendertag (0 = aus)',0,0,1e12],
    verteilen:['Freigegebene Startplaneten abwechseln',false],
    pfade:['Farmrouten · je Zeile Startplanet > System, Planet, Name oder ID',''],
    anteil:['KI / Spieler: maximaler Anteil je Schiffstyp (%)',100,1,100],
    tempo:['Tritium nach erfolgreicher Simulation sparen',false],
    zeitplus:['Maximale zusätzliche Flugzeit (%)',20,0,100],
    wellen:['KI / Spieler: Wellen einschließlich Erstangriff',1,1,5],
    abstand:['Mindestabstand der Wellen (Min.)',30,1,1440]
  },
  einsatz: {
    orte:['Freigegebene Planeten für Stationierung, Ausgleich und Verstärkung',[]],
    verlegen:['Wunschflotte aus Überschüssen stationieren',false],
    abgabe:['Max. Anteil des Bestands pro Verlegung (%)',25,1,100],
    ausgleich:['Rohstoffe zwischen freigegebenen Planeten ausgleichen',false],
    mindest:['Mindestladung beim Ausgleich',50000,1,1e12],
    metall:['Metallreserve pro Planet',50000,0,1e12],
    kristall:['Kristallreserve pro Planet',50000,0,1e12],
    tritium:['Tritiumreserve pro Planet',50000,0,1e12],
    pause:['Abstand zwischen Verlegungen / Ausgleich (Min.)',60,5,1440]
  },
  bergung: {
    staffel:['Mehrere Starts je Lauf (maximal)',1,1,8],
    gemeinsam:['Große Felder gemeinsam von mehreren Planeten bergen',false],
    nachbau:['Recycler bei ungedecktem Bedarf bauen',false],
    normal:['Obergrenze normaler Recycler je Planet',0,0,10000],
    mega:['Obergrenze Megarecycler je Planet',0,0,10000],
    umzug:['Recycler zwischen freigegebenen Einsatzorten stationieren',false],
    alarmwert:['TF-Meldung ab Nettoertrag (0 = aus)',0,0,1e12]
  },
  wache: {
    urlaubBau:['Im Urlaubsprofil freigegebenen Ausbau und Forschung fortsetzen',false],
    urlaubHandel:['Im Urlaubsprofil freigegebenen Handel fortsetzen',false],
    wertschutz:['Bei zu wenig Tritium zuerst wertvolle Schiffe retten',false],
    hilfe:['Bei sicherer Prognose Verstärkung stationieren',false],
    vorlauf:['Verstärkung spätestens vor Einschlag (Sek.)',180,60,3600],
    panik:['Dauer des Panik-Saveflugs (Min., Zehnerschritte)',120,60,2880]
  },
  meldungen: {
    alarm:['Angriff und Verteidigung',true], gewinn:['Kampfergebnis',true],
    fertig:['Gebäude und Forschung fertig',false], fehler:['Fehler und Verbindungsabbruch',false],
    tf:['Trümmerfelder und Bergungen',false], offline:['Verbindungsausfall melden nach (Min.)',5,1,1440],
    discord:['Discord-Webhook nutzen',false], push:['Push an angemeldete Geräte senden',false]
  }
};
const standard=Object.fromEntries(Object.values(gruppen).flatMap(g=>Object.entries(g).map(([k,v])=>[k,v[1]])));
function pruefe(gruppe,werte,planeten) {
  if (!Object.hasOwn(gruppen,gruppe) || !werte || Array.isArray(werte) ||
      Object.keys(werte).length!==Object.keys(gruppen[gruppe]).length) return 'Unvollständige Einstellungen.';
  for (const [k,[label,def,min,max]] of Object.entries(gruppen[gruppe])) {
    const v=werte[k];
    if (typeof v!==typeof def || (typeof def==='number' && (!Number.isSafeInteger(v) || v<min || v>max)) ||
        (typeof def==='string' && (v.length>3000 || (v.trim() && !liste(v).length))) ||
        (Array.isArray(def) && (!Array.isArray(v) || new Set(v).size!==v.length ||
          v.some(key=>typeof key!=='string' || !Object.hasOwn(planeten || {},key))))) return label+' prüfen.';
  }
  if (gruppe==='einsatz' && (werte.verlegen || werte.ausgleich) && werte.orte.length<2) return 'Mindestens zwei eigene Planeten markieren.';
  if (gruppe==='routen' && werte.pfade.trim()) {
    const eigene=Object.entries(planeten || {}).flatMap(([k,p])=>[k,p.name]).map(x=>String(x).toLowerCase());
    if (routen(werte.pfade).some(([start,ziele,extra])=>!eigene.includes(start) || !liste(ziele).length || extra!=null))
      return 'Route prüfen: eine Zeile je Start, z. B. Alpha > sys_1_1, sys_2_1:4';
  }
  if (gruppe==='wache' && werte.panik%10) return 'Dauer in Zehnerschritten angeben.';
  if (gruppe==='bergung' && werte.nachbau && !werte.normal && !werte.mega) return 'Mindestens eine Obergrenze größer als null setzen.';
}
const liste=text=>(text || '').toLowerCase().split(/[,;\n]/).map(s=>s.trim()).filter(Boolean);
const routen=text=>(text || '').split('\n').filter(s=>s.trim()).map(s=>s.toLowerCase().split('>').map(x=>x.trim()));
function filter(bot) {
  const c=bot.config.plus || standard, nein=new Set([...liste(c.sperren),...liste(c.freunde)]), ja=new Set(liste(c.erlauben));
  const pfade=routen(c.pfade).map(([start,ziele])=>[start,new Set(liste(ziele))]);
  if (!nein.size && !ja.size && !pfade.length) return ()=>true;
  return (key,id,start)=>{
    const meta=bot.client.spielerMeta?.[id] || {};
    const allianz=meta.allianz;
    if (nein.size && (!meta.bekannt || !meta.stand || Date.now()-meta.stand>300000) && id!=='npc' && !id.startsWith('ki:') && [...nein].some(x=>x.startsWith('@'))) return false;
    const daten=[key,key.split(':')[0],id,bot.client.spielerNamen?.[id],meta.name,allianz && '@'+allianz]
      .filter(Boolean).map(x=>String(x).toLowerCase());
    if (daten.some(x=>nein.has(x)) || (ja.size && !daten.some(x=>ja.has(x)))) return false;
    if (!pfade.length || !start) return true;
    return pfade.some(([von,nach])=>(von===start.toLowerCase() || von===bot._spieler()?.planeten[start]?.name?.toLowerCase()) &&
      daten.some(x=>nach.has(x)));
  };
}
function verluste(bot) {
  const heute=new Date(bot.client.jetzt()).setHours(0,0,0,0);
  return (bot.chronik?.ereignisse || []).reduce((s,e)=>s+(e.typ==='raid' && e.zeit>=heute?e.verlust || 0:0),0);
}
function gebremst(bot) {
  const limit=bot.config.plus?.bremse;
  return !!limit && (!bot.chronik || verluste(bot)>=limit);
}
function tempo(bot,schiffe,dist,flug,max) {
  const c=bot.config.plus;
  if (!c?.tempo) return flug;
  let best=flug;
  const grenze=Math.min(max,21600,flug.flugzeit*(1+c.zeitplus/100));
  for (let prozent=90;prozent>=10;prozent-=10) {
    const f=bot.api.flugzeit(schiffe,dist,prozent,true);
    if (f.flugzeit>grenze) break;
    if (f.flugzeit>=flug.flugzeit && f.tritium>=0 && f.tritium<best.tritium) best={...f,prozent};
  }
  return best;
}
module.exports={gruppen,standard,pruefe,filter,verluste,gebremst,tempo};
