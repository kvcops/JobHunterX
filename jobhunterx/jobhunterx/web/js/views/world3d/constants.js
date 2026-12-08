// Office constants (robot model, seat heights, walking speeds), the nine stations, small math / text helpers.
import * as THREE from '../../../vendor/three.module.min.js';

export const ROBOT_URL = '/assets/models/robot.glb';
export const ROBOT_HEIGHT = 2.35;
// The robot's own "Sitting" clip, measured on robot.glb at this height: the hips end 0.40 up and 0.33 behind where it
// stood, feet still on the floor — a seat about 0.35 high. So seats are built that high, and a seated robot is lifted by
// (seat top − SIT_DROP) and moved SIT_FWD forward, which puts its hips on the seat instead of inside it or on the backrest.
export const SIT_DROP = 0.33;
export const SIT_FWD = 0.27;
export const SEAT_H = { chair: 0.4, desk: 0.4, sofa: 0.48 };
export const STOOL_H = 0.42, BENCH_H = 0.43;
// Feet stay planted only when the clip plays at the speed the robot moves: its Walking clip covers ~2.0 units/s and
// Running ~3.1 units/s (measured on the planted foot). Movement speeds below, clip speed = speed / stride.
export const STRIDE = { Walking: 2.0, Running: 3.1 };
export const WALK_SPEED = 2.6, RUN_SPEED = 4.8, SNEAK_SPEED = 1.1;
export const MIN_GAP = 0.85;                 // two standing robots never stand closer than this (body width ~0.7)

// Work floor x ∈ [-15, 15], z ∈ [-11.5, 11.5]. West wing: server room · hall · pantry. East wing: meeting room.
// South (z > 11.5): game room (x < -1) and garden (x > -1).
export const STATIONS = [
  { key: 'understand', name: 'Profile analyst', home: [-12, 4.5], face: [1, 0], hue: 18, prop: 'desk', gear: 'scarf',
    intro: 'Hi! I read your resume and work out who we are searching for.' },
  { key: 'plan', name: 'Planner', home: [-12, -2.5], face: [1, 0], hue: 265, prop: 'board', gear: 'tie',
    intro: 'Hello! I plan which titles, places and company boards to search. Action items!' },
  { key: 'discover', name: 'Scout', home: [-8.5, -7.6], face: [0, 1], hue: 205, prop: 'portal', gear: 'cap',
    intro: 'Hey! I run out to the web and to company job boards to find openings. Fast.' },
  { key: 'normalize', name: 'Reader', home: [-3, -7.6], face: [0, 1], hue: 160, prop: 'shelf', gear: 'glasses',
    intro: 'Hi! I open every job page and read the full description. Every word.' },
  { key: 'dedupe', name: 'Curator', home: [3, -7.6], face: [0, 1], hue: 40, prop: 'sorter', gear: 'bowtie',
    intro: 'Hello! I spot the same job posted on many sites and keep one. Tidy!' },
  { key: 'validate', name: 'Verifier', home: [8.5, -7.6], face: [0, 1], hue: 140, prop: 'stamp', gear: 'fedora',
    intro: 'Hi. I check every job is real and still open before you see it. Trust, but verify.' },
  { key: 'match', name: 'Analyst', home: [11.6, -2.8], face: [-1, 0], hue: 330, prop: 'chart', gear: 'headphones',
    intro: 'Hey! I read what each job asks for and score how well you fit.' },
  { key: 'rank', name: 'Ranker', home: [11.6, 3.4], face: [-1, 0], hue: 28, prop: 'podium', gear: 'crown',
    intro: 'Hello! I rank the jobs that fit and explain why. Drumroll, please.' },
  { key: 'connect', name: 'Connector', home: [0, 8.2], face: [0, 1], hue: 92, prop: 'network', gear: 'headset', front: 2.4,
    intro: 'Hi! I find a real person at your top companies and write the referral note for you.' },
];
export const hsl = (h, s, l) => new THREE.Color().setHSL((((h % 360) + 360) % 360) / 360, s, l);
export const V = (x, z, y = 0) => new THREE.Vector3(x, y, z);      // floor coordinates: (x, z), height last
export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const short = (t, n = 46) => (t && t.length > n ? `${t.slice(0, n - 1)}…` : t || '');
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const titleOf = (msg) => {
  const q = /[“"]([^”"]+)[”"]/.exec(msg || '');
  if (q) return q[1];
  const f = /(?:requirements for|Read|·)\s+(.+?)\s+at\s+/.exec(msg || '');
  return f ? f[1].trim() : '';
};
// older scripts used the model's morph names
const EXPR = { Surprised: 'surprised', Sad: 'sad', Angry: 'angry' };
export const exprName = (e) => (e ? EXPR[e] || e : null);
