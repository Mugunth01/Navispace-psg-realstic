// The loading screen drawn by index.html: it shows from the first paint, follows the real loading stages, and
// once the 3D map is on screen ('navispace:ready', from Scene's ReadySignal) closes into its destination pin
// while the camera sweeps down onto the campus. It is only up while the app loads.
const el = typeof document !== 'undefined' ? document.getElementById('splash') : null;
const MIN_MS = 1300;     // since the page started: long enough for the route to reach the pin
const MAX_MS = 20000;    // never keep a visitor behind it
let closing = false;

export function splashStage(text, frac) {
  if (!el || closing) return;
  const t = el.querySelector('#splash-text'), bar = el.querySelector('#splash-bar');
  if (t && text) t.textContent = text;
  if (bar && frac != null) bar.style.transform = `scaleX(${Math.max(0.05, Math.min(1, frac))})`;
}

export function closeSplash({ failed = false } = {}) {
  if (!el || closing) return;
  closing = true;
  if (failed) { window.__navispaceSplashOpen = false; el.remove(); return; }
  splashStage('Ready', 1);
  const wait = Math.max(0, MIN_MS - performance.now());
  window.setTimeout(() => {
    const pin = el.querySelector('.sp-pin');
    const r = pin?.getBoundingClientRect();
    const x = r && r.width ? r.left + r.width / 2 : window.innerWidth / 2, y = r && r.height ? r.top + r.height * 0.45 : window.innerHeight / 2;
    el.style.setProperty('--ix', `${x}px`);
    el.style.setProperty('--iy', `${y}px`);
    // start the circle just round the far corner, so the whole close is seen
    el.style.setProperty('--ir', `${Math.ceil(Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)))}px`);
    void el.offsetWidth;                                  // the centre and size are in place before the circle closes on the pin
    el.classList.add('out');
    el.setAttribute('aria-hidden', 'true');
    window.__navispaceSplashOpen = false;
    window.dispatchEvent(new Event('navispace:splash-exit'));
    window.setTimeout(() => el.remove(), 900);
  }, wait);
}

if (el) {
  window.__navispaceSplashOpen = true;
  window.addEventListener('navispace:ready', () => closeSplash(), { once: true });
  window.setTimeout(() => closeSplash(), MAX_MS);
}
