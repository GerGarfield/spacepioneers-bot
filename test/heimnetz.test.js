'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {X509Certificate}=require('node:crypto');
const {laden,starten,namen,qrCode}=require('../lib/heimnetz');

test('Heimnetz: Zertifikat bleibt beim Neustart gültig, nur der Serverschlüssel liegt auf der Platte',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nebula-tls-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ips=['127.0.0.1','192.168.1.10'];
  const d=laden(dir,ips), ca=new X509Certificate(d.ca), cert=new X509Certificate(d.cert);
  assert.ok(ca.ca && !cert.ca && cert.verify(ca.publicKey));
  for (const ip of ips) assert.equal(cert.checkIP(ip),ip);
  assert.equal(cert.checkIP('192.168.1.11'),undefined);
  assert.deepEqual(laden(dir,ips.reverse()),d);
  assert.deepEqual(Object.keys(d).sort(),['ca','cert','key']);
  const key=require('node:crypto').createPrivateKey(d.key);
  assert.ok(cert.checkPrivateKey(key) && !ca.checkPrivateKey(key));
  assert.deepEqual(fs.readFileSync(path.join(dir,'nebula-heimnetz.crt')),ca.raw);
  for (const host of namen()) assert.equal(cert.checkHost(host),host);
  fs.unlinkSync(path.join(dir,'nebula-heimnetz.crt'));
  assert.equal(laden(dir,['192.168.1.11']).ca,d.ca);
  assert.deepEqual(fs.readFileSync(path.join(dir,'nebula-heimnetz.crt')),ca.raw);
});

test('Heimnetz: echter TLS-Handshake, Abschalten über HTTPS, Neustart und Erneuerung',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nebula-tls-'));
  const log={info(){},fehler(){}};
  const start=()=>starten('127.0.0.1',async(req,res)=>{
    if (req.url==='/aus') await netz.setzen({aktiv:false});
    res.end('OK');
  },log,dir,0);
  let netz=start();
  t.after(()=>{netz.aus();fs.rmSync(dir,{recursive:true,force:true});});
  await netz.bereit;
  const ca=netz.ca;
  const abruf=(pfad,port=netz.tls.address().port)=>new Promise((resolve,reject)=>{
    require('node:https').get({host:'127.0.0.1',servername:'localhost',port,path:pfad,ca:netz.ca.toString(),agent:false},res=>{
      res.resume();res.on('end',()=>resolve(res.statusCode));
    }).on('error',reject);
  });
  const port=netz.tls.address().port;
  assert.equal(await abruf('/aus'),200);
  await assert.rejects(abruf('/',port),{code:'ECONNREFUSED'});
  netz=start();await netz.bereit;
  assert.equal(netz.status().aktiv,false);
  assert.ok(!JSON.stringify(netz.status()).includes('PRIVATE KEY'));
  await netz.setzen({aktiv:true});
  assert.equal(netz.ca.fingerprint256,ca.fingerprint256);
  assert.equal(await abruf('/'),200);
  await assert.rejects(netz.setzen({erneuern:true,fingerabdruck:'falsch'}));
  await netz.setzen({erneuern:true,fingerabdruck:ca.fingerprint256});
  assert.notEqual(netz.ca.fingerprint256,ca.fingerprint256);
  assert.equal(await abruf('/'),200);
  assert.match(await qrCode('https://localhost:8788/#ansicht'),/^<svg/);
});
