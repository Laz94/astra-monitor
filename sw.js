// Спершу мережа (щоб оновлення приходили одразу), без інтернету — збережена копія.
const C='astra-1',F=['./','manifest.webmanifest','icon-192.png','icon-512.png','qr.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 e.respondWith((async()=>{const c=await caches.open(C);try{const r=await fetch(e.request,{signal:AbortSignal.timeout(4000)});if(r.ok)c.put(e.request,r.clone());return r}catch{return(await c.match(e.request,{ignoreSearch:true}))||(await c.match('./'))}})())});
