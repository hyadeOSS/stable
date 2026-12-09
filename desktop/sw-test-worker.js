// Worker for desktop/sw-test.html: answers one made-up address, to prove the browser lets a service
// worker take over requests (a page-rewriting web proxy needs exactly that).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  if (new URL(event.request.url).pathname === "/desktop/sw-test-ping") {
    event.respondWith(new Response("pong from the service worker", { headers: { "content-type": "text/plain" } }));
  }
});
