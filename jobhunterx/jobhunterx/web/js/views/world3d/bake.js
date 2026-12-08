// Office stage 7: bake — merge static meshes that share a material.
import * as THREE from '../../../vendor/three.module.min.js';
import { mergeGeometries } from '../../../vendor/three-addons/BufferGeometryUtils.js';

export function bakeOffice(office) {
  const { scene, owned } = office;
  // ------------------------------------------------------------------ bake: merge static meshes that share a material
  // Hundreds of small props become a few dozen draw calls (each mesh is drawn again for shadows), which keeps the
  // office smooth on integrated graphics. Anything that moves or animates was marked with dyn() and stays separate.
  function bakeStatic() {
    scene.updateMatrixWorld(true);
    const groups = new Map(), victims = [];
    const isDyn = (o) => { for (let x = o; x; x = x.parent) if (x.userData.dyn) return true; return false; };
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || isDyn(o)) return;
      const g = o.geometry, attrs = Object.keys(g.attributes).sort().join(',');
      if (!g.attributes.normal || !g.attributes.uv) return;
      const mat = o.material;
      // plain coloured materials that differ only in colour share one material with the colour baked into the vertices
      const tint = !mat.map && !mat.userData.unique && !mat.transparent && (mat.isMeshStandardMaterial);
      const sig = tint ? `tint|${mat.type}|${mat.roughness}|${mat.metalness}|${mat.emissive.getHex()}|${mat.emissiveIntensity}|${mat.clearcoat || 0}|${mat.sheen || 0}|${mat.side}` : mat.uuid;
      const key = `${sig}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}|${attrs}`;
      if (!groups.has(key)) groups.set(key, { mat, tint, cast: o.castShadow, recv: o.receiveShadow, geos: [] });
      let geo = g.index ? g.toNonIndexed() : g.clone();
      for (const n of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(n)) geo.deleteAttribute(n);
      if (tint) {
        const n = geo.attributes.position.count, col = new Float32Array(n * 3), c = mat.color;
        for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      geo.applyMatrix4(o.matrixWorld);
      groups.get(key).geos.push(geo);
      victims.push(o);
    });
    for (const o of victims) o.parent.remove(o);
    let n = 0;
    for (const { mat, tint, cast, recv, geos } of groups.values()) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!merged) continue;
      let useMat = mat;
      if (tint) { useMat = mat.clone(); useMat.color.set(0xffffff); useMat.vertexColors = true; owned.add(useMat); }
      const m = new THREE.Mesh(merged, useMat); m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false;
      scene.add(m); n++;
      if (geos.length > 1) geos.forEach((g) => g.dispose());
    }
    scene.traverse((o) => { if (!isDyn(o) && o !== scene && !o.isLight) { o.matrixAutoUpdate = false; o.updateMatrix(); } });
    // the shadow map is drawn once, so anything that moves must not cast into it (its shadow would stay behind)
    scene.traverse((o) => { if (o.isMesh && isDyn(o)) o.castShadow = false; });
    return { meshes: victims.length, merged: n };
  }
  const baked = bakeStatic();
  // for the stages that follow
  Object.assign(office, { baked });
}
