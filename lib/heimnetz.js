'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const https=require('node:https');
const forge=require('node-forge');
const {pki}=forge;
const privat=ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(ip);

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
    {name:'subjectAltName',altNames:ips.map(ip=>({type:7,ip}))}]);
  z.sign(wurzel.privateKey,forge.md.sha256.create());
  // Nur der Serverschlüssel bleibt erhalten. Der CA-Schlüssel wird nie gespeichert.
  return {ca:pki.certificateToPem(ca),cert:pki.certificateToPem(z),key:pki.privateKeyToPem(server.privateKey)};
}

function laden(dir,ips) {
  const datei=path.join(dir,'heimnetz.json');
  if (fs.existsSync(datei)) {
    const d=JSON.parse(fs.readFileSync(datei,'utf8'));
    const z=new crypto.X509Certificate(d.cert);
    if (Date.parse(z.validTo)>Date.now() && ips.every(ip=>z.checkIP(ip))) return d;
  }
  const d=erstellen(ips);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(datei+'.tmp',JSON.stringify(d),{mode:0o600});
  fs.renameSync(datei+'.tmp',datei);
  return d;
}

function starten(host,handler,log) {
  const ips=Object.values(os.networkInterfaces()).flat().map(i=>i.address)
    .filter(ip=>privat(ip) && (host==='0.0.0.0' || host===ip));
  if (!ips.length) return;
  const dir=path.join(process.pkg?path.dirname(process.execPath):path.join(__dirname,'..'),'daten');
  const d=laden(dir,ips);
  const ca=new crypto.X509Certificate(d.ca);
  const tls=https.createServer({key:d.key,cert:d.cert,minVersion:'TLSv1.2'},(req,res)=>{
    if (!privat(req.socket.localAddress) || !privat(req.socket.remoteAddress)) {
      res.writeHead(403);return res.end();
    }
    handler(req,res);
  });
  tls.on('error',e=>log.fehler('Heimnetz-HTTPS: '+e.code));
  tls.listen(8788,host,()=>log.info('Heimnetz-HTTPS auf Port 8788 · CA SHA-256: '+ca.fingerprint256));
  return {tls,ca};
}
module.exports={starten,laden};
