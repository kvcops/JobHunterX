// Views loaded on first visit: their modules (and the libraries they use) stay out of the start-up download.
import { html, useEffect, useState } from '../lib/preact.js';
import { Button, Icon } from './ui.js';

/** A component whose module is fetched once, when it is first shown (or earlier through `.preload()`).
 *  Until then it shows `waiting()`, or a page-shaped skeleton under `title`. */
export function lazyView(load, name, title, waiting = null) {
  let mod = null;
  let pending = null;
  const get = () => (pending = pending || load().then((m) => { mod = m; }, (e) => { pending = null; throw e; }));
  function LazyView(props) {
    const [, force] = useState(0);
    const [err, setErr] = useState('');
    useEffect(() => {
      if (mod) return undefined;
      let live = true;
      get().then(() => live && force((x) => x + 1)).catch((e) => live && setErr(e && e.message ? e.message : String(e)));
      return () => { live = false; };
    }, []);
    if (mod) { const V = mod[name]; return html`<${V} ...${props} />`; }
    if (waiting && !err) return waiting();
    return html`<div class="view view-loading" aria-busy=${err ? 'false' : 'true'}>
      <div class="page-head"><div class="page-head-text"><h1>${title}</h1></div></div>
      ${err ? html`<div class="error-box" role="alert"><${Icon} name="alert" /><div class="grow">Could not load this page: ${err}</div>
        <${Button} size="sm" icon="refresh" onClick=${() => window.location.reload()}>Reload</${Button}></div>`
        : html`<div class="page-skeleton" aria-hidden="true"><div class="skeleton-card"><div class="sk-block" style=${{ width: '40%' }}></div>
          <div class="sk-block" style=${{ width: '86%' }}></div><div class="sk-block" style=${{ width: '64%' }}></div></div>
          <div class="skeleton-card"><div class="sk-block" style=${{ width: '30%' }}></div><div class="sk-block" style=${{ width: '74%' }}></div></div></div>
          <span class="sr-only" role="status">Loading ${title}</span>`}
    </div>`;
  }
  LazyView.preload = () => { get().catch(() => { /* tried again when the page opens */ }); };
  return LazyView;
}
