/**
 * Self-destroying service worker for /studio-sw.js.
 *
 * Browsers that previously ran Nuxt Studio (or @nuxt/content preview)
 * on this origin keep a registered service worker that re-requests
 * /studio-sw.js forever. Serving this script makes the next check
 * succeed, then the worker immediately unregisters itself and reloads
 * any open tabs it controlled.
 */
const SELF_DESTROY = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    self.registration.unregister()
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((clients) => clients.forEach((client) => client.navigate(client.url)))
  );
});
`;

export function loader() {
  return new Response(SELF_DESTROY, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
