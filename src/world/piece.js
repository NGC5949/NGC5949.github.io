/**
 * 构件库 —— 供分幕场景复用。
 *
 * 坐标约定：所有构件以「地面中心」为原点（y=0 是地面），
 * 调用方直接设 position/rotation/scale 即可，不需要知道内部构造。
 *
 * 性能铁律：重复物体必须合并（GeoBucket）或实例化（InstBucket）。
 * 曾经每朵花一个 Mesh，68 棵树产生约 3 万 draw call，帧率掉到 6。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  barkMaterial, petalMaterial, rockMaterial, waterMaterial,
  groundMaterial, thatchMaterial,
} from '../materials.js';
import { PALETTE } from '../tokens.js';
import { mulberry32, GeoBucket, InstBucket, bendGeo } from './util.js';

const PINK = new THREE.Color(PALETTE.peachPink);
const WHITE = new THREE.Color(PALETTE.petalWhite);
const PALE = new THREE.Color(0xf0dce6);

/* ==================== 地形 ==================== */

/**
 * 地面：一块起伏的坡地。不做溪床凹槽 —— 那是走廊版才需要的。
 * @param {{ w:number, d:number, seg?:number, amp?:number, seed?:number, color?:number }} cfg
 */
export function makeGround(cfg) {
  const { w, d, seg = 40, amp = 0.35, seed = 1, color = 0x74805a, river = null } = cfg;
  const rnd = mulberry32(seed);
  const geo = new THREE.PlaneGeometry(w, d, seg, Math.round(seg * d / w));
  geo.rotateX(-Math.PI / 2);

  /*
   * river: { bed, bank, depth } —— 河道附近压平并放低。
   *
   * 这里刻意**不**去"挖"一条窄河床。
   * 地平面宽 260 米、仅 111 列，列距 2.34 米，而河只有 4 米宽 ——
   * 窄槽会整个掉进采样缝里，等于没挖（表现为"河不见了"）。
   * 正确的做法是把河道附近十余米都压平成低地，
   * 让水面稳稳浮在它上面，岸线交给水带自己的羽化边缘去交代。
   */
  const bed = river?.bed ?? 5.5;      // 压平带宽（半宽）
  const bank = river?.bank ?? 9;      // 向外过渡到自然起伏的距离
  const depth = river?.depth ?? 0.42; // 低地相对基准的下沉量

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // 多频叠加，坡面才不呆板
    let h = Math.sin(x * 0.09 + z * 0.05) * amp
          + Math.sin(z * 0.13 - x * 0.04) * amp * 0.6
          + (rnd() - 0.5) * amp * 0.5;

    if (river) {
      const dd = Math.abs(x - streamCenter(z));
      const t = Math.min(1, Math.max(0, (dd - bed) / bank));
      const k = t * t * (3 - 2 * t);            // smoothstep
      // 河道内：压到 -depth 并几乎去掉起伏；向外：恢复自然坡面
      h = (h * 0.18 - depth) * (1 - k) + h * k;
    }

    pos.setY(i, h);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, groundMaterial(color));
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.ground = true;
  if (river) mesh.userData.river = river;
  return mesh;
}

/** 水面：局部坐标下是一块水平的静水，池/溪通用 */
export function makeWater(cfg) {
  const { w, d, deep = 0x7d94a4, shallow = 0xb4c8d4, sky = 0xdce8f0 } = cfg;
  const geo = new THREE.PlaneGeometry(w, d, 12, 12);
  geo.rotateX(-Math.PI / 2);
  const mat = waterMaterial();
  mat.uniforms.uDeep.value = new THREE.Color(deep);
  mat.uniforms.uShallow.value = new THREE.Color(shallow);
  mat.uniforms.uSky.value = new THREE.Color(sky);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.waterMat = mat;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * 溪流：一条顺 Z 轴流过的水带。
 *
 * 关键是**必须弯**。等宽的直线冲到灭点，无论怎么调色都会读成一条马路 ——
 * 这是走廊版就踩过的坑。这里给中心线叠两个不同波长的正弦，
 * 得到"大弯套小弯"的自然河道。
 */
export function makeStream(cfg) {
  const { len = 220, half = 2.2, curve = 1, zFrom = 16 } = cfg;
  const segZ = 120;
  const segX = 6;
  const geo = new THREE.PlaneGeometry(half * 2, len, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  /*
   * 摆位要在**旋转之后**做，而且水面是水平的：
   *   rotation.x = -π/2 下，局部 +Z 映射到世界 +Y，
   *   所以横向偏移动 x，纵向位置动 z（不是 y）。
   * 之前把 translate 写在旋转前，结果整条水带跑到相机背后去了。
   */
  geo.translate(0, 0, zFrom - len / 2);

  // 沿 z 把每一列顶点横向偏移，做出河弯
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, pos.getX(i) + streamCenter(pos.getZ(i)) * curve);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const mat = waterMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.waterMat = mat;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * 河道中心线。
 * 两个波长叠加：长波给出大走向，短波给出小摆动，
 * 合起来才不像一根规整的波浪线。
 */
export function streamCenter(z) {
  return Math.sin(z * 0.026) * 3.4 + Math.sin(z * 0.0111 + 1.7) * 5.0;
}

/* ==================== 远山 ==================== */

/** 天空：天顶偏青，地平线泛白 —— 中国画里的"留白" */
export function makeSky() {
  const geo = new THREE.SphereGeometry(900, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x9db4cc) },
      uBottom: { value: new THREE.Color(0xdfe3e0) },
    },
    vertexShader: /* glsl */`
      varying float vY;
      void main() {
        vY = normalize(position).y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uTop; uniform vec3 uBottom; varying float vY;
      void main() {
        gl_FragColor = vec4(mix(uBottom, uTop, smoothstep(-0.02, 0.55, vY)), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * 远山：起伏的轮廓丝带。
 * 中国画的远山是"线"不是"体"，堆圆锥会变成一排帐篷。
 */
export function makeRidge({ z = -260, height = 46, spread = 700, color = 0x8ca6bd, y = 0, detail = 28, seed = 7 }) {
  const rnd = mulberry32(seed);
  const shape = new THREE.Shape();
  const top = [];
  const f1 = rnd() * 6.28, f2 = rnd() * 6.28, f3 = rnd() * 6.28;

  for (let i = 0; i <= detail; i++) {
    const t = i / detail;
    const x = (t - 0.5) * spread;
    const h = height * (0.42
      + 0.34 * Math.sin(t * Math.PI * 2.1 + f1)
      + 0.18 * Math.sin(t * Math.PI * 5.3 + f2)
      + 0.10 * Math.sin(t * Math.PI * 11.7 + f3));
    top.push(new THREE.Vector2(x, Math.max(2, h)));
  }

  shape.moveTo(top[0].x, -height * 2.4);
  for (const v of top) shape.lineTo(v.x, v.y);
  shape.lineTo(top[top.length - 1].x, -height * 2.4);
  shape.closePath();

  const mat = new THREE.ShaderMaterial({
    fog: false, side: THREE.DoubleSide,
    uniforms: {
      uTop: { value: new THREE.Color(color) },
      uBottom: { value: new THREE.Color(color).offsetHSL(0, -0.03, -0.07) },
      uFog: { value: new THREE.Color(0xdce6ee) },
      uFade: { value: 0.30 },
    },
    vertexShader: /* glsl */`
      varying float vLocalY; varying float vDist;
      void main() {
        vLocalY = position.y;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * world;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uFog; uniform float uFade;
      varying float vLocalY; varying float vDist;
      void main() {
        float t = clamp(vLocalY / 60.0, 0.0, 1.0);
        vec3 col = mix(uBottom, uTop, t);
        float d = clamp((vDist - 140.0) / 320.0, 0.0, 1.0);
        col = mix(col, uFog, d * uFade);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
  mesh.position.set(0, y, z);
  mesh.frustumCulled = false;
  return mesh;
}

/** 三层远山，越远越淡 —— "三远法"里的深远 */
export function makeDistantRanges(seed = 20) {
  const g = new THREE.Group();
  g.add(makeRidge({ z: -420, height: 88, spread: 1400, color: 0x93a9bd, y: -8, detail: 40, seed }));
  g.add(makeRidge({ z: -340, height: 60, spread: 1100, color: 0x7e97ae, y: -6, detail: 34, seed: seed + 1 }));
  g.add(makeRidge({ z: -270, height: 38, spread: 850, color: 0x6b859e, y: -5, detail: 28, seed: seed + 2 }));
  return g;
}

/* ==================== 植被 ==================== */

/**
 * 桃树：递归分枝 + 花冠。
 *
 * 关键在"花冠"而不是"树"——盛花的桃树视觉主体是一团蓬松的粉色，
 * 枝干只是从花冠里露出来的骨架。分枝级数要够（4 级），
 * 花要从倒数第二级就开始散布，否则会变成"几根棍子顶着几个球"。
 */
export function buildTree(woodGeos, flowers, { x, y, z, rotY, scale, rnd }) {
  const trunkH = (2.3 + rnd() * 0.7) * scale;
  const trunkR = 0.17 * scale;

  const parts = [];
  const trunk = new THREE.CylinderGeometry(trunkR * 0.6, trunkR * 1.3, trunkH, 6, 2);
  bendGeo(trunk, 0.05 * scale);
  trunk.translate(0, trunkH / 2, 0);   // 圆柱以原点为中心，必须抬到地面
  parts.push(trunk);

  const local = [];
  const mainCount = 3;
  for (let i = 0; i < mainCount; i++) {
    const a = (i / mainCount) * Math.PI * 2 + rnd() * 0.9;
    growBranch(parts, local, {
      origin: new THREE.Vector3(0, trunkH * 0.94, 0),
      dir: new THREE.Vector3(Math.cos(a), 0.72 + rnd() * 0.35, Math.sin(a)).normalize(),
      len: (1.35 + rnd() * 0.6) * scale,
      radius: trunkR * 0.55,
      depth: 4,
      rnd,
    });
  }

  const mtx = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  for (const geo of parts) { geo.applyMatrix4(mtx); woodGeos.push(geo); }
  for (const f of local) {
    const v = new THREE.Vector3(f.x, f.y, f.z).applyMatrix4(mtx);
    flowers.push({ ...f, x: v.x, y: v.y, z: v.z, s: f.s * scale });
  }
}

function growBranch(wood, flowers, o) {
  const { origin, dir, len, radius, depth, rnd } = o;
  const end = origin.clone().addScaledVector(dir, len);

  const seg = new THREE.CylinderGeometry(
    Math.max(0.006, radius * 0.46), Math.max(0.010, radius), len, 5, 1,
  );
  seg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir,
  ));
  seg.translate(origin.x + dir.x * len / 2, origin.y + dir.y * len / 2, origin.z + dir.z * len / 2);
  wood.push(seg);

  if (depth <= 0) {
    // 枝梢密集着花，花冠才连成一片
    for (let k = 0; k < 3; k++) {
      flowers.push(flowerAt(end.clone().add(new THREE.Vector3(
        (rnd() - 0.5) * 0.46, (rnd() - 0.5) * 0.42, (rnd() - 0.5) * 0.46,
      )), rnd));
    }
    return;
  }
  if (depth === 1) {
    const n = rnd() < 0.85 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const p = origin.clone().addScaledVector(dir, len * (0.4 + rnd() * 0.55));
      flowers.push(flowerAt(p, rnd));
    }
  }

  const n = depth >= 4 ? 2 : 2 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const spreadA = (rnd() - 0.5) * 1.45;
    const twist = rnd() * Math.PI * 2;
    const nd = dir.clone()
      .applyAxisAngle(new THREE.Vector3(Math.cos(twist), 0, Math.sin(twist)), spreadA * 0.5)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), twist * 0.15)
      .normalize();
    nd.y = depth <= 2
      ? Math.max(nd.y * 0.55 + 0.08, -0.02) + 0.05
      : Math.max(nd.y, -0.05) + 0.18;
    nd.normalize();

    growBranch(wood, flowers, {
      origin: end, dir: nd,
      len: len * (0.66 + rnd() * 0.18),
      radius: radius * 0.6, depth: depth - 1, rnd,
    });
  }
}

function flowerAt(v, rnd) {
  return {
    x: v.x, y: v.y, z: v.z,
    s: 0.20 + rnd() * 0.14,
    rx: rnd() * 3, ry: rnd() * 3, rz: rnd() * 3,
    pink: rnd(),
  };
}

/** 把收集好的枝干几何体与花，组装成一个桃树群组 */
export function assembleGrove(woodGeos, flowers, seed = 1) {
  const g = new THREE.Group();
  if (woodGeos.length) {
    const merged = mergeGeometries(woodGeos, false);
    woodGeos.forEach((x) => x.dispose());
    const wood = new THREE.Mesh(merged, barkMaterial(0x8d7c66));
    wood.castShadow = true;
    wood.frustumCulled = false;
    g.add(wood);
  }
  if (flowers.length) {
    const bucket = new InstBucket(new THREE.IcosahedronGeometry(1, 0), petalMaterial(PALETTE.petalWhite));
    for (const f of flowers) {
      bucket.add({
        x: f.x, y: f.y, z: f.z,
        rx: f.rx, ry: f.ry, rz: f.rz,
        s: f.s, sy: f.s * 0.82,
        color: f.pink < 0.42 ? PINK : (f.pink < 0.78 ? WHITE : PALE),
      });
    }
    g.add(bucket.build());
  }
  return g;
}

/**
 * 一片桃林。
 * @param {{ count, xFrom, xTo, zFrom, zTo, seed, scale? }} cfg
 */
export function makeGrove(cfg) {
  const { count, xFrom, xTo, zFrom, zTo, seed, scale = 1 } = cfg;
  const rnd = mulberry32(seed);
  const wood = [];
  const flowers = [];
  for (let i = 0; i < count; i++) {
    buildTree(wood, flowers, {
      x: xFrom + rnd() * (xTo - xFrom),
      y: 0,
      z: zFrom + rnd() * (zTo - zFrom),
      rotY: rnd() * Math.PI * 2,
      scale: (1.0 + rnd() * 0.45) * scale,
      rnd,
    });
  }
  return assembleGrove(wood, flowers, seed);
}

/** 桑竹：节状直立杆 + 顶部细叶 */
export function makeBamboo(cfg) {
  const { count, xFrom, xTo, zFrom, zTo, seed } = cfg;
  const rnd = mulberry32(seed);
  const g = new THREE.Group();

  const culmMat = new THREE.MeshStandardMaterial({ color: 0x7c8f5e, roughness: 0.85 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6f8a52, roughness: 0.9, side: THREE.DoubleSide });
  const culms = new GeoBucket(culmMat);
  const leaves = new InstBucket(new THREE.PlaneGeometry(0.55, 0.13), leafMat);

  for (let i = 0; i < count; i++) {
    const x = xFrom + rnd() * (xTo - xFrom);
    const z = zFrom + rnd() * (zTo - zFrom);
    const h = 4.5 + rnd() * 4.0;
    const r = 0.045 + rnd() * 0.028;

    const segs = Math.max(3, Math.round(h / 1.1));
    for (let k = 0; k < segs; k++) {
      const sh = h / segs;
      culms.add(new THREE.CylinderGeometry(r * 1.06, r, sh * 0.92, 6, 1), {
        x, y: sh * (k + 0.5), z, rz: (rnd() - 0.5) * 0.06,
      });
    }
    const n = 5 + Math.floor(rnd() * 5);
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2;
      leaves.add({
        x: x + Math.cos(a) * 0.25,
        y: h - 0.3 - rnd() * 1.4,
        z: z + Math.sin(a) * 0.25,
        rx: -(0.5 + rnd() * 0.6), ry: a, rz: (rnd() - 0.5) * 0.8,
        s: 0.7 + rnd() * 0.7,
      });
    }
  }
  const c = culms.build(); if (c) { c.castShadow = true; g.add(c); }
  const l = leaves.build(); if (l) g.add(l);
  return g;
}

/* ==================== 建筑 ==================== */

/** 茅舍：土墙 + 人字草顶 */
export function makeCottage(cfg) {
  const { x = 0, z = 0, rotY = 0, seed = 3, w = 6.5, d = 5, h = 2.8 } = cfg;
  const rnd = mulberry32(seed);

  // 墙色偏土黄。太浅会在高曝光下糊成一片白，失掉"屋舍俨然"的分量。
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xc8bda6, roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8d805f, roughness: 0.97, flatShading: true });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f5a40, roughness: 0.9 });

  const walls = new GeoBucket(wallMat);
  const roofs = new GeoBucket(roofMat);
  const beams = new GeoBucket(woodMat);

  walls.add(new THREE.BoxGeometry(w, h, d), { x: 0, y: h / 2, z: 0 });

  /*
   * 人字顶：两片斜面从屋脊（x=0, y=h+rh）斜下到檐口（x=±w/2, y=h）。
   * 必须按「脊—檐」的端点来算中心与倾角。
   * 之前的写法只是把斜板转到 ±角度再抬高，两片板会交叉成 X 形 ——
   * 正面看就是屋顶上打了个叉。这里按几何关系重新定位。
   */
  const rh = 1.7 + rnd() * 0.4;      // 屋脊高
  const a = w / 2;                    // 半宽
  const slopeLen = Math.hypot(a, rh);
  const slopeAng = Math.atan2(rh, a);

  for (const s of [-1, 1]) {
    const g2 = new THREE.BoxGeometry(slopeLen * 1.02, 0.18, d * 1.22);
    // 左坡从 (-a, h) 升到 (0, h+rh)，中心在 (-a/2, h+rh/2)，转 +slopeAng
    // 右坡对称，转 -slopeAng
    g2.rotateZ(s * slopeAng);
    g2.translate(s * a * 0.5, h + rh * 0.5, 0);
    roofs.addRaw(g2);
  }

  // 屋脊压条：让两坡的接缝有个交代，不至于露缝
  roofs.add(new THREE.BoxGeometry(0.3, 0.22, d * 1.24), { x: 0, y: h + rh });

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      beams.add(new THREE.CylinderGeometry(0.1, 0.12, h * 1.05, 5), {
        x: sx * w * 0.46, y: h * 0.52, z: sz * d * 0.46,
      });
    }
  }

  const g = new THREE.Group();
  const a1 = walls.build(); if (a1) { a1.castShadow = true; a1.receiveShadow = true; g.add(a1); }
  const b1 = roofs.build(); if (b1) { b1.castShadow = true; g.add(b1); }
  const c1 = beams.build(); if (c1) g.add(c1);

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  // 供点选/注视定位用（屋脊高度处）
  g.userData.focus = new THREE.Vector3(x, h + rh, z);
  return g;
}

/* ==================== 小物件 ==================== */

/** 渔舟 —— 「武陵人捕鱼为业」 */
export function makeBoat(x, y, z, rotY, seed = 313) {
  const g = new THREE.Group();
  const bucket = new GeoBucket(new THREE.MeshStandardMaterial({ color: 0x6b543c, roughness: 0.88 }));

  const L = 4.6;
  const segs = 7;
  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    const w = 0.32 + Math.sin(t * Math.PI) * 0.72;
    const h = 0.42 + Math.sin(t * Math.PI) * 0.18;
    bucket.add(new THREE.BoxGeometry(h, w * 2, L / segs * 1.02), { x: 0, y: 0, z: (t - 0.5) * L });
  }
  for (const sx of [-1, 1]) {
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      bucket.add(new THREE.BoxGeometry(0.09, 0.26, L / segs * 1.02), {
        x: sx * (0.34 + Math.sin(t * Math.PI) * 0.74), y: 0.24, z: (t - 0.5) * L,
      });
    }
  }
  const hull = bucket.build();
  if (hull) { hull.castShadow = true; g.add(hull); }

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 4.2, 5),
    new THREE.MeshStandardMaterial({ color: 0x8a7a5c, roughness: 0.9 }));
  pole.position.set(0.55, 0.7, 0.3);
  pole.rotation.set(-0.3, 0, 0.55);
  g.add(pole);

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  return g;
}

/** 石桥 */
export function makeBridge(x, z, rotY = 0, seed = 909) {
  const stone = rockMaterial(0x9ba4ab);
  const bucket = new GeoBucket(stone);
  const span = 10, segs = 11;

  for (let i = 0; i < segs; i++) {
    const t = i / (segs - 1);
    const px = (t - 0.5) * span;
    const py = 0.2 + Math.sin(t * Math.PI) * 1.15;
    bucket.add(new THREE.BoxGeometry(span / segs * 1.06, 0.24, 2.2), {
      x: px, y: py, z: 0, rz: Math.cos(t * Math.PI) * 0.38,
    });
  }
  for (const sz of [-1, 1]) {
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const px = (t - 0.5) * span;
      const py = 0.2 + Math.sin(t * Math.PI) * 1.15;
      bucket.add(new THREE.BoxGeometry(0.1, 0.5, 0.1), { x: px, y: py + 0.42, z: sz * 1.0 });
    }
  }
  const mesh = bucket.build();
  const g = new THREE.Group();
  if (mesh) { mesh.castShadow = true; g.add(mesh); }
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  return g;
}

/** 溪石 / 山石 */
export function makeRocks(cfg) {
  const { count, xFrom, xTo, zFrom, zTo, seed, scale = 1, color = 0x9aa3ac } = cfg;
  const rnd = mulberry32(seed);
  const bucket = new GeoBucket(rockMaterial(color));
  for (let i = 0; i < count; i++) {
    bucket.add(new THREE.DodecahedronGeometry((0.3 + rnd() * 0.6) * scale, 0), {
      x: xFrom + rnd() * (xTo - xFrom),
      y: (rnd() - 0.3) * 0.2 * scale,
      z: zFrom + rnd() * (zTo - zFrom),
      rx: rnd() * 3, ry: rnd() * 3, rz: rnd() * 3,
      sy: 0.6,
    });
  }
  return bucket.build();
}

/**
 * 山壁：横亘的一座山，正中开一个"小口"。
 * 原文「山有小口，仿佛若有光」—— 洞口必须小，光必须透出来。
 */
export function makeCliff(cfg = {}) {
  const { seed = 11 } = cfg;
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const rock = rockMaterial(0x96a0a8);

  for (let i = 0; i < 30; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const w = 10 + rnd() * 24, h = 24 + rnd() * 42, d = 9 + rnd() * 20;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rock);
    const off = 12 + rnd() * 78;
    m.position.set(side * off * (0.45 + rnd()), h / 2 - 4, -rnd() * 24);
    m.rotation.set((rnd() - 0.5) * 0.24, rnd() * 0.7, (rnd() - 0.5) * 0.2);
    g.add(m);
  }
  // 洞口门柱与门楣
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(6 + rnd() * 3, 20 + rnd() * 7, 11), rock);
    p.position.set(side * 6.8, 7, 1);
    p.rotation.z = side * 0.05;
    g.add(p);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(19, 11, 11), rock);
  lintel.position.set(0, 14, 1);
  g.add(lintel);

  // 洞口的光
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 9),
    new THREE.MeshBasicMaterial({ color: 0xfff0cc, fog: false }),
  );
  glow.position.set(0, 4.6, -0.5);
  g.add(glow);

  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 8.4),
    new THREE.MeshBasicMaterial({
      color: 0xffe9bb, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }),
  );
  halo.position.set(0, 4.8, 0.6);
  g.add(halo);

  g.userData = { glow, halo };
  g.frustumCulled = false;
  return g;
}

/* ==================== 剧情道具 ==================== */

/**
 * 陶瓮 / 酒坛 —— 「设酒杀鸡作食」的酒。
 * 小物件要能被点选，所以尺寸做得比写实略大，方便鼠标够到。
 */
export function makeJar(x, y, z, seed = 21) {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x7d6a56, roughness: 0.86, metalness: 0.05, flatShading: true,
  });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), mat);
  body.scale.set(1, 1.12, 1);
  body.position.y = 0.5;
  body.castShadow = true;
  g.add(body);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.3, 10), mat);
  neck.position.y = 0.98;
  g.add(neck);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 12), mat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 1.13;
  g.add(rim);

  g.position.set(x, y, z);
  g.userData.spin = 0.2 + rnd() * 0.3;
  return g;
}

/** 食案与酒食 —— 一席酒菜 */
export function makeTable(x, y, z, rotY = 0, seed = 31) {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f5a42, roughness: 0.9 });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.5 });

  const top = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.14, 1.5), woodMat);
  top.position.y = 0.72;
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.12), woodMat);
      leg.position.set(sx * 1.3, 0.36, sz * 0.6);
      g.add(leg);
    }
  }

  // 几只碗碟
  for (let i = 0; i < 4; i++) {
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.13, 0.11, 12), dishMat);
    bowl.position.set(-0.95 + i * 0.62 + (rnd() - 0.5) * 0.1, 0.84, (rnd() - 0.5) * 0.5);
    g.add(bowl);
  }
  // 一只酒樽
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.24, 10),
    new THREE.MeshStandardMaterial({ color: 0x8a7558, roughness: 0.6, metalness: 0.1 }));
  cup.position.set(1.0, 0.9, 0.38);
  g.add(cup);

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  return g;
}

/** 竹篮 / 簸箕 —— 农事器物 */
export function makeBasket(x, y, z, seed = 41) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xa8906a, roughness: 0.95, side: THREE.DoubleSide, flatShading: true,
  });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.28, 0.34, 10, 1, true), mat);
  body.position.y = 0.17;
  g.add(body);
  const base = new THREE.Mesh(new THREE.CircleGeometry(0.28, 10), mat);
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.01;
  g.add(base);
  g.position.set(x, y, z);
  return g;
}

/**
 * 村民剪影。
 *
 * 刻意不做五官细节 —— 这是水墨画里的"点景人物"，
 * 形体简率、只留姿态，反而比写实人形更贴中国画的意趣。
 */
export function makeVillager(x, y, z, rotY, seed = 51, scale = 1) {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  // 略深于背景的颜色，让剪影立得住
  const mat = new THREE.MeshStandardMaterial({
    color: rnd() < 0.5 ? 0x4e5866 : 0x5e5648,
    roughness: 0.98, flatShading: true,
  });

  const lean = (rnd() - 0.5) * 0.1;

  // 袍身：不要收得太狠。
  // 上小下大的圆锥在远看时会读成"钟形摆件"，而不是人。
  // 肩线要留出来，头也要够大，剪影才立得住。
  const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.0, 8), mat);
  robe.position.y = 0.5;
  robe.rotation.z = lean;
  robe.castShadow = true;
  g.add(robe);

  // 上身与肩
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.5, 8), mat);
  torso.position.y = 1.2;
  torso.rotation.z = lean;
  g.add(torso);

  // 头
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 9, 7), mat);
  head.position.set(Math.sin(lean) * -1.3, 1.58, 0);
  head.scale.set(1, 1.1, 1);
  g.add(head);

  // 双臂
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.66, 6), mat);
    arm.position.set(s * 0.3, 1.14, 0.04);
    arm.rotation.z = s * 0.16;
    arm.rotation.x = -0.12;
    g.add(arm);
  }

  g.position.set(x, y, z);
  g.rotation.y = rotY;
  g.scale.setScalar(scale);
  g.userData.focusY = 1.5;
  return g;
}

/**
 * 酒碗 —— 带可升的液位。
 *
 * 「设酒杀鸡作食」这一幕的力气全在这只碗上：玩家按住鼠标，
 * 酒真的从碗底升上来。液位是画面上唯一会动的东西，
 * 手和结果之间没有隔一层文字。
 */
export function makeBowl(x, y, z, seed = 81) {
  const g = new THREE.Group();

  const bowlMat = new THREE.MeshStandardMaterial({
    color: 0xcfc6b4, roughness: 0.45, metalness: 0.04,
    side: THREE.DoubleSide,
  });
  // 碗身：上宽下窄的开口壳
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.22, 16, 1, true), bowlMat);
  body.position.y = 0.11;
  g.add(body);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), bowlMat);
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.y = 0.005;
  g.add(bottom);

  // 酒液：一个圆盘，靠 scale/position 表现液位
  const wineMat = new THREE.MeshStandardMaterial({
    color: 0xc9a86a, roughness: 0.16, metalness: 0.1,
    emissive: new THREE.Color(0x6a5424), emissiveIntensity: 0.12,
  });
  const wine = new THREE.Mesh(new THREE.CircleGeometry(0.325, 20), wineMat);
  wine.rotation.x = -Math.PI / 2;
  g.add(wine);

  /** 0 = 空，1 = 满 */
  g.setFill = (t) => {
    const k = Math.max(0, Math.min(1, t));
    wine.position.y = 0.02 + k * 0.17;
    // 液面越满，半径越大（碗是敞口的）
    const r = 0.20 + k * 0.125;
    wine.scale.setScalar(r / 0.325);
  };
  g.setFill(0);

  g.position.set(x, y, z);
  return g;
}

/* ==================== 落英 ==================== */

/**
 * 落英粒子场。
 *
 * 花瓣跟随相机循环重生，所以整条路上都在落英，而不必真的铺满几百米。
 * 用 InstancedMesh 一次绘制；每个花瓣带自己的下落速度、摆幅和自转，
 * 才不会像一群同步下坠的纸片。
 */
export function makePetals(count, seed = 771) {
  const rnd = mulberry32(seed);
  const geo = new THREE.PlaneGeometry(0.17, 0.125);
  /*
   * 用不受光照影响的材质。
   * 花瓣是平面，朝向背光时用 standard 材质会变暗，
   * 远看就成了黑色的小飞虫，而不是花瓣。
   * 亮度恒定，再叠一点轻微的自发光感。
   */
  const mat = new THREE.MeshBasicMaterial({
    color: 0xf7dbe6,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;

  const SPAN = 62;          // 相机前后覆盖范围
  const WIDE = 54;          // 横向散布
  const HIGH = 20;          // 垂直散布

  const data = [];
  for (let i = 0; i < count; i++) {
    data.push({
      x: (rnd() - 0.5) * WIDE,
      y: rnd() * HIGH,
      z: 14 - rnd() * SPAN,
      vy: -(0.30 + rnd() * 0.55),
      sway: 0.6 + rnd() * 1.5,
      phase: rnd() * Math.PI * 2,
      spin: (rnd() - 0.5) * 1.8,
      s: 0.75 + rnd() * 0.7,
    });
  }

  mesh.userData = {
    data, SPAN, WIDE, HIGH, rnd,
    m: new THREE.Matrix4(), q: new THREE.Quaternion(),
    e: new THREE.Euler(), pos: new THREE.Vector3(), scl: new THREE.Vector3(),
    density: 1,
  };
  return mesh;
}

/**
 * 推进花瓣。
 * @param {number} density 0~1，本幕的密度（甬道里给 0）
 */
export function updatePetals(mesh, dt, camera, time, density = 1) {
  const u = mesh.userData;
  const d = u.data;
  const { m, q, e, pos, scl, SPAN, WIDE, HIGH, rnd } = u;
  const camZ = camera.position.z;
  const camX = camera.position.x;
  u.density = density;

  // 密度为 0 时整批淡出，不再逐粒子计算
  mesh.material.opacity = 0.95 * density;
  if (density <= 0.001) { mesh.visible = false; return; }
  mesh.visible = true;

  const alive = Math.floor(d.length * density);

  for (let i = 0; i < d.length; i++) {
    const p = d[i];

    // 超出本幕密度的粒子收起来（缩小到不可见），省掉分支成本
    if (i >= alive) {
      scl.setScalar(0.0001);
      m.compose(pos.set(camX, -50, camZ - 5), q.identity(), scl);
      mesh.setMatrixAt(i, m);
      continue;
    }

    p.y += p.vy * dt;

    // 落到地面以下，或跑出相机覆盖范围 → 回收重生
    if (p.y < -0.5) p.y = HIGH * (0.72 + rnd() * 0.28);
    if (p.z > camZ + 16 || p.z < camZ - SPAN) p.z = camZ + 14 - rnd() * SPAN;
    // 横向也跟随相机，免得走远了就没花瓣
    if (Math.abs(p.x - camX) > WIDE * 0.6) p.x = camX + (rnd() - 0.5) * WIDE;

    const px = p.x + Math.sin(time * p.sway + p.phase) * 1.1;
    const pz = p.z + Math.cos(time * p.sway * 0.8 + p.phase) * 0.6;
    pos.set(px, p.y, pz);

    /*
     * 太贴近镜头的花瓣要收掉。
     * 不然会有一片糊满半个屏幕，像贴了张白纸。
     */
    const dNear = Math.hypot(px - camX, p.y - camera.position.y, pz - camZ);
    const near = dNear < 3.2 ? Math.max(0.001, dNear / 3.2) : 1;

    e.set(time * p.spin, p.phase + time * 0.5, time * p.spin * 0.7);
    q.setFromEuler(e);
    scl.setScalar(p.s * near);
    m.compose(pos, q, scl);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

export { thatchMaterial };
