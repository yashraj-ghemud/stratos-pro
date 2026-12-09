// Draw-call reduction: bake static meshes into one geometry per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
function bucketMerge(entries, root) {
  const byMat = new Map();
  for (const { mesh, matrix } of entries) {
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {};
    const key = mesh.material.uuid;
    if (!byMat.has(key)) byMat.set(key, { mat: mesh.material, geos: [], cast: false });
    const b = byMat.get(key); b.geos.push(g); b.cast = b.cast || mesh.castShadow;
  }
  const out = [];
  for (const b of byMat.values()) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast; m.receiveShadow = true; m.renderOrder = b.mat.transparent ? 3 : 0;
    out.push(m);
  }
  return out;
}
/** Merge the direct, non-animated mesh children of `group` (keeps listed objects and sub-groups untouched). */
export function mergeDirectChildren(group, keep) {
  const entries = [];
  for (const c of group.children.slice()) {
    if (!c.isMesh || keep.has(c) || c.material.isShaderMaterial || c.children.length) continue;
    c.updateMatrix();
    entries.push({ mesh: c, matrix: c.matrix.clone() });
    group.remove(c);
  }
  bucketMerge(entries).forEach((m) => group.add(m));
}
/** Collapse a whole static object (e.g. a parked jet) into a few meshes. */
export function mergeStatic(root, skip) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const entries = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.material.isShaderMaterial || (skip && skip(o))) return;
    let vis = true; for (let p = o; p && p !== root; p = p.parent) if (!p.visible) vis = false;
    if (!vis) return;
    entries.push({ mesh: o, matrix: _m.multiplyMatrices(_inv, o.matrixWorld).clone() });
  });
  const g = new THREE.Group();
  g.position.copy(root.position); g.quaternion.copy(root.quaternion); g.scale.copy(root.scale);
  bucketMerge(entries).forEach((m) => g.add(m));
  return g;
}
