// App shell: lifecycle (boot → onboarding → app), navigation, theme, global overlays.
// Views read the store; actions mutate it.
import { html, render, useEffect, useLayoutEffect, useRef, useState } from './lib/preact.js';
import { useStore } from './state/store.js';
import { boot, navigate, setTheme, retryBoot, logout } from './actions.js';
import { initDesktopLinks } from './lib/desktop.js';
import { Icon, ConfirmDialog, Toasts, Button } from './components/ui.js';
import { DiscoverView } from './views/discover.js';
import { CompaniesView } from './views/companies.js';
import { ProfileView } from './views/profile.js';
import { DocumentsView } from './views/documents.js';
import { OnboardingView } from './views/onboarding.js';
import { SetupView } from './views/setup.js';
import { PeoplePicker, ProfileSwitcher } from './views/people.js';
import { TrackerView, BrowserView, InterventionsView, SettingsView } from './views/other.js';
import { UsersView } from './views/users.js';
import { AdminStart, AdminUsers } from './views/adminstart.js';
import { TodayView } from './views/today.js';

/** A view loaded on first visit (its module and the libraries it uses stay out of the start-up download).
 *  Shows a page-shaped skeleton until the module arrives; the module is fetched once and cached. */
function lazyView(load, name, title) {
  let mod = null;
  let pending = null;
  const get = () => (pending = pending || load().then((m) => { mod = m; return m; }));
  return function LazyView(props) {
    const [, force] = useState(0);
    const [err, setErr] = useState('');
    useEffect(() => {
      if (mod) return undefined;
      let live = true;
      get().then(() => live && force((x) => x + 1)).catch((e) => {
        pending = null;
        if (live) setErr(e && e.message ? e.message : String(e));
      });
      return () => { live = false; };
    }, []);
    if (mod) { const V = mod[name]; return html`<${V} ...${props} />`; }
    return html`<div class="view view-loading" aria-busy="true">
      <div class="page-head"><div class="page-head-text"><h1>${title}</h1></div></div>
      ${err ? html`<div class="error-box" role="alert"><${Icon} name="alert" /><div class="grow">Could not load this page: ${err}</div>
        <${Button} size="sm" icon="refresh" onClick=${() => window.location.reload()}>Reload</${Button}></div>`
        : html`<div class="page-skeleton" aria-hidden="true"><div class="skeleton-card"><div class="sk-block" style=${{ width: '40%' }}></div>
          <div class="sk-block" style=${{ width: '86%' }}></div><div class="sk-block" style=${{ width: '64%' }}></div></div>
          <div class="skeleton-card"><div class="sk-block" style=${{ width: '30%' }}></div><div class="sk-block" style=${{ width: '74%' }}></div></div></div>`}
      <span class="sr-only" role="status">Loading ${title}</span>
    </div>`;
  };
}
// Pages used now and then load on first visit.
const ReferralsView = lazyView(() => import('./views/referrals.js'), 'ReferralsView', 'Referrals');
const CoachView = lazyView(() => import('./views/coach.js'), 'CoachView', 'Proof of work');
const InterviewView = lazyView(() => import('./views/interview.js'), 'InterviewView', 'Interview prep');
const MarketView = lazyView(() => import('./views/market.js'), 'MarketView', 'Market insights');

// Ordered the way the work flows: who you are → what fits → what you send → where it stands.
// `tab`: shown in the phone tab bar (the rest sit behind "More").
const NAV_GROUPS = [
  { label: 'Workflow', items: [
    { page: 'today', label: 'Today', icon: 'bolt', tab: true },       // the daily home: what to do next
    { page: 'profile', label: 'Profile', icon: 'user', step: 1 },
    { page: 'discover', label: 'Discover', icon: 'search', step: 2, tab: true },
    { page: 'companies', label: 'Companies', icon: 'layers' },
    { page: 'referrals', label: 'Referrals', icon: 'users' },
    { page: 'documents', label: 'Documents', icon: 'doc', step: 3, tab: true },
    { page: 'tracker', label: 'Tracker', icon: 'board', step: 4, tab: true },
  ] },
  { label: 'Grow', items: [
    { page: 'coach', label: 'Proof of work', icon: 'spark' },
    { page: 'market', label: 'Market', icon: 'chart' },
  ] },
  { label: 'Automation', items: [
    { page: 'browser', label: 'Auto-apply', icon: 'globe' },
    { page: 'interventions', label: 'Interventions', icon: 'hand' },
  ] },
  { label: 'System', items: [{ page: 'settings', label: 'Settings', icon: 'gear' },
    { page: 'users', label: 'Users', icon: 'users', admin: true }] },   // prod mode, admin only
];
const VIEWS = {
  discover: DiscoverView, companies: CompaniesView, profile: ProfileView, documents: DocumentsView, tracker: TrackerView,
  browser: BrowserView, interventions: InterventionsView, settings: SettingsView, users: UsersView,
  today: TodayView, referrals: ReferralsView, coach: CoachView, interview: InterviewView, market: MarketView,
};

function Ambient() {
  return html`<div class="ambient" aria-hidden="true"><i></i><i></i><i></i></div>`;
}

function Splash() {
  return html`<div class="splash" role="status" aria-live="polite">
    <div class="splash-mark" aria-hidden="true"><span class="orb-wave"></span><span class="orb-wave w2"></span><span class="orb-wave w3"></span>
      <img class="splash-logo" src="/assets/logo.svg" alt="" width="72" height="72" /></div>
    <div class="splash-name">JobHunter<span class="serif">X</span></div>
    <div class="splash-line"><span></span></div>
    <span class="sr-only">Loading</span>
  </div>`;
}

function BootError() {
  const err = useStore((s) => s.app.error);
  return html`<div class="splash">
    <div class="empty-icon"><span class="empty-halo"></span><${Icon} name="alert" size=${26} /></div>
    <h2>Can't reach JobHunterX</h2>
    <p class="muted" style=${{ maxWidth: '420px', textAlign: 'center' }}>${err || 'The local server did not respond.'} Make sure it is running, then try again.</p>
    <${Button} variant="primary" icon="refresh" onClick=${retryBoot}>Try again</${Button}>
  </div>`;
}

function Sidebar() {
  const route = useStore((s) => s.route);
  const theme = useStore((s) => s.theme);
  const runActive = useStore((s) => !!(s.search.run && ['queued', 'running'].includes(s.search.run.status)));
  const ivCount = useStore((s) => s.interventions.items.length);
  const watchActive = useStore((s) => !!(s.watch.run && ['queued', 'running'].includes(s.watch.run.status)));
  const auth = useStore((s) => s.auth);
  const groups = useNavGroups();
  // One highlight that glides to the active item instead of jumping.
  const groupsRef = useRef();
  const [ind, setInd] = useState(null);
  const measure = () => {
    const el = groupsRef.current && groupsRef.current.querySelector('a.active');
    setInd(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
  };
  useLayoutEffect(measure, [route.page]);
  useEffect(() => {
    if (!window.ResizeObserver || !groupsRef.current) return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(groupsRef.current);
    return () => ro.disconnect();
  }, []);
  return html`<aside class="sidebar">
    <nav class="sidebar-card" aria-label="Main">
      <a class="brand" href="#/today" aria-label="JobHunterX home">
        <span class="brand-mark"><img src="/assets/logo.svg" alt="" width="34" height="34" /></span>
        <span class="brand-name">JobHunter<span class="serif">X</span></span>
      </a>
      <div class="nav-groups" ref=${groupsRef}>
        ${ind ? html`<span class="nav-ind" aria-hidden="true" style=${{ transform: `translate(${ind.x}px, ${ind.y}px)`, width: `${ind.w}px`, height: `${ind.h}px` }}></span>` : null}
        ${groups.map((g) => html`<div class="nav-group" key=${g.label}>
        <div class="nav-label nav-group-label" id=${`ng-${g.label}`}>${g.label}</div>
        <ul class="nav" aria-labelledby=${`ng-${g.label}`}>${g.items.map((n) => html`<li key=${n.page}><a href=${`#/${n.page}`} class=${route.page === n.page ? 'active' : ''}
          aria-current=${route.page === n.page ? 'page' : undefined} title=${n.label}>
          <${Icon} name=${n.icon} size=${18} /><span class="lbl">${n.label}</span>
          ${n.step ? html`<span class="nav-step" aria-hidden="true">${n.step}</span>` : null}
          ${n.page === 'discover' && runActive ? html`<span class="dot" aria-label="Search running"></span>` : null}
          ${n.page === 'companies' && watchActive ? html`<span class="dot" aria-label="Watchlist check running"></span>` : null}
          ${n.page === 'interventions' && ivCount ? html`<span class="nav-count">${ivCount}</span>` : null}</a></li>`)}</ul>
      </div>`)}</div>
      <div class="sidebar-foot">
        <${ProfileSwitcher} />
        ${auth.enabled && auth.user ? html`<button type="button" class="icon-btn theme-btn" title=${`Signed in as ${auth.user.username} — log out`}
          aria-label=${`Log out ${auth.user.username}`} onClick=${logout}><${Icon} name="logout" size=${17} /></button>` : null}
        <button type="button" class="icon-btn theme-btn" aria-label=${`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick=${() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          <${Icon} name=${theme === 'dark' ? 'sun' : 'moon'} size=${17} /></button>
      </div>
    </nav>
  </aside>`;
}

function useNavGroups() {
  const auth = useStore((s) => s.auth);
  const showAdmin = !!(auth.enabled && auth.user && auth.user.is_admin);
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => !n.admin || showAdmin) }));
}

/** Phones: a bottom tab bar with the daily pages, and "More" opening a sheet with every page, grouped and labelled. */
function TabBar() {
  const route = useStore((s) => s.route);
  const runActive = useStore((s) => !!(s.search.run && ['queued', 'running'].includes(s.search.run.status)));
  const ivCount = useStore((s) => s.interventions.items.length);
  const groups = useNavGroups();
  const [open, setOpen] = useState(false);
  const moreRef = useRef();
  const sheetRef = useRef();
  const tabs = groups.flatMap((g) => g.items).filter((n) => n.tab);
  const inMore = !tabs.some((n) => n.page === route.page);
  useEffect(() => { setOpen(false); }, [route.page]);
  useEffect(() => {
    if (!open) return undefined;
    const el = sheetRef.current;
    const first = el && (el.querySelector('a.active') || el.querySelector('a'));
    if (first) first.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); if (moreRef.current) moreRef.current.focus(); }
      if (e.key === 'Tab' && el) {
        const items = [...el.querySelectorAll('a[href], button:not([disabled])')];
        if (!items.length) return;
        const a = items[0];
        const b = items[items.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
        else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return html`<nav class="tabbar" aria-label="Main">
    <ul class="tabbar-list">
      ${tabs.map((n) => html`<li key=${n.page}><a href=${`#/${n.page}`} class=${`tabbar-item ${route.page === n.page ? 'active' : ''}`}
        aria-current=${route.page === n.page ? 'page' : undefined}>
        <${Icon} name=${n.icon} size=${20} /><span class="tabbar-lbl">${n.label}</span>
        ${n.page === 'discover' && runActive ? html`<span class="dot" aria-label="Search running"></span>` : null}</a></li>`)}
      <li><button type="button" ref=${moreRef} class=${`tabbar-item ${inMore || open ? 'active' : ''}`} aria-expanded=${open ? 'true' : 'false'}
        aria-controls="nav-sheet" onClick=${() => setOpen(!open)}>
        <${Icon} name=${open ? 'x' : 'menu'} size=${20} /><span class="tabbar-lbl">More</span>
        ${ivCount ? html`<span class="nav-count" aria-label=${`${ivCount} interventions waiting`}>${ivCount}</span>` : null}</button></li>
    </ul>
    ${open ? html`<div class="nav-sheet-backdrop" onClick=${() => setOpen(false)}></div>
      <div class="nav-sheet" id="nav-sheet" role="dialog" aria-modal="true" aria-label="All pages" ref=${sheetRef}>
        ${groups.map((g) => html`<div class="nav-sheet-group" key=${g.label}>
          <div class="nav-label" id=${`ns-${g.label}`}>${g.label}</div>
          <ul class="nav-sheet-list" aria-labelledby=${`ns-${g.label}`}>${g.items.map((n) => html`<li key=${n.page}>
            <a href=${`#/${n.page}`} class=${route.page === n.page ? 'active' : ''} aria-current=${route.page === n.page ? 'page' : undefined}
              onClick=${() => setOpen(false)}>
              <${Icon} name=${n.icon} size=${18} /><span>${n.label}</span>
              ${n.page === 'interventions' && ivCount ? html`<span class="nav-count">${ivCount}</span>` : null}</a></li>`)}</ul>
        </div>`)}
      </div>` : null}
  </nav>`;
}

/** Phones: the sidebar footer (profile switcher, theme, log out) is not in the bottom bar, so it lives up here. */
function MobileTop() {
  const theme = useStore((s) => s.theme);
  const auth = useStore((s) => s.auth);
  return html`<header class="mobile-top">
    <a class="brand" href="#/today" aria-label="JobHunterX home"><span class="brand-mark"><img src="/assets/logo.svg" alt="" width="28" height="28" /></span>
      <span class="brand-name">JobHunter<span class="serif">X</span></span></a>
    <div class="mt-actions">
      <${ProfileSwitcher} />
      <button type="button" class="icon-btn" aria-label=${`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick=${() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
        <${Icon} name=${theme === 'dark' ? 'sun' : 'moon'} size=${17} /></button>
      ${auth.enabled && auth.user ? html`<button type="button" class="icon-btn" aria-label=${`Log out ${auth.user.username}`} onClick=${logout}><${Icon} name="logout" size=${17} /></button>` : null}
    </div>
  </header>`;
}

function AppShell() {
  const route = useStore((s) => s.route);
  const activity = useStore((s) => s.activity[0]);
  const auth = useStore((s) => s.auth);
  const page = route.page === 'users' && !(auth.enabled && auth.user && auth.user.is_admin) ? 'today' : route.page;
  const View = VIEWS[page] || TodayView;
  return html`<div class="shell">
    <a class="skip-link" href="#main">Skip to content</a>
    <${Sidebar} />
    <main id="main" class="main" tabindex="-1">
      <${MobileTop} />
      <${View} key=${page + (page === 'interview' ? (route.jobId || '') : '')} jobId=${page === 'interview' ? route.jobId : undefined} />
    </main>
    <${TabBar} />
    ${activity ? html`<div class="activity-line" aria-live="polite" key=${activity.id}>${activity.message}</div>` : null}
  </div>`;
}

function Root() {
  const phase = useStore((s) => s.app.phase);
  const theme = useStore((s) => s.theme);
  const motion = useStore((s) => s.motion);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { document.documentElement.dataset.motion = motion; }, [motion]);
  return html`<${Ambient} />
    ${phase === 'booting' ? html`<${Splash} />` : phase === 'error' ? html`<${BootError} />` : phase === 'setup' ? html`<${SetupView} />` : phase === 'pick' ? html`<${PeoplePicker} />` : phase === 'admin' ? html`<${AdminStart} />` : phase === 'admin-users' ? html`<${AdminUsers} />` : phase === 'onboarding' ? html`<${OnboardingView} />` : html`<${AppShell} />`}
    <${ConfirmDialog} /><${Toasts} />`;
}

if (document.startViewTransition) document.documentElement.classList.add('vt');
render(html`<${Root} />`, document.getElementById('app'));
boot();
initDesktopLinks();
