/* ACE Quiz Arena service worker: makes the site installable and lets the app shell open offline.
   Quiz data, sign-in and payments always go to the network (never cached). */
const CACHE='ace-quiz-arena-v12';
const SHELL=['/','/index.html','/style.css','/app.js','/manifest.webmanifest','/assets/icons/icon-192.png','/assets/icons/icon-512.png','/assets/ace-academy-logo-light.png','/assets/ace-academy-logo.png','/assets/ace-academy-logo-dark.png','/assets/ace-quiz-arena-logo.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(SHELL.map(u=>c.add(u)))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const req=e.request,url=new URL(req.url);
  if(req.method==='GET'&&url.origin==='https://cdnjs.cloudflare.com'){
    // Math rendering (KaTeX) must keep working offline: cache the library files after first use.
    e.respondWith((async()=>{const c=await caches.open(CACHE),hit=await c.match(req);
      const net=fetch(req).then(r=>{if(r&&(r.ok||r.type==='opaque'))c.put(req,r.clone());return r;}).catch(()=>null);
      return hit||(await net)||new Response('',{status:504});})());
    return;
  }
  if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  e.respondWith((async()=>{
    try{
      const res=await fetch(req);
      if(res&&res.ok&&res.type==='basic'){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy));}
      return res;
    }catch(err){
      const hit=await caches.match(req,{ignoreSearch:true});
      if(hit)return hit;
      if(req.mode==='navigate'){const shell=await caches.match('/index.html')||await caches.match('/');if(shell)return shell;}
      return new Response('You are offline.',{status:503,headers:{'Content-Type':'text/plain'}});
    }
  })());
});
