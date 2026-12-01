/* Service worker de CERO HEALTH.
   1) Application installable : garde l'enveloppe de l'application (page d'accueil, scripts et styles versionnés, icônes) pour un démarrage rapide
      et une page claire hors connexion.
   2) Notifications Web Push de la messagerie : n'affiche que l'expéditeur (jamais le texte d'un message) et ne dit rien si l'application est sous les yeux.
   RÈGLE DE SÉCURITÉ : aucune réponse de l'API (données de santé, finances) n'est JAMAIS mise en cache ici. Seuls les fichiers statiques de l'application le sont. */
// __BUILD_ID__ est remplacé à chaque `pnpm build` : le fichier change à chaque déploiement, ce qui déclenche la détection de nouvelle version.
const VERSION = 'cero-health-__BUILD_ID__';
const SHELL = VERSION + '-shell';
const ASSETS = VERSION + '-assets';
const at = (path) => new URL(path, self.registration.scope).toString();
const PRECACHE = ['offline.html', 'icons/icon-192.png', 'icons/icon-512.png', 'favicon.png', 'manifest.webmanifest'];

self.addEventListener('install', (event) => {
  // La nouvelle version s'applique tout de suite : les fichiers de l'ancienne version disparaissent du serveur a chaque deploiement.
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE.map(at))).catch(() => undefined));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL, ASSETS];
    for (const k of await caches.keys()) if (k.startsWith('cero-health-') && !keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting();
});

const isStatic = (url) => /\/assets\//.test(url.pathname) || /\.(?:png|svg|jpg|jpeg|webp|ico|woff2?|webmanifest)$/.test(url.pathname);

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                 // l'API est sur un autre domaine : jamais interceptée
  if (/^\/(api|oauth|auth\/token)/.test(url.pathname)) return;     // garde-fou si une API est servie sur la même origine

  if (req.mode === 'navigate') {
    // Pages : toujours le réseau d'abord (version à jour) ; hors connexion, l'enveloppe gardée puis la page claire.
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res.ok) (await caches.open(SHELL)).put(at('./'), res.clone());
        return res;
      } catch (e) {
        return (await caches.match(at('./'))) || (await caches.match(at('offline.html'))) || Response.error();
      }
    })());
    return;
  }

  if (isStatic(url)) {
    // Fichiers versionnés (/assets/…) : le cache d'abord ; autres fichiers statiques : cache puis mise à jour en arrière-plan.
    const hashed = /\/assets\//.test(url.pathname);
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS);
      const hit = await cache.match(req);
      const refresh = fetch(req).then((res) => {
        const ct = res.headers.get('content-type') || '';
        // Un fichier introuvable ne doit jamais etre garde ni servi comme du code : une page HTML a la place d'un script ou d'un style est refusee.
        if (hashed && ct.includes('text/html')) return Response.error();
        if (res.ok && res.type === 'basic' && !ct.includes('text/html')) cache.put(req, res.clone());
        return res;
      });
      const poisoned = hit && hashed && (hit.headers.get('content-type') || '').includes('text/html');
      if (poisoned) await cache.delete(req);
      if (hit && !poisoned) { if (!hashed) refresh.catch(() => undefined); return hit; }
      return refresh;
    })());
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(data.title || 'Nouveau message', {
      body: data.body || '',
      tag: 'chat-' + (data.conversation_id == null ? 'x' : data.conversation_id),
      renotify: true,
      data: { conversationId: data.conversation_id == null ? null : String(data.conversation_id) },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.conversationId;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.length > 0) {
      await windows[0].focus();
      windows[0].postMessage({ type: 'chat-open', conversationId: id });
    } else {
      await self.clients.openWindow(id ? '/#chat=' + id : '/');
    }
  })());
});
