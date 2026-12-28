'use strict';
const strategie=require('./strategie');
const wirtschaft=require('./wirtschaft');
const notfall=require('./notfall');
const roh=['metall','kristall','tritium'];
const mengen=fn=>Object.fromEntries(roh.map(k=>[k,fn(k)]));
const rollen={
  Industrie:{produktionsanlage:10,metallmine:15,kristallmine:12},
  Militär:{raumschiffswerft:6,forschungslabor:5,kraftwerk:10},
  Rohstoffe:{metallmine:18,kristallmine:16,tritiummine:12},
  Flottenwerft:{produktionsanlage:10,raumschiffswerft:10},
  Versorgung:{tritiummine:15,metallmine:12,kristallmine:10}
};
function katalog(g) {
  return {bau:g.gebaeudeDaten(),tech:g.forschungDaten(),schiff:g.schiffDaten(),rolle:rollen};
}
function pruefe(b,plan) {
  const sp=b._spieler(), kat=katalog(b.api);
  if (!sp || typeof plan?.aktiv!=='boolean' || typeof plan.kraft!=='boolean' ||
      !Array.isArray(plan.ziele) || plan.ziele.length>40 || (plan.aktiv && !plan.ziele.length)) return 'Mission prüfen.';
  for (const x of plan.ziele) {
    if (!x || typeof x.planet!=='string' || typeof x.art!=='string' || typeof x.key!=='string' ||
        !Object.hasOwn(kat,x.art) || !Object.hasOwn(kat[x.art],x.key) ||
        !(Object.hasOwn(sp.planeten,x.planet) || (x.planet==='alle' && ['bau','rolle'].includes(x.art)) ||
         (x.planet==='neu' && x.art==='rolle'))) return 'Planet oder Missionsziel ungültig.';
    const d=kat[x.art][x.key];
    if (!Number.isSafeInteger(x.bis) || x.bis<1 || x.bis>(x.art==='schiff'?99999:x.art==='rolle'?1:d.maxLevelKlasse?.[sp.klasse] || d.maxLevel || 60) ||
        (d.klassenLimit && !d.klassenLimit.includes(sp.klasse))) return 'Klasse, Zielstufe oder Anzahl prüfen.';
  }
}
function bestand(b,pk,key) {
  return (b._spieler().planeten[pk].schiffe?.[key] || 0)+b._eigeneFlotten().filter(f=>
    (/rueckflug|stationieren/.test(f.zweck)?f.zielPlanetKey:f.startPlanetKey)===pk)
    .reduce((n,f)=>n+(f.schiffe?.[key] || 0),0);
}
function planen(b,plan=b.state.projekt) {
  const sp=b._spieler(), g=b.api, kat=katalog(g), orte=Object.keys(sp.planeten);
  const bau=Object.fromEntries(orte.map(pk=>[pk,{...sp.planeten[pk].gebaeude}]));
  const tech={...sp.forschung}, schiffe={}, schritte=[], fortschritt=[], kosten=mengen(()=>0), lokal={};
  let sek=0,fehler='';
  const pfad=new Set();
  function ziel(pk,art,key,bis,grund) {
    if (fehler) return;
    const id=art+'/'+key, d=kat[art]?.[key];
    if (!d || pfad.has(id) || !Number.isSafeInteger(bis) || (d.klassenLimit && !d.klassenLimit.includes(sp.klasse))) {
      fehler='Voraussetzung prüfen: '+key;return;
    }
    const werte=art==='bau'?bau[pk]:art==='tech'?tech:(schiffe[pk] ||= {});
    if (art==='schiff') werte[key] ??= bestand(b,pk,key);
    if ((werte[key] || 0)>=bis) return;
    pfad.add(id);
    for (const v of [...(d.voraussetzungen || [])].sort((a,b)=>a.level-b.level))
      ziel(pk,v.typ==='forschung'||v.forschung?'tech':'bau',v.key || v.gebaeude || v.forschung,v.level,'Für '+d.name);
    while ((werte[key] || 0)<bis && !fehler) {
      if (schritte.length>=1000) {fehler='Mission in kleinere Abschnitte teilen.';break;}
      const alt=werte[key] || 0, n=art==='schiff'?bis-alt:1;
      if (art==='bau' && /mine(_\d+)?$/.test(key)) {
        const energie=()=>g.projektEnergie(pk,{...bau[pk],[key]:alt+1});
        let e=energie();
        while (e?.erzeugung<e?.verbrauch && !fehler) {
          if (!plan.kraft || (bau[pk].kraftwerk || 0)>=60) {fehler=`${sp.planeten[pk].name}: Kraftwerk für ${key} erforderlich`;break;}
          ziel(pk,'bau','kraftwerk',(bau[pk].kraftwerk || 0)+1,'Energie für '+d.name);
          e=energie();
        }
        if (!(e?.erzeugung>=e?.verbrauch)) {fehler ||= 'Energiedaten fehlen';break;}
      }
      const r=art==='tech'?g.projektForschung(key,pk,alt):art==='schiff'?
        {kosten:g.schiffKosten(key,n),sek:g.schiffBauzeit(key,n,pk)}:
        {kosten:g.gebaeudeKostenBei(key,pk,alt),sek:g.gebaeudeBauzeitBei(key,pk,alt)};
      if (!r.kosten || !Number.isFinite(r.sek) || !roh.every(k=>Number.isFinite(r.kosten[k]??0) && (r.kosten[k]??0)>=0)) {
        fehler='Kosten oder Zeit unbekannt';break;
      }
      const preis=mengen(k=>Math.ceil(r.kosten[k] || 0));
      lokal[pk] ||= mengen(()=>0);
      for (const k of roh) {kosten[k]+=preis[k];lokal[pk][k]+=preis[k];}
      sek+=r.sek;
      werte[key]=alt+n;
      schritte.push({pk,art,key,n,name:d.name,stufe:alt+n,grund,kosten:preis,sek:r.sek});
    }
    pfad.delete(id);
  }
  for (const x of plan?.ziele || []) {
    const z=x.planet==='alle'?orte:x.planet==='neu'?orte.filter(pk=>!plan.basis.includes(pk)):[x.planet];
    for (const pk of z) {
      if (!bau[pk]) {fehler='Zielplanet nicht mehr vorhanden';break;}
      const liste=x.art==='rolle'?Object.entries(rollen[x.key]):[[x.key,x.bis]];
      for (const [key,bis] of liste) {
        const art=x.art==='rolle'?'bau':x.art;
        const ist=art==='schiff'?bestand(b,pk,key):(art==='tech'?sp.forschung:sp.planeten[pk].gebaeude)?.[key] || 0;
        fortschritt.push({pk,key,bis,ist});
        ziel(pk,art,key,bis,x.art==='rolle'?x.key:'Ziel');
      }
    }
  }
  const fehlt=mengen(()=>0),bedarf=[];
  let warten=0;
  for (const [pk,preis] of Object.entries(lokal)) {
    const rate=g.stundenProduktion(pk);
    const offen=mengen(k=>Math.max(0,Math.ceil(preis[k]-sp.planeten[pk].ressourcen[k])));
    const quellen=(b.config.transport?.quellen || []).filter(q=>q!==pk && sp.planeten[q]);
    if (wirtschaft.summe(offen)) bedarf.push({pk,offen,quellen,
      aktiv:!!(b.config.transport?.aktiv && b.config.plus?.versorgen && quellen.length)});
    for (const k of roh) {
      const rest=Math.max(0,preis[k]-sp.planeten[pk].ressourcen[k]);
      fehlt[k]+=rest;
      if (rest) warten=Math.max(warten,rate[k]>0?rest*3600/rate[k]:Infinity);
    }
  }
  return {kosten,fehlt,bedarf,sek,eta:Number.isFinite(warten)?sek+warten:null,fortschritt,schritte,fehler};
}
function vorbereiten(b) {
  b.projektBedarf=null;
  const p=b.state.projekt;
  if (!p?.aktiv || p.ich!==b.client.ich?.spielerId) return;
  const plan=planen(b), x=plan.schritte[0];
  if (!x && !plan.fehler && !p.ziele.some(z=>z.planet==='neu')) {
    b.state.projekt={...p,aktiv:false,version:p.version+1};
    strategie.notiz(b,'Mission abgeschlossen.');
    return;
  }
  if (plan.fehler || !x) return strategie.notiz(b,'Mission: '+(plan.fehler || 'Ziele erreicht oder warte auf neue Kolonie.'));
  const pl=b._spieler().planeten[x.pk];
  const fehlt=mengen(k=>Math.max(0,Math.ceil(x.kosten[k]-pl.ressourcen[k])));
  if (wirtschaft.summe(fehlt) && !(x.art==='bau' && pl.bauauftrag) &&
      !(x.art==='tech' && b._spieler().forschungsauftrag) && !(x.art==='schiff' && pl.schiffAuftrag))
    b.projektBedarf={ziel:x.pk,key:x.key,fehlt};
  return x;
}
async function tick(b,x,melde) {
  if (!x) return;
  const plan=b.state.projekt,c=b.config,pk=x.pk, ws=b.state.warteschlange;
  function grund() {
    const sp=b._spieler(),p=sp?.planeten[pk];
    if (!p || b.config!==c || !plan?.aktiv || plan!==b.state.projekt || plan.ich!==b.client.ich?.spielerId ||
        !b.client.verbunden || b.gestoppt || b.pausiert || b._notfallLaeuft ||
        !strategie.darf(b,x.art==='schiff'?'flotte':'bau') || Object.keys(notfall.bedrohungen(b.client,b.client.jetzt())).length) return 'Profil, Schutz oder Konto';
    if (b.state.projektWarte>b.client.jetzt()) return 'Bestätigung abwarten';
    if (b._eigeneFlotten().some(f=>f.sammel)) return 'Sammel-Saveflug';
    const individuell=c.bauPlan?.[pk];
    if (x.art==='bau' && (!c.bauen || p.bauauftrag || ws.gebaeude[pk]?.length ||
        ((individuell?.length || individuell?.key || c.strategie?.entwicklung) && wirtschaft.ausbau(b,pk).key)))
      return 'Bau deaktiviert, belegt oder individueller Plan';
    if (x.art==='tech' && (!c.forschung || sp.forschungsauftrag || ws.forschung.length ||
        x.stufe>(c.forschungsZiele?.[x.key]??Infinity))) return 'Forschung deaktiviert, belegt oder Zielgrenze';
    if (x.art==='schiff' && (p.schiffAuftrag || [p.schiffQueue].flat().some(Boolean) || ws.schiffe[pk]?.length ||
        b.state.wunschWarten>b.client.jetzt() || b._werftWartenBis>b.client.jetzt() ||
        !p.gebaeude.raumschiffswerft || b.api.schiffMaxBaubar(x.key,pk)<x.n)) return 'Werft belegt oder Bestand reicht nicht für Auftrag';
    if (!roh.every(k=>p.ressourcen[k]>=x.kosten[k])) return 'Rohstoffe fehlen';
  }
  const warte=text=>strategie.notiz(b,`Mission ${x.key}: ${text}`);
  const block=grund();
  if (block) return warte(block);
  if (!await b._planetWechseln(pk) || grund() || b._spieler().aktiverPlanet!==pk) return;
  const neu=vorbereiten(b);
  if (!neu || JSON.stringify(neu)!==JSON.stringify(x) || (x.art==='bau' && !b._bauFrei(pk,x.key))) return;
  b.state.projektWarte=b.client.jetzt()+120000;
  if (x.art==='schiff') b._werftWartenBis=b.state.wunschWarten=b.state.projektWarte;
  b.store.saveBotState(b.state);
  const r=await b.client.befehl({bau:'bauen',tech:'forschen',schiff:'schiffeBauen'}[x.art],
    {key:x.key,...(x.art==='schiff'?{menge:x.n}:{})});
  if (x.art==='bau') b._bauGestartet.add(pk);
  melde(`Mission ${x.name}: ${r?.ok?'gestartet':r?.grund || 'Bestätigung offen'}`);
  return true;
}
module.exports={katalog,pruefe,planen,vorbereiten,tick,rollen};
