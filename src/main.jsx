import React from 'react';
import { createRoot } from 'react-dom/client';
import { boot } from './data/api/index.js';
import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './style.css';
import './cinematic.css';
import { CINEMATIC } from './three/realistic/look.js';
import { closeSplash } from './splash.js';

if (CINEMATIC) document.body.classList.add('cine');      // the game-style HUD (cinematic.css)

// 1. Load the hospital layout and install it (data/floors.js) before the first render.
// 2. Map labels are painted into canvas textures once, so wait (briefly) for the font.
// A new release (service worker) that finishes installing while the loading screen is still up is used straight
// away with one reload; once the map is open, this visit keeps running on the files it started with.
if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !window.__navispaceSplashOpen) return;
    reloaded = true; window.location.reload();
  });
}
const root = createRoot(document.getElementById('root'));
const fontReady = document.fonts?.load ? document.fonts.load("600 13px 'Inter Variable'").catch(() => {}) : Promise.resolve();
// The app code downloads in parallel with the data; nothing in it reads the
// layout until it renders, so the order of evaluation does not matter.
const data = boot();
Promise.all([data, import('./App.jsx'), Promise.race([fontReady, new Promise((r) => setTimeout(r, 1200))])])
  .then(([, { default: App }]) => { root.render(<App />); })   // the map closes the loading screen when it is on screen
  .catch((e) => {
    console.error(e);
    closeSplash({ failed: true });
    document.getElementById('root').innerHTML = '<p style="padding:24px;font-family:sans-serif">Could not load the hospital map. Please refresh.</p>';
  });

// A trackpad pinch over the header or tabs must not zoom the whole page (it cut off the left edge and left a
// gap under the tabs); the map handles its own zoom.
window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault());
