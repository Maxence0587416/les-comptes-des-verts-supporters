const CACHE = 'verts-supporter-v517-logo-usbco-20261225';

const APP_FILES = [
  './',
  './index.html',
  './app.js',
  './app.js?v=517-final-20261225',
  './style.css',
  './style.css?v=517-final-20261225',
  './config.js',
  './manifest.json',
  './assets/fond-chaudron.webp',
  './logos-transparents/asset-logo-asse.png',
  './assets/ambiance-apres.webp',
  './logos-transparents/asset-logo-ligue2-transparent.png',
  './assets/kop-sud-anniversaire.webp',
  './logos-transparents/Logo-Annecy-foot.png',
  './logos-transparents/LogoASSE.png',
  './logos-transparents/Nantes-Logo.png',
  './logos-transparents/Red-Star-FC-logo.png',
  './logos-transparents/Stade-de-Reims-logo.png',
  './logos-transparents/clermont-foot.png',
  './logos-transparents/dijon-logo.png',
  './logos-transparents/fc-metz-logo.png',
  './logos-transparents/guingamp-logo.png',
  './logos-transparents/logo-Dunkerque.png',
  './logos-transparents/logo-as-nancy.png',
  './logos-transparents/logo-boulogne.png',
  './logos-transparents/logo-grenoble.png',
  './logos-transparents/logo-montpelier.png',
  './logos-transparents/logo-pau.png',
  './logos-transparents/logo-stade-lavallois.png',
  './logos-transparents/rodez-logo.png',
  './logos-transparents/sochaux-logo.png',
  './logos-transparents/villefranche-beaujolais.png',
  './logos-transparents/asset-logo-boulogne.png',
  './logos-transparents/asset-logo-dunkerque.png',
  './logos-transparents/coupe-de-france.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(APP_FILES.map(path => new Request(path, { cache: "reload" }))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key.startsWith('verts-supporter-') && key !== CACHE)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Ne jamais mettre en cache les données Supabase.
  if (url.hostname.endsWith('.supabase.co')) {
    return;
  }

  // Ne gérer que les fichiers de notre application.
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;

      return fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE).then(cache => cache.put(request, copy))
          );
        }
        return response;
      });
    })
  );
});

// NOTIFICATIONS PUSH — CODE CONSERVÉ

self.addEventListener('push', event => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {}

  const title = data.title || 'Les Comptes des Verts';

  const options = {
    body: data.body || '',
    icon: './icon-512.png',
    badge: './icon-512.png',
    data: {
      url: data.url || './'
    },
    tag: data.tag || 'les-comptes-des-verts'
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();

  const url = event.notification.data?.url || './';

  event.waitUntil(
    clients.openWindow(url)
  );
});
