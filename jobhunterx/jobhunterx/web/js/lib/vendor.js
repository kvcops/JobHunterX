// Loads third-party ES modules. Preact, hooks and htm (7 KB gzipped) come from /vendor: connecting to another host costs
// more than the download, and a slow CDN would hold up the whole page. three.js (much larger, only for the 3D office)
// comes from a free, key-less CDN when that helps, and ALWAYS falls back to the vendored copy.
//
// Order for three.js: on this computer (localhost / desktop app) the local copy is fastest, so it is used directly.
// On a server: jsDelivr (+esm builds) -> esm.sh (runs on Cloudflare's network) -> local /vendor.
// Every file of one library set comes from the SAME source, so there is only ever one Preact (two copies break hooks).
// Versions are pinned to the vendored ones (web/vendor/VERSIONS.txt). Override per browser:
//   localStorage.setItem('jhx-cdn', 'off' | 'jsdelivr' | 'esmsh')
// The server can switch CDNs off for everyone with ASSET_CDN=off (the CSP then blocks them and the local copy loads).

const PREACT = '10.29.8';
const HTM = '3.1.1';
const THREE = '0.169.0';

export const SOURCES = {
  jsdelivr: {
    preact: `https://cdn.jsdelivr.net/npm/preact@${PREACT}/+esm`,
    hooks: `https://cdn.jsdelivr.net/npm/preact@${PREACT}/hooks/+esm`,
    htm: `https://cdn.jsdelivr.net/npm/htm@${HTM}/+esm`,
  },
  esmsh: {
    preact: `https://esm.sh/preact@${PREACT}`,
    hooks: `https://esm.sh/preact@${PREACT}/hooks`,
    htm: `https://esm.sh/htm@${HTM}`,
  },
  local: {
    preact: new URL('../../vendor/preact.module.js', import.meta.url).href,
    hooks: new URL('../../vendor/hooks.module.js', import.meta.url).href,
    htm: new URL('../../vendor/htm.module.js', import.meta.url).href,
  },
};

const THREE_ADDONS = {
  GLTFLoader: 'loaders/GLTFLoader.js',
  SkeletonUtils: 'utils/SkeletonUtils.js',
  RoomEnvironment: 'environments/RoomEnvironment.js',
  RoundedBoxGeometry: 'geometries/RoundedBoxGeometry.js',
  BufferGeometryUtils: 'utils/BufferGeometryUtils.js',
};
const THREE_LOCAL_ADDONS = {
  GLTFLoader: 'GLTFLoader.js',
  SkeletonUtils: 'SkeletonUtils.js',
  RoomEnvironment: 'environments/RoomEnvironment.js',
  RoundedBoxGeometry: 'geometries/RoundedBoxGeometry.js',
  BufferGeometryUtils: 'BufferGeometryUtils.js',
};

const TIMEOUT_MS = 4000;
const KEY = 'jhx-cdn';

function pref() {
  try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
}

function isLocalHost() {
  const h = location.hostname;
  return location.protocol === 'file:' || h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1'
    || h.endsWith('.localhost') || !!window.__TAURI__ || !!window.jhxDesktop;
}

/** Source names to try, in order. The local copy is always last. */
export function order() {
  const p = pref();
  if (p === 'off' || p === 'local') return ['local'];
  if (p === 'jsdelivr' || p === 'esmsh') return [p, 'local'];
  if (isLocalHost() || navigator.onLine === false) return ['local'];
  let last = '';
  try { last = sessionStorage.getItem(KEY + '-ok') || ''; } catch { /* ignore */ }
  const cdns = ['jsdelivr', 'esmsh'];
  if (last && cdns.includes(last)) cdns.sort((a, b) => (a === last ? -1 : b === last ? 1 : 0));
  return [...cdns, 'local'];
}

function withTimeout(promise, ms) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); })])
    .finally(() => clearTimeout(t));
}

/** Import a set of modules ({name: url}) all from one source; returns {source, mods}. Never throws for the local set. */
export async function importSet(build, names = order()) {
  let lastErr;
  for (const name of names) {
    const urls = build(name);
    try {
      const entries = Object.entries(urls);
      const mods = await (name === 'local'
        ? Promise.all(entries.map(([, u]) => import(u)))
        : withTimeout(Promise.all(entries.map(([, u]) => import(u))), TIMEOUT_MS));
      if (name !== 'local') { try { sessionStorage.setItem(KEY + '-ok', name); } catch { /* ignore */ } }
      return { source: name, mods: Object.fromEntries(entries.map(([k], i) => [k, mods[i]])) };
    } catch (err) {
      lastErr = err;
      if (name !== 'local') console.info(`[jhx] ${name} CDN unavailable (${err && err.message}); trying the next source`);
    }
  }
  throw lastErr;
}

/** Preact + hooks + htm from one source: the local copy, unless this browser was told to use a CDN. */
export function loadPreact() {
  return importSet((name) => SOURCES[name], pref() ? order() : ['local']);
}

/** three.js core + the add-ons the 3D office uses, from one source (only loaded when that view opens). */
export function loadThree() {
  return importSet((name) => {
    if (name === 'local') {
      const base = new URL('../../vendor/', import.meta.url).href;
      return { THREE: base + 'three.module.min.js',
        ...Object.fromEntries(Object.entries(THREE_LOCAL_ADDONS).map(([k, p]) => [k, base + 'three-addons/' + p])) };
    }
    if (name === 'jsdelivr') {
      const b = `https://cdn.jsdelivr.net/npm/three@${THREE}`;
      return { THREE: `${b}/+esm`,
        ...Object.fromEntries(Object.entries(THREE_ADDONS).map(([k, p]) => [k, `${b}/examples/jsm/${p}/+esm`])) };
    }
    const b = `https://esm.sh/three@${THREE}`;
    return { THREE: b,
      ...Object.fromEntries(Object.entries(THREE_ADDONS).map(([k, p]) => [k, `${b}/examples/jsm/${p}`])) };
  });
}
