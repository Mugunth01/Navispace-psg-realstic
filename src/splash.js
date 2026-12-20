// The loading screen drawn by index.html: TEFNO Tech, NaviSpace and "Loading hospital map" from the first paint.
// Once the 3D map is on screen ('navispace:ready', from Scene's ReadySignal) it fades out while the camera sweeps
// down onto the campus. It is only up while the app loads.
const el = typeof document !== 'undefined' ? document.getElementById('splash') : null;
const MIN_MS = 900;      // since the page started: long enough to read the names
const MAX_MS = 20000;    // never keep a visitor behind it
let closing = false;

// The text stays "Loading hospital map"; text is only passed for a real problem (a slow or failed load).
export function splashStage(text) {
  if (!el || closing || !text) return;
  const t = el.querySelector('#splash-text');
  if (t) t.textContent = text;
}

export function closeSplash({ failed = false } = {}) {
  if (!el || closing) return;
  closing = true;
  if (failed) { window.__navispaceSplashOpen = false; el.remove(); return; }
  const wait = Math.max(0, MIN_MS - performance.now());
  window.setTimeout(() => {
    el.classList.add('out');
    el.setAttribute('aria-hidden', 'true');
    window.__navispaceSplashOpen = false;
    window.dispatchEvent(new Event('navispace:splash-exit'));
    window.setTimeout(() => el.remove(), 500);
  }, wait);
}

if (el) {
  window.__navispaceSplashOpen = true;
  window.addEventListener('navispace:ready', () => closeSplash(), { once: true });
  window.setTimeout(() => closeSplash(), MAX_MS);
}
