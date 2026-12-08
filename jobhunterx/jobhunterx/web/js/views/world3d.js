// "Agents at work" — a 3D office where the nine pipeline agents work, play, talk and remember.
//
// WORK — every work scene is triggered by a real event of the running search:
//   profile understood  → Profile analyst hands the profile to the Planner
//   searches planned    → Planner hands the plan to the Scout
//   searching / boards  → Scout runs through the web portal (web search) or to the server room (company boards)
//   page read           → Reader reads that posting
//   dedupe              → Reader brings the stack to the Curator, who merges duplicates
//   validate good / bad → Verifier stamps it, or shakes its head and bins it
//   verdicts            → Analyst gives a thumbs-up and passes fits to the Ranker, or bins the rest
//   search complete     → the Ranker dances, everyone cheers, a results review (real numbers), a party in the garden
//   referral kits       → Connector takes the top matches and sends paper planes to real people
//
// LIFE — an agent without work lives in the office: chai, chats (live AI conversations when a model is free,
// scripted ones otherwise), ping-pong and foosball, tag in the garden, the arcade, naps (and pranks on nappers),
// the swing, a wish at the fountain, a dance. Each agent has a mood (joy, energy, stress) that work and play change,
// shown on its face screen. Break time never shows or claims search progress; any line with a number uses real counts.
//
// DRAMA — chats have a kind (banter, satire about job ads, arguments, jealousy, schemes, consoling) and can turn
// physical: stomps, face-palms, shoves, a cartoon bonk that knocks someone over, a high-five. They end in a make-up,
// someone storming off to sulk (a friend may come to console), or a chase through the office. Agents sneak to steal
// snacks, slip out of meetings, eavesdrop on others' chats and pass on what they overheard, and get jealous of
// whoever won or got the credit. Grudges are remembered. No line is reused until the others have been heard.
//
// MEMORY — agents remember what they did and saw (real work events, games, pranks) and pass it on when they talk,
// so gossip spreads through the office. Memories and friendships are kept in this browser between visits.
//
// ROOMS — work floor (9 stations) · pantry · server room · meeting room · game room · garden, joined by doorways;
// agents walk a route network so they go through doors, not walls.
// The office is split by responsibility under js/views/world3d/ (world.js runs the build stages in order);
// this file re-exports what the rest of the app imports.
export { STATIONS } from './world3d/constants.js';
export { drawFace } from './world3d/face.js';
export { createWorld } from './world3d/world.js';
