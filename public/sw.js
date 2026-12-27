'use strict';
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  if (e.request.mode==='navigate') e.respondWith(fetch(e.request).catch(()=>new Response(
    '<meta charset="utf-8"><title>Nebula</title><h2>Server nicht erreichbar</h2><a href="/">Erneut verbinden</a>',
    {headers:{'Content-Type':'text/html;charset=utf-8'}})));
});
self.addEventListener('push',e=>{
  const d=e.data.json();
  e.waitUntil(self.registration.showNotification('NEBULA-KOMMANDO',{body:d.text,icon:'/nebula-192.png',data:d.art}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(self.clients.openWindow(e.notification.data==='alarm'?'/#schutz':'/#meldungen'));
});
