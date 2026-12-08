// Discover: a split workspace. Left = search + results list. Right = the selected job, or mission control.
import { html, useState, useEffect } from '../../lib/preact.js';
import { useStore } from '../../state/store.js';
import { navigate } from '../../actions.js';
import { Icon, PageHead, usePhonePane } from '../../components/ui.js';
import { JobDetail } from '../jobdetail.js';
import { SearchBar } from './search_bar.js';
import { ACTIVE, RunStrip } from './run_status.js';
import { MissionControl } from './mission_control.js';
import { JobList } from './job_list.js';

export function DiscoverView() {
  const route = useStore((s) => s.route);
  const run = useStore((s) => s.search.run);
  const active = run && ACTIVE.has(run.status);
  const overview = () => navigate('#/discover');
  // phones show one pane at a time: the search overview opens from the progress strip, over the list
  const [phoneOverview, setPhoneOverview] = useState(false);
  const openOverview = () => { overview(); setPhoneOverview(true); };
  usePhonePane(!!route.jobId || phoneOverview);
  // Esc closes the open job (unless a dialog or popover is handling it).
  useEffect(() => {
    if (!route.jobId) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.overlay, .popover, .select-list')) overview(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [route.jobId]);
  return html`<div class="view view-discover">
    <${PageHead} title=${html`Roles that <span class="serif">fit</span> you`}
      sub=${active ? 'Searching now — results stream in as they are verified.' : 'Verified postings, ranked by genuine fit and explained.'} />
    <div class=${`split ${route.jobId ? 'has-detail' : ''} ${phoneOverview && !route.jobId ? 'show-overview' : ''}`}>
      <section class="pane list-pane card" aria-label="Search and results">
        <${SearchBar} />
        <${RunStrip} onOverview=${openOverview} />
        <${JobList} />
      </section>
      <section class="pane detail-pane card" aria-label=${route.jobId ? 'Job details' : 'Search overview'}>
        ${!route.jobId ? html`<div class="phone-bar"><button type="button" class="btn btn-sm phone-back" onClick=${() => setPhoneOverview(false)}>
          <${Icon} name="back" size=${15} />Back to jobs</button></div>` : null}
        ${route.jobId ? html`<${JobDetail} key=${route.jobId} jobId=${route.jobId} onClose=${overview} />` : html`<${MissionControl} />`}
      </section>
    </div>
  </div>`;
}
