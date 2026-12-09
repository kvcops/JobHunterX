// Discover: a split workspace. Left = search + results list. Right = the selected job,
// or "mission control" (live pipeline / last run summary) when nothing is selected.
// The Discover pieces live under js/views/discover/; this file re-exports what other modules import.
export { runProgress } from './discover/run_status.js';
export { JobCard } from './discover/job_list.js';
export { DiscoverView } from './discover/page.js';
