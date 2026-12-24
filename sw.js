"use strict";
const CACHE = "kr-job-radar-public-v7";
const ROOT = new URL("./", self.location.href);
const ASSETS = ["./", "index.html", "style.css", "app.js", "degree_filters.js", "military_filter.js", "job_filter.js", "match.js", "alerts.js", "updates.js", "insights.js", "install.js", "dashboard_passkey.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "icons/icon-maskable.png", "icons/apple-touch-icon.png", "data/jobs.js"];
// The word index is large, so it is kept only after a visitor has used the matching.
const URLS = new Set([...ASSETS, "data/match.json"].map(path => new URL(path, ROOT).href));
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("kr-job-radar-public-") && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  // Cache only this app's public assets. Never intercept decrypted pages,
  // encrypted snapshots, API requests, CVs or credentials.
  if (event.request.method !== "GET" || !URLS.has(event.request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request, {cache: "no-cache"});
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      throw error;
    }
  })());
});
