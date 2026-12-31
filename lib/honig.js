'use strict';
const strategie=require('./strategie');
const taktik=require('./taktik');
const {ort,summe,rohstoffe,schiffe,auswahl,muster,fenster,route,passt,quantil}=require('./honig-plan');
const {konto,speichern,notiz,wert}=require('./honig-buch');
const dienst=require('./honig-dienst');

function live(b,h) {
  return h && ['tarnen','falle'].includes(h.config.modus) && b._saveAktiv() &&
    !b.config.kiNurTest && !b.gestoppt && !b.pausiert;
}
// Nur automatische Routinebefehle durchlaufen diesen Filter. Manuelle Aktionen,
// laufende Raids und die Notfallrettung verwenden den ursprünglichen Client.
function sperre(b,typ,d) {
  const h=konto(b);
  if (!live(b,h) || !b._spieler()) return false;
  const sp=b._spieler(), pk=sp.aktiverPlanet, c=h.config;
  if (!c.planeten.includes(pk) || (h.flug?.pk || auswahl(b,c).pk)!==pk) return false;
  if (['angriff','transport','kolonisieren','spionage'].includes(typ)) return true;
  if (typ==='recyclen') return !c.bergung || ort(d)!==pk;
  if (!c.schuetzen || c.modus!=='falle') return false;
  const kosten={
    bauen:()=>b.api.gebaeudeKosten(d.key,pk),forschen:()=>b.api.forschungKosten(d.key,pk),
    schiffeBauen:()=>b.api.schiffKosten(d.key,d.menge),verteidigungBauen:()=>b.api.verteidigungKosten(d.key,d.menge),
    anPostenVerkaufen:()=>({[d.ressource]:d.menge})
  };
  if (typ==='vomPostenKaufen') return true;
  if (!Object.hasOwn(kosten,typ)) return false;
  const k=kosten[typ]();
  return !k || rohstoffe.some(r=>k[r]>0 && sp.planeten[pk].ressourcen[r]-k[r]<c[r]);
}
function verbinden(b,client) {
  b.spielClient=client;
  // Nur der KI-Planer darf nach seinen Startprüfungen im Tarnmodus
  // die reservierte Flotte nutzen. Bei Anflügen hat die Tarnung Vorrang.
  b.kiStartClient=(ziel,typ,kosten)=>{
    if (!sperre(b,typ,{})) return b.client;
    const h=konto(b), pk=ziel.start;
    if (h.config.modus!=='tarnen' || h.flug || b.lockArbeit || b._notfallLaeuft ||
        !/^ki:.+/.test(ziel.besitzer) || ziel.inaktiv || !offen(b) ||
        !b.lockPaket || client.jetzt()-b.lockPaket>4000 ||
        b._aktiveRaids().some(r=>r.startPlanetKey===pk)) return null;
    const l=anfluege(b,pk);
    if (l.unsicher || l.angriff || l.sonden.length ||
        !(b._spieler().planeten[pk].ressourcen.tritium>=kosten+h.config.treibstoff)) return null;
    return client;
  };
  b.lockReserve=()=>{
    const h=konto(b);
    return live(b,h) && !h.flug && b._spieler() && offen(b) && auswahl(b,h.config).bereit ? 1 : 0;
  };
  b.client=new Proxy(client,{get(obj,key){
    if (key==='befehl') return (typ,d)=>sperre(b,typ,d)?
      Promise.resolve({ok:false,grund:'Honigtopf: Flotte oder Köderbestand reserviert'}):obj.befehl(typ,d);
    const v=obj[key];
    return typeof v==='function'?v.bind(obj):v;
  }});
}
function offen(b) {
  const z=b._ztpStatus();
  return (!z.aktiv || (z.angriff && !z.saveflug)) && !b._eigeneFlotten().some(f=>f.sammel) &&
    !(b.state.nachtflug?.bis>b.client.jetzt()) && strategie.profil(b.config.strategie)!=='urlaub';
}
function anfluege(b,pk) {
  const jetzt=b.client.jetzt();
  const alle=b.client.zustand.flotten.filter(f=>f.besitzer!==b.client.ich.spielerId && ort(f)===pk &&
    ['angriff','spionage'].includes(f.zweck) && f.ankunft>jetzt).sort((a,b)=>a.ankunft-b.ankunft);
  const angriffe=alle.filter(f=>f.zweck==='angriff'), sonden=alle.filter(f=>f.zweck==='spionage');
  const fremd=alle.some(f=>!/^ki:.+/.test(f.besitzer) || !f.id || f.istWurmloch || !Number.isFinite(f.abflug));
  return {angriffe,angriff:angriffe[0],sonden,fremd,unsicher:fremd || angriffe.length>1};
}
function kampf(b,pk,a,extra={}) {
  const h=konto(b), c=h.config, p=b._spieler().planeten[pk];
  if (!a || !a.startPlanetKey || !summe(a.schiffe)) return {ok:false,grund:'Angriffsflotte unbekannt'};
  const jetzt=b.client.jetzt();
  const bericht=b.berichte.hole('spionage',200).find(m=>m.zielBesitzer===a.besitzer &&
    `${m.zielSys}:${m.zielPos}`===a.startPlanetKey && m.zeit<=jetzt &&
    jetzt-m.zeit<=b.config.kiBerichtMin*60000 && m.bericht?.forschung && m.bericht.sichtbar?.forschung!==false);
  if (!bericht) return {ok:false,grund:'Frischer Forschungsbericht fehlt'};
  const key=JSON.stringify([a.id,a.schiffe,pk,p.schiffe,p.verteidigung,b._spieler().forschung,extra,h.version,bericht.zeit,bericht.bericht.forschung]);
  if (b.lockSim?.key===key && jetzt-b.lockSim.zeit<1500) return b.lockSim.result;
  const r=taktik.verteidigung(b,pk,a,extra);
  if (!r?.ok || r.durchlaeufe!==100 || !r.wertVerlustVerteidiger || !r.angreiferUeberlebt)
    return {ok:false,grund:'Frischer Forschungsbericht oder vollständige Kampfdaten fehlen'};
  const verlust=summe(r.wertVerlustVerteidiger), basis=wert(p.schiffe,b.api.schiffDaten())+wert(extra,b.api.schiffDaten());
  const vernichtung=100*(1-summe(r.angreiferUeberlebt)/summe(a.schiffe));
  const ok=r.quoten?.verteidiger===1 && basis>0 && verlust<=basis*c.verlust/100 && vernichtung>=c.vernichtung;
  const result={ok,grund:ok?'Verteidigung freigegeben':'Kampfgrenzen nicht erfüllt',siege:Math.round(100*r.quoten.verteidiger),
    verlust,vernichtung,tf:summe(r.truemmerfeld)};
  b.lockSim={key,zeit:jetzt,result};
  return result;
}
function halten(b,pk,id) {
  const h=konto(b);
  if (!live(b,h) || h.config.modus!=='falle' || !offen(b) || !h.config.planeten.includes(pk) ||
      b.client.jetzt()-b.lockPaket>4000 || !b.lockPaket) return false;
  try {
    const l=anfluege(b,pk), w=auswahl(b,h.config);
    if (l.unsicher || !id || l.angriff?.id!==id || h.flug || w.pk!==pk || !w.bereit) return false;
    return kampf(b,pk,l.angriff).ok;
  } catch {return false;}
}
function planen(b,pk,abflug,l,letzte=0) {
  const h=konto(b), a=l.angriff, c=h.config, jetzt=b.client.jetzt();
  const profil=a?muster(h,a.besitzer,pk):{};
  const sonden=[...l.sonden.filter(f=>!a || f.ankunft<=a.ankunft)];
  if (letzte) sonden.push({ankunft:letzte});
  const verzug=quantil(b.client.laufzeiten || [],.95) || 500;
  return fenster(c,jetzt,abflug,sonden,a,profil,verzug);
}
function pruefen(b,pk) {
  const h=konto(b), c=h.config, jetzt=b.client.jetzt(), l=anfluege(b,pk), a=l.angriff;
  const p=b._spieler().planeten[pk], flotte=schiffe(b,p);
  const kampfwert=a && !l.unsicher?kampf(b,pk,a):null;
  const plan=planen(b,pk,jetzt,l);
  const info={pk,plan,kampf:kampfwert};
  const stop=text=>({...info,text});
  if (l.unsicher) return stop('Fremdanflug oder mehrere Wellen · Notfallschutz hat Vorrang');
  if (!offen(b)) return stop('Zeitfenster, Urlaub oder Sammel-Saveflug');
  if (b._aktiveRaids().some(r=>r.startPlanetKey===pk)) return stop('Manueller Raid hat Vorrang');
  if (!auswahl(b,c).bereit) return stop('Warte auf Hauptflotte');
  if (!l.sonden.length) return stop(a?'Angriff unter Beobachtung':'Warte auf KI-Spionage');
  if (a && c.modus==='tarnen') return stop('Angriff · Notfallschutz');
  if (a && !kampfwert.ok) return stop(kampfwert.grund);
  if (plan.fehler) return stop(plan.fehler);
  if (a && l.sonden[0].ankunft>=a.ankunft) return stop('Sonde erst nach Einschlag');
  const frei=b._freieFlottenplaetze(b._spieler()), reserve=strategie.reserve(b,'Transport',true);
  if (frei<=reserve) return {...stop(`Lockflug blockiert · ${frei} Plätze frei, ${reserve} reserviert`),platzSonde:l.sonden[0]};
  const verbleibend=l.sonden[0].ankunft-jetzt;
  if (verbleibend>c.vorlauf*1000) return stop('Täuschung vorgemerkt');
  if (verbleibend<2000+(quantil(b.client.laufzeiten || [],.95)||500)) return stop('Sonde zu nah · kein Start');
  if (c.schwach) {
    const typ=Object.keys(flotte).sort((x,y)=>summe(b.api.schiffDaten()[x].kosten)-summe(b.api.schiffDaten()[y].kosten))[0];
    if (typ && !(flotte[typ]=Math.max(0,flotte[typ]-c.schwach))) delete flotte[typ];
  }
  if (!summe(flotte)) return stop('Keine flugfähigen Schiffe');
  const r=route(b,pk,flotte,plan.rueckruf);
  if (!r) return stop('Keine ausreichend lange, bezahlbare Route');
  return {...info,text:'Leertransport bereit',r,flotte,sonde:l.sonden[0].id};
}
async function starten(b,h,pk) {
  if (!await b._planetWechseln(pk) || b._spieler()?.aktiverPlanet!==pk ||
      konto(b)!==h || !live(b,h) || h.flug || b._notfallLaeuft || b.client.jetzt()-b.lockPaket>4000) return;
  const x=pruefen(b,pk);
  if (!x.r || auswahl(b,h.config).pk!==pk) return;
  const {zielSys,zielPos,ziel,tempo,flugzeit,tritium}=x.r;
  const s=h.flug={pk,ziel,tempo,ich:h.ich,start:b.client.jetzt(),dauer:flugzeit*1000,
    letzte:x.plan.letzte,phase:'Start angefragt',schiffe:x.flotte,vorher:b._eigeneFlotten().map(f=>f.id)};
  speichern(b);
  const r=await b.spielClient.befehl('transport',{modus:'transport',zielSys,zielPos,geschwindigkeit:tempo,schiffe:x.flotte,hinMax:false,rueckMax:false});
  if (konto(b)!==h) return;
  if (r?.ok!==true || summe(r.hinfracht)>0) {
    s.phase='Start unbestätigt · kein automatischer Rückruf';
    notiz(b,s.phase,{},true);return;
  }
  s.bestaetigt=b.client.jetzt();
  if (r.flotteId) s.id=r.flotteId;
  if (r.flugzeit>0) s.dauer=r.flugzeit*1000;
  s.phase='Warte auf Flottenbestätigung';
  notiz(b,'Leertransport gestartet',{kosten:r.tritiumGesamt ?? tritium},true);
}
async function verfolgen(b,h) {
  const s=h.flug, jetzt=b.client.jetzt(), l=anfluege(b,s.pk), a=l.angriff;
  const flotten=b._eigeneFlotten(), treffer=flotten.filter(f=>passt(s,f));
  const rueck=flotten.find(f=>f.zweck==='transport-rueckflug' && f.id===s.id && ort(f)===s.pk);
  if (rueck) {
    s.landung=rueck.ankunft;
    s.phase=l.sonden.some(f=>f.ankunft>=s.landung && (!a || f.ankunft<a.ankunft))?
      'Späte Kontrollsonde · Rückflug nicht mehr änderbar':'Rückflug bestätigt';
    if (a && live(b,h) && offen(b) && !l.unsicher && !s.schutzBis && h.config.modus==='falle' &&
        s.landung+h.config.reserve*1000<=a.ankunft && h.config.bergung && !b.laeuft &&
        !b._notfallLaeuft && !b._abfangLaeuft && jetzt>=(b.lockDienst || 0)) {
      b.lockDienst=jetzt+1000;
      const sim=kampf(b,s.pk,a,rueck.schiffe);
      if (sim.ok) await dienst.tick(b,h,s.pk,l,sim,()=>live(b,h) && offen(b) && konto(b)===h &&
        !b._notfallLaeuft && b.client.jetzt()-b.lockPaket<4000,kampf);
    }
    return;
  }
  if (treffer.length!==1 || s.gesperrt) {
    if (treffer.length>1 && !s.gesperrt) {s.gesperrt=true;notiz(b,'Mehrdeutige Flüge · kein Rückruf',{},true);}
    const p=b._spieler().planeten[s.pk];
    const da=p && Object.entries(s.schiffe).every(([k,n])=>p.schiffe?.[k]>=n);
    if ((da && jetzt>s.start+16000 && !treffer.length) || jetzt>s.start+2*s.dauer+30000) {
      delete h.flug;
      notiz(b,da?'Flotte wieder vor Ort':'Flugfenster beendet · Bestand prüfen',{},!da);
    }
    return;
  }
  const f=treffer[0];
  if (!s.abflug) {s.id=f.id;s.abflug=f.abflug;s.phase='Leertransport unterwegs';speichern(b);}
  if (s.versucht || !live(b,h) || jetzt-b.lockPaket>4000 || f.ankunft<=jetzt+500) return;
  s.letzte=Math.max(s.letzte,...l.sonden.filter(x=>!a || x.ankunft<a.ankunft).map(x=>x.ankunft));
  const plan=planen(b,s.pk,s.abflug,l,s.letzte);
  const sim=a && !l.unsicher?kampf(b,s.pk,a,s.schiffe):null;
  b.lockStatus={pk:s.pk,kampf:sim,plan,text:s.phase};
  if (a && (l.unsicher || plan.fehler || !sim?.ok || h.config.modus!=='falle' || !offen(b))) {
    const bis=Math.max(s.schutzBis || 0,l.angriffe.at(-1).ankunft+5000);
    if (s.schutzBis!==bis) {s.schutzBis=bis;notiz(b,'Falle abgebrochen · Rückkehr nach Gefahr',{},true);}
    s.phase='Falle abgebrochen · Rückkehr nach Gefahr';
  }
  s.rueckruf=Math.max(plan.rueckruf || jetzt,Math.ceil(((s.schutzBis || 0)+s.abflug)/2));
  s.landung=2*s.rueckruf-s.abflug;
  if (s.rueckruf>=f.ankunft-500) {
    s.phase='Natürlicher Rückflug · Zeitfenster nicht erreichbar';
    if (a && !s.warnung) {s.warnung=true;notiz(b,s.phase,{},true);}
    return;
  }
  if (jetzt<s.rueckruf || b._notfallLaeuft) {
    if (a && sim?.ok && !s.schutzBis && h.config.bergung && jetzt<(s.rueckruf-20000) &&
        !b._notfallLaeuft && !b.laeuft && !b._abfangLaeuft && jetzt>=(b.lockDienst || 0)) {
      b.lockDienst=jetzt+1000;
      await dienst.tick(b,h,s.pk,l,sim,()=>live(b,h) && offen(b) && konto(b)===h &&
        !b._notfallLaeuft && b.client.jetzt()-b.lockPaket<4000,kampf);
    }
    return;
  }
  s.versucht=true;
  speichern(b);
  const r=await b.spielClient.lockRueckruf(s);
  if (konto(b)!==h) return;
  s.phase=r?.ok?'Rückruf bestätigt':'Rückruf unbestätigt · natürlichen Rückflug prüfen';
  notiz(b,s.phase,{},!r?.ok);
}
async function tick(b) {
  const h=konto(b);
  if (!h || h.config.modus==='aus' || b.lockArbeit || !b.client.verbunden || !b._spieler() ||
      !b.lockPaket || b.client.jetzt()-b.lockPaket>4000) return;
  b.lockArbeit=true;
  try {
    if (h.flug) return await verfolgen(b,h);
    const pk=auswahl(b,h.config).pk;
    if (!pk) {b.lockStatus={text:'Kein Lockplanet verfügbar'};return;}
    const x=pruefen(b,pk);
    if (h.config.modus==='lernen' && x.sonde && b.lockProbe!==x.sonde) {
      b.lockProbe=x.sonde;
      notiz(b,`Simulation · Leertransport möglich · Rückkehr ca. ${new Date(x.plan.landung).toLocaleTimeString('de-DE')}`);
    }
    b.lockStatus={pk,text:x.text,plan:x.plan,kampf:x.kampf};
    if (live(b,h) && x.platzSonde && x.platzSonde.ankunft-b.client.jetzt()<=h.config.vorlauf*1000 &&
        b.lockPlatzSonde!==x.platzSonde.id) {
      b.lockPlatzSonde=x.platzSonde.id;
      notiz(b,x.text);
    }
    if (!live(b,h) || b._notfallLaeuft || b.laeuft || b._abfangLaeuft || !offen(b)) return;
    if (x.r) return await starten(b,h,pk);
    if (h.config.modus==='falle' && b.client.jetzt()>=(b.lockDienst || 0)) {
      b.lockDienst=b.client.jetzt()+1000;
      await dienst.tick(b,h,pk,anfluege(b,pk),x.kampf,()=>live(b,h) && offen(b) && konto(b)===h &&
        !b._notfallLaeuft && b.client.jetzt()-b.lockPaket<4000, kampf);
    }
  } finally {b.lockArbeit=false;}
}
module.exports={verbinden,tick,halten,sperre,pruefen};
