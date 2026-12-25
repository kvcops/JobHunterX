// Builds the office: each stage adds its part to one shared `office` context, in the original order.
// How the stages share things:
//  - parts and helpers a later stage needs are published on `office` (functions when their stage starts, other values
//    when it ends — or right away when an earlier stage's closures read them) and destructured by the later stage;
//  - live state that several stages change (clock, agents, speed, runActive, saveDirty, selected, …) has one home:
//    it lives on `office` and is always read and written as office.name, never copied into a local.
import { buildScene } from './scene.js';
import { buildBuilding } from './building.js';
import { buildStations } from './stations.js';
import { buildRooms } from './rooms.js';
import { buildEffects } from './effects.js';
import { buildRoutes } from './routes.js';
import { bakeOffice } from './bake.js';
import { loadRobots } from './robots.js';
import { defineAgent } from './agent.js';
import { buildTasks } from './tasks.js';
import { buildWork } from './work.js';
import { buildLife } from './life.js';
import { buildDrama } from './drama.js';
import { buildActivities } from './activities.js';
import { buildBoards } from './boards.js';
import { buildCamera } from './camera.js';
import { startLoop } from './loop.js';
import { officeApi } from './api.js';

export async function createWorld(container, { dark = false, reducedMotion = false, onSay = () => {}, onSelect = () => {}, talk = null } = {}) {
  const office = { container, dark, reducedMotion, onSay, onSelect, talk };   // what the build stages share: parts, helpers and live state
  try { return await build(office); } catch (err) {
    // the page falls back to the simple desks: give the graphics context back
    office.disposed = true;
    if (office.ro) office.ro.disconnect();
    if (office.renderer) { office.renderer.dispose(); office.renderer.forceContextLoss(); office.renderer.domElement.remove(); }
    throw err;
  }
}

async function build(office) {
  buildScene(office);
  buildBuilding(office);
  buildStations(office);
  buildRooms(office);
  buildEffects(office);
  buildRoutes(office);
  bakeOffice(office);
  await loadRobots(office);
  defineAgent(office);
  buildTasks(office);
  buildWork(office);
  buildLife(office);
  buildDrama(office);
  buildActivities(office);
  buildBoards(office);
  buildCamera(office);
  await startLoop(office);
  return officeApi(office);
}
