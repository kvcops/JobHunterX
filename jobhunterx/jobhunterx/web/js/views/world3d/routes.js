// Office stage 6: the route network (through doors, not walls) and the agents registry.
import { V } from './constants.js';

export function buildRoutes(office) {
  Object.assign(office, { route });
  // ------------------------------------------------------------------ routes (doors, not walls)
  const NODES = {
    C: [0, 0.6, 'work'], WR: [-8, 0.6, 'work'], ER: [8, 0.6, 'work'], NR: [0, -3.5, 'work'], SE: [8, 7.6, 'work'], NG: [5.9, -4.2, 'work'],
    SWo: [-6, 9.6, 'work'], SEo: [6, 9.8, 'work'],
    DWi: [-13.2, 0.6, 'work'], DW: [-15, 0.6, 'hall'], WH: [-17.5, 0.25, 'hall'], WM: [-20, 0.25, 'hall'],
    SRd: [-20, -1, 'server'], SRi: [-20, -3.5, 'server'], PTd: [-20, 1.5, 'pantry'], PTi: [-20, 4, 'pantry'], PTe: [-17.3, 8.6, 'pantry'],
    DEi: [13.4, 7.6, 'work'], DE: [15, 7.6, 'meet'], MRi: [17.5, 7.6, 'meet'], MRs: [21, 4.5, 'meet'], MRw: [18.3, -2, 'meet'],
    MRe: [23.7, -2, 'meet'], MRnw: [18.3, -8.8, 'meet'], MRn: [21, -9.1, 'meet'],
    GRd: [-6, 11.6, 'game'], GRi: [-6, 13.2, 'game'], GRm: [-11, 13.4, 'game'], GRw: [-21, 13.4, 'game'], GRsw: [-21, 18.4, 'game'],
    GRs: [-14, 19.4, 'game'], GRe: [-3, 17, 'game'], GRx: [-1.2, 17, 'game'], GRtw: [-17.6, 16, 'game'], GRte: [-10.4, 16, 'game'],
    GDw: [0.8, 17, 'garden'], GDd: [6, 11.6, 'garden'], GDi: [6, 13.2, 'garden'], GDc: [12.5, 14.4, 'garden'], GDs: [9, 19.4, 'garden'],
    GDe: [19, 13.6, 'garden'], GDse: [19.5, 19.2, 'garden'],
  };
  const EDGES = [['C', 'WR'], ['C', 'ER'], ['C', 'NR'], ['NR', 'NG'], ['ER', 'NG'], ['WR', 'DWi'], ['DWi', 'DW'], ['DW', 'WH'], ['WH', 'WM'], ['WM', 'SRd'], ['SRd', 'SRi'],
    ['WM', 'PTd'], ['PTd', 'PTi'], ['PTi', 'PTe'], ['ER', 'SE'], ['SE', 'DEi'], ['DEi', 'DE'], ['DE', 'MRi'], ['MRi', 'MRs'], ['MRs', 'MRw'],
    ['MRs', 'MRe'], ['MRw', 'MRnw'], ['MRnw', 'MRn'],
    ['C', 'SWo'], ['WR', 'SWo'], ['C', 'SEo'], ['SE', 'SEo'], ['SWo', 'GRd'], ['GRd', 'GRi'], ['GRi', 'GRm'], ['GRm', 'GRte'], ['GRm', 'GRw'], ['GRw', 'GRtw'],
    ['GRw', 'GRsw'], ['GRsw', 'GRs'], ['GRs', 'GRtw'], ['GRs', 'GRte'], ['GRi', 'GRe'], ['GRs', 'GRe'], ['GRe', 'GRx'], ['GRx', 'GDw'],
    ['GDw', 'GDi'], ['GDw', 'GDs'], ['GDi', 'GDd'], ['GDd', 'SEo'], ['GDi', 'GDc'], ['GDc', 'GDe'], ['GDe', 'GDse'], ['GDs', 'GDse']];
  const adj = {};
  for (const [a, b] of EDGES) { (adj[a] = adj[a] || []).push(b); (adj[b] = adj[b] || []).push(a); }
  const nodeP = (id) => V(NODES[id][0], NODES[id][1]);
  const roomOf = (p) => (p.z > 11.55 ? (p.x < -1 ? 'game' : 'garden') : p.x < -15 ? (p.z < -1 ? 'server' : p.z > 1.5 ? 'pantry' : 'hall') : p.x > 15 ? 'meet' : 'work');
  const nearestNode = (p, room) => {
    let best = null, bd = Infinity;
    for (const [id, [x, z, r]] of Object.entries(NODES)) { if (r !== room) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = id; } }
    return best || 'C';
  };
  function path(a, b) {
    const dist = { [a]: 0 }, prev = {}, todo = new Set(Object.keys(NODES));
    while (todo.size) {
      let u = null; for (const n of todo) if (dist[n] !== undefined && (u === null || dist[n] < dist[u])) u = n;
      if (u === null || u === b) break;
      todo.delete(u);
      for (const v of adj[u] || []) { const d = dist[u] + nodeP(u).distanceTo(nodeP(v)); if (dist[v] === undefined || d < dist[v]) { dist[v] = d; prev[v] = u; } }
    }
    const out = []; for (let n = b; n; n = prev[n]) { out.unshift(n); if (n === a) break; }
    return out[0] === a ? out : [a, b];
  }
  office.agents = {};
  const stationAt = (p) => Object.values(office.agents).find((x) => Math.hypot(x.home.x - p.x, x.home.z - p.z) < 0.9);
  /** Walking points from `from` to `to`: out round its own desk, along the route network, round the target desk. */
  function route(from, to) {
    const pre = [], post = [];
    let a0 = from, b0 = to;
    const sf = stationAt(from); if (sf) { pre.push(sf.sideOut, sf.sideFront); a0 = sf.sideFront; }
    const st = stationAt(to); if (st) { post.push(st.sideFront, st.sideOut); b0 = st.sideFront; }
    const ra = roomOf(a0), rb = roomOf(b0);
    const mid = ra === rb && !['work', 'garden', 'game'].includes(ra) ? [] : path(nearestNode(a0, ra), nearestNode(b0, rb)).map(nodeP);
    return [...pre, ...mid, ...post, to.clone()];
  }
  // for the stages that follow
  Object.assign(office, { roomOf });
}
