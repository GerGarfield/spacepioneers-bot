'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const https=require('node:https');
const qr=require('qrcode');
const forge=require('node-forge');
const {pki}=forge;
const privat=ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ip);

function namen() {
  const name=os.hostname().split('.')[0].toLowerCase();
  return ['localhost',...(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) && name!=='localhost'?[name,name+'.local']:[])];
}
function adressen(host) {
  return [...new Set(Object.values(os.networkInterfaces()).flat().map(i=>i.address)
    .filter(ip=>privat(ip) && (host==='0.0.0.0' || host===ip)))];
}
function erstellen(ips) {
  const paar=()=>pki.rsa.generateKeyPair({bits:2048,e:65537});
  const wurzel=paar(), server=paar();
  function zertifikat(name,paar) {
    const z=pki.createCertificate();
    z.publicKey=paar.publicKey;
    z.serialNumber='01'+crypto.randomBytes(16).toString('hex');
    z.validity.notBefore=new Date(Date.now()-300000);
    z.validity.notAfter=new Date(Date.now()+730*86400000);
    z.setSubject([{name:'commonName',value:name}]);
    return z;
  }
  const ca=zertifikat('Nebula Heimnetz '+crypto.randomBytes(4).toString('hex'),wurzel);
  ca.setIssuer(ca.subject.attributes);
  ca.setExtensions([{name:'basicConstraints',critical:true,cA:true,pathLenConstraint:0},
    {name:'keyUsage',critical:true,keyCertSign:true,cRLSign:true},{name:'subjectKeyIdentifier'}]);
  ca.sign(wurzel.privateKey,forge.md.sha256.create());
  const z=zertifikat('Nebula Kommando',server);
  z.setIssuer(ca.subject.attributes);
  z.setExtensions([{name:'basicConstraints',critical:true,cA:false},
    {name:'keyUsage',critical:true,digitalSignature:true,keyEncipherment:true},
    {name:'extKeyUsage',serverAuth:true},{name:'subjectKeyIdentifier'},
    {name:'authorityKeyIdentifier',keyIdentifier:ca.generateSubjectKeyIdentifier().getBytes()},
    {name:'subjectAltName',altNames:[...ips.map(ip=>({type:7,ip})),...namen().map(value=>({type:2,value}))]}]);
  z.sign(wurzel.privateKey,forge.md.sha256.create());
  // Nur der Serverschlüssel bleibt erhalten. Der CA-Schlüssel wird nie gespeichert.
  return {ca:pki.certificateToPem(ca),cert:pki.certificateToPem(z),key:pki.privateKeyToPem(server.privateKey)};
}

function schreiben(datei,daten) {
  fs.writeFileSync(datei+'.tmp',daten,{mode:0o600});
  fs.renameSync(datei+'.tmp',datei);
}
function laden(dir,ips,erneuern=false) {
  const datei=path.join(dir,'heimnetz.json');
  let d;
  if (!erneuern && fs.existsSync(datei)) {
    d=JSON.parse(fs.readFileSync(datei,'utf8'));
    const z=new crypto.X509Certificate(d.cert);
    if (Date.parse(z.validTo)<=Date.now()) d=null;
  }
  if (!d) {
    d=erstellen(ips);
    fs.mkdirSync(dir,{recursive:true});
    schreiben(datei,JSON.stringify(d));
  }
  const exportPfad=path.join(dir,'nebula-heimnetz.crt');
  const der=new crypto.X509Certificate(d.ca).raw;
  if (!fs.existsSync(exportPfad) || !fs.readFileSync(exportPfad).equals(der)) schreiben(exportPfad,der);
  return d;
}

function starten(host,handler,log,dir=path.join(process.pkg?path.dirname(process.execPath):path.join(__dirname,'..'),'daten'),port=8788) {
  const ips=adressen(host);
  if (!ips.length) return;
  const datei=path.join(dir,'https.json');
  let d=laden(dir,ips), tls, fehler='',wechsel=false;
  let soll=!fs.existsSync(datei) || JSON.parse(fs.readFileSync(datei,'utf8')).aktiv===true;
  const ca=()=>new crypto.X509Certificate(d.ca);
  function einschalten() {
    return new Promise((resolve,reject)=>{
      const s=https.createServer({key:d.key,cert:d.cert,minVersion:'TLSv1.2'},(req,res)=>{
        if (tls!==s || !privat(req.socket.localAddress) || !privat(req.socket.remoteAddress)) {
          res.writeHead(403);return res.end();
        }
        handler(req,res);
      });
      s.on('error',e=>{
        fehler='HTTPS-Port nicht verfügbar: '+e.code;
        log.fehler(fehler);
        reject(e);
      });
      s.listen(port,host,()=>{
        tls=s;fehler='';
        log.info('Heimnetz-HTTPS auf Port '+s.address().port);
        resolve();
      });
    });
  }
  function aus() {
    const alt=tls;
    tls=null;
    alt?.close();
    alt?.closeIdleConnections?.();
  }
  function status(lokal) {
    const cert=new crypto.X509Certificate(d.cert);
    const netz=adressen(host).filter(ip=>!ip.startsWith('127.'));
    if (netz.includes(lokal)) netz.unshift(...netz.splice(netz.indexOf(lokal),1));
    const rechner=netz.length?namen().slice(1):[];
    const ziele=[...netz,...rechner].map(name=>({name,gueltig:!!(privat(name)?cert.checkIP(name):cert.checkHost(name))}));
    return {aktiv:!!tls?.listening,soll,fehler,ziele,fingerabdruck:ca().fingerprint256,ablauf:Date.parse(cert.validTo)};
  }
  async function setzen(b) {
    if (wechsel) throw Error('Änderung läuft bereits.');
    wechsel=true;
    try {
      if (b.erneuern===true) {
        if (b.fingerabdruck!==ca().fingerprint256) throw Error('Zertifikat geändert, bitte Seite neu laden.');
        d=laden(dir,adressen(host),true);
        tls?.setSecureContext({key:d.key,cert:d.cert,minVersion:'TLSv1.2'});
        log.info('Neues Heimnetz-Zertifikat · CA SHA-256: '+ca().fingerprint256);
        return;
      }
      if (typeof b.aktiv!=='boolean') throw Error('HTTPS-Auswahl fehlt.');
      if (b.aktiv && !tls?.listening) await einschalten();
      try {schreiben(datei,JSON.stringify({aktiv:b.aktiv}));}
      catch {if (!soll) aus();throw Error('Einstellung konnte nicht gespeichert werden.');}
      soll=b.aktiv;
      if (!soll) {aus();fehler='';}
    } finally {wechsel=false;}
  }
  log.info('Zertifikat: daten/nebula-heimnetz.crt · CA SHA-256: '+ca().fingerprint256);
  const bereit=soll?einschalten().catch(()=>{}):Promise.resolve();
  return {bereit,setzen,status,aus,get ca(){return ca();},get tls(){return tls;}};
}

async function qrCode(ziel) {
  return qr.toString(ziel,{type:'svg',margin:4,width:256,errorCorrectionLevel:'M'});
}
module.exports={starten,laden,qrCode,namen};
