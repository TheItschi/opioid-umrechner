// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Icsezer Consulting
// Cache-first, offline-fähig. VERSION bei jeder Änderung an Daten/Code erhöhen.
const VERSION = 'v0.5.3';
const ASSETS = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'src/dataset.js', 'src/calc.js', 'src/keys.js', 'data/demo.json',
  'fonts/ahn-400.woff2', 'fonts/ahn-600.woff2', 'fonts/ahn-800.woff2',
  'img/hero.webp',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
      // cache: 'reload' umgeht den HTTP-Cache (GitHub Pages: max-age=600), sonst landen alte Dateien im neuen Cache
      .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
