'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {X509Certificate}=require('node:crypto');
const {laden}=require('../lib/heimnetz');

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
});
