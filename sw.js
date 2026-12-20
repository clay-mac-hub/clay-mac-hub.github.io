// sw.js — makes the app always use the newest published files.
//
// Phones keep copies of the app's files and may reuse them for a while
// (GitHub allows 10 minutes; home-screen apps sometimes keep them longer),
// so after an update a phone could still run the old version. This "service
// worker" sits between the app and the internet: for the app's own files it
// always asks GitHub whether there's a newer copy first. Unchanged files
// only cost a tiny "still the same" answer. With no signal, the phone's
// saved copy is used instead.
//
// It doesn't touch ESPN or other sites' data; the app handles those itself.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request.url, { cache: "no-cache" })   // "is there a newer copy?"
      .catch(() => fetch(request)));            // no signal: use the saved copy
});
