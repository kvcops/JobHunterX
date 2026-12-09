// three.js + the add-ons the office uses, loaded once from one source (CDN when on a server, else /vendor): ../../lib/vendor.js
import { loadThree } from '../../lib/vendor.js';

const { mods } = await loadThree();
export const THREE = mods.THREE;
export const { GLTFLoader } = mods.GLTFLoader;
export const SkeletonUtils = mods.SkeletonUtils;
export const { RoomEnvironment } = mods.RoomEnvironment;
export const { RoundedBoxGeometry } = mods.RoundedBoxGeometry;
export const { mergeGeometries } = mods.BufferGeometryUtils;
