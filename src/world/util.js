/**
 * 构建期工具 —— 保证 draw call 数量可控。
 *
 * 教训：早先每棵树、每根枝、每朵花各自成为 Mesh，68 棵树产生约 3 万个
 * draw call，帧率从 60 掉到 6。所有重复物体必须走「合并」或「实例化」。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** 确定性随机 —— 保证每次刷新画面一致，模型可复现 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 复用的临时对象，避免每帧 GC */
export const _m4 = new THREE.Matrix4();
export const _q = new THREE.Quaternion();
export const _e = new THREE.Euler();
export const _v3 = new THREE.Vector3();
export const _v3b = new THREE.Vector3();
export const _col = new THREE.Color();

/** 把几何体按位置/旋转/缩放摆好后收集起来，最后一次合并成一个 draw call */
export class GeoBucket {
  constructor(material) {
    this.material = material;
    this.geos = [];
  }

  /** 注意：几何体所有权转移，调用方不要再改 */
  add(geo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sx, sy, sz } = {}) {
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _v3.set(
      sx !== undefined ? sx : s,
      sy !== undefined ? sy : s,
      sz !== undefined ? sz : s,
    );
    _v3b.set(x, y, z);
    _m4.compose(_v3b, _q, _v3);
    geo.applyMatrix4(_m4);
    this.geos.push(geo);
    return this;
  }

  addRaw(geo) {
    this.geos.push(geo);
    return this;
  }

  build() {
    if (!this.geos.length) return null;
    const merged = mergeGeometries(this.geos, false);
    this.geos.forEach((g) => g.dispose());
    this.geos.length = 0;
    const mesh = new THREE.Mesh(merged, this.material);
    mesh.frustumCulled = false;
    return mesh;
  }
}

/**
 * 实例化批次：几何体相同、只是位置/旋转/缩放不同的物体。
 * 支持逐实例颜色，用于花冠的粉白层次。
 */
export class InstBucket {
  constructor(geometry, material) {
    this.geometry = geometry;
    this.material = material;
    this.items = [];
  }

  add({ x, y, z, rx = 0, ry = 0, rz = 0, s = 1, sy, color }) {
    this.items.push({ x, y, z, rx, ry, rz, s, sy: sy ?? s, color });
    return this;
  }

  build() {
    const n = this.items.length;
    if (!n) return null;

    const mesh = new THREE.InstancedMesh(this.geometry, this.material, n);
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const hasColor = this.items.some((i) => i.color !== undefined);

    for (let i = 0; i < n; i++) {
      const it = this.items[i];
      _e.set(it.rx, it.ry, it.rz);
      _q.setFromEuler(_e);
      _v3.set(it.s, it.sy, it.s);
      _v3b.set(it.x, it.y, it.z);
      _m4.compose(_v3b, _q, _v3);
      mesh.setMatrixAt(i, _m4);
      if (hasColor) {
        mesh.setColorAt(i, it.color !== undefined ? it.color : _white);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    this.items.length = 0;
    return mesh;
  }
}

const _white = new THREE.Color(0xffffff);

/** 给几何体加轻微弯曲（树干用） */
export function bendGeo(geo, amount) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) + Math.sin(y * 1.4) * amount);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
}

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (edge0, edge1, x) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
