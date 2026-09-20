/**
 * 八幕 —— 每一幕一个动作，八个动作各不相同。
 *
 * 设计原则：
 *   1. 不出原文。文字只做操作提示，画面和手感承担全部表达。
 *   2. 每一幕的手部动作必须不同，不能八幕都在点同一个东西。
 *   3. 动作要有"过"或"差一点"的可能 —— 有失败风险的才算在玩。
 *
 *   一 · 缘溪行    拖动撑篙，重复三次，船一截截向前
 *   二 · 逢桃花林  左右拨开垂枝，视野一分分开阔
 *   三 · 得一山    把视线对准石缝，越盯光越亮
 *   四 · 豁然开朗  按住不放侧身挤过去，越挤越亮
 *   五 · 桃花源    按住注酒，满则溢，须在碗沿收手
 *   六 · 设酒杀鸡  端起酒碗，递到客人手边，中途松手则退回
 *   七 · 不知有汉  高下取势，把水引到田里（三项制）
 *   八 · 不复得路  亲手插下记号，再看着雾把它们抹掉
 *
 * 每幕形状：
 *   { id, kind, camera, build(g, api), tick(dt, api), after }
 * build 用 api.action(...) 起手，api.st 挂本幕可变状态。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  makeGround, makeStream, makeWater, makeSky, makeDistantRanges,
  makeGrove, makeBamboo, makeCottage, makeBoat, makeBridge, makeRocks,
  makeCliff, makeJar, makeTable, makeBasket, makeVillager, makeBowl,
  streamCenter, buildTree, assembleGrove,
} from '../world/piece.js';
import { groundMaterial, rockMaterial } from '../materials.js';
import { mulberry32 } from '../world/util.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * 沿岸种树：x 跟着河道中心线走，再向外散开。
 * 用固定 xFrom/xTo 会让两岸排成两条直线，河一弯就露馅。
 */
function makeGroveAlong({ count, side, seed, near = 3.6, far = 34,
                           zFrom = -96, zTo = 16, scale = 1, clear = null }) {
  const rnd = mulberry32(seed);
  const wood = [];
  const flowers = [];
  for (let i = 0; i < count; i++) {
    const z = zFrom + rnd() * (zTo - zFrom);
    const off = near + Math.pow(rnd(), 1.5) * (far - near);
    const x = streamCenter(z) + side * off;

    /*
     * 镜头净空：别让树长在相机跟前。
     * 固定机位下，一棵贴着镜头的树会挡住三分之一画面 ——
     * 这不叫"取景"，叫挡视线。
     */
    if (clear && Math.hypot(x - clear[0], z - clear[2]) < clear[3]) continue;

    buildTree(wood, flowers, {
      x, y: 0, z,
      rotY: rnd() * Math.PI * 2,
      scale: (1.0 + rnd() * 0.45) * scale,
      rnd,
    });
  }
  return assembleGrove(wood, flowers, seed);
}

function baseScape(g, seedOffset = 0) {
  const sky = makeSky();
  g.add(sky);
  g.add(makeDistantRanges(20 + seedOffset));
  return sky;
}

/* ============================================================
 * 一 · 缘溪行 —— 拖动撑篙
 * ============================================================ */
const river = {
  id: 'river',
  kind: '撑篙',
  // 斜后视角：正对船尾会把它看成一个方盒子
  camera: { pos: [7.5, 3.6, 12], look: [-0.8, 0.9, -20], fov: 54 },

  build(g, api) {
    baseScape(g, 0);
    g.add(makeGround({ w: 260, d: 340, seg: 110, amp: 0.5, seed: 5, color: 0x6b7462,
      river: { bed: 7.2, bank: 11, depth: 0.45 } }));

    const stream = makeStream({ len: 320, half: 2.8, zFrom: 40 });
    stream.position.y = 0.06;
    g.add(stream);

    // 两岸：随船前进整体后退，做出行进感
    const banks = new THREE.Group();
    banks.add(makeGroveAlong({ count: 24, side: -1, seed: 101, clear: [0, 0, 12, 10] }));
    banks.add(makeGroveAlong({ count: 22, side: 1, seed: 102, clear: [0, 0, 12, 10] }));
    banks.add(makeRocks({ count: 24, xFrom: -24, xTo: 24, zFrom: -80, zTo: 12, seed: 401, scale: 0.8 }));
    g.add(banks);

    // 落在河道中心线上，否则会浮在岸上
    const boat = makeBoat(streamCenter(3.5), 0.14, 3.5, Math.PI * 0.78);
    g.add(boat);

    // 竹篙：随拖动倾斜，是唯一的"操作部件"
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 5.4, 6),
      new THREE.MeshStandardMaterial({ color: 0xa08c68, roughness: 0.9 }),
    );
    pole.position.set(0.8, 1.5, 3.9);
    g.add(pole);

    // 水纹：每撑一篙荡开一圈
    const rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.62, 30),
        new THREE.MeshBasicMaterial({
          color: 0xe8f0f4, transparent: true, opacity: 0, side: THREE.DoubleSide,
          depthWrite: false, fog: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.1, 3);
      m.userData.t = 999;
      g.add(m);
      rings.push(m);
    }

    Object.assign(api.st, { boat, pole, banks, stream, rings, strokes: 0, dist: 0 });

    const stroke = () => {
      const { strokes } = api.st;
      if (strokes >= 3) { api.hint(''); api.finish(); return; }
      api.action({
        kind: 'drag',
        dir: [-1, 1],
        need: 165,
        anchor: api.st.pole.position,
        hint: `按住鼠标向左下拖动 · 撑一篙（${strokes} / 3）`,
        onDone() {
          api.st.strokes++;
          const free = api.st.rings.find((r) => r.userData.t > 1.6);
          if (free) free.userData.t = 0;
          stroke();
        },
      });
    };
    stroke();
  },

  tick(dt, api) {
    const { st, ctl } = api;

    // 竹篙随拖动倾摆
    const lean = ctl.holding ? -0.55 + ctl.progress * 0.4 : -0.2;
    st.pole.rotation.z = lerp(st.pole.rotation.z, lean, Math.min(1, dt * 9));
    st.pole.rotation.x = -0.42 + ctl.progress * 0.32;

    // 船一截截向前
    st.dist = lerp(st.dist, st.strokes * 9, Math.min(1, dt * 1.7));
    const z = 3.5 - st.dist;
    st.boat.position.z = z;
    st.boat.position.x = streamCenter(z);
    st.pole.position.z = z + 0.4;
    st.pole.position.x = streamCenter(z) + 0.8;
    st.banks.position.z = st.dist;
    // 几何体已在 makeStream 里定好位，这里只叠加行进量。
    // 之前写成 -100 + dist，每帧把水面推回原地，河就看不见了。
    st.stream.position.z = st.dist;

    // 水纹扩散
    for (const r of st.rings) {
      if (r.userData.t > 1.6) { r.material.opacity = 0; continue; }
      r.userData.t += dt;
      const t = r.userData.t;
      r.scale.setScalar(1 + t * 5.5);
      r.material.opacity = 0.5 * (1 - t / 1.6);
      r.position.z = z + 0.3;
    }
  },

};

/* ============================================================
 * 二 · 逢桃花林 —— 拨开垂枝
 * ============================================================ */
const grove = {
  id: 'grove',
  kind: '拨枝',
  camera: { pos: [0, 2.3, 11], look: [0, 2.6, -22], fov: 56 },

  build(g, api) {
    baseScape(g, 1);
    g.add(makeGround({ w: 220, d: 300, seg: 104, amp: 0.4, seed: 9, color: 0x67705c,
      river: { bed: 7.2, bank: 11, depth: 0.45 } }));

    const stream = makeStream({ len: 300, half: 2.9, zFrom: 40 });
    stream.position.y = 0.06;
    g.add(stream);

    g.add(makeGroveAlong({ count: 56, side: -1, seed: 201, near: 4.5, clear: [0, 0, 11, 11] }));
    g.add(makeGroveAlong({ count: 54, side: 1, seed: 202, near: 4.5, clear: [0, 0, 11, 11] }));
    g.add(makeBridge(0, -34, 0, 909));

    /*
     * 挡在船前的三丛垂枝。
     * 玩家看到多少，取决于自己拨开了多少 ——
     * 拨枝是本幕唯一的动作，但每一次都立刻改变画面。
     */
    const boughs = [];
    const spots = [
      { x: -4.8, z: -5, side: -1 },
      { x: 4.4, z: -13, side: 1 },
      { x: -3.6, z: -21, side: -1 },
    ];
    for (const [i, s] of spots.entries()) {
      const grp = new THREE.Group();
      const wood = [];
      const rnd = mulberry32(700 + i);

      for (let k = 0; k < 6; k++) {
        const len = 4.8 + rnd() * 3.2;
        const seg = new THREE.CylinderGeometry(0.05, 0.095, len, 5);
        seg.rotateZ(Math.PI / 2 - 0.32 + rnd() * 0.5);
        seg.rotateY(rnd() * 0.7 - 0.35);
        seg.translate(-s.side * len * 0.42, 2.1 + rnd() * 1.7, (rnd() - 0.5) * 1.8);
        wood.push(seg);

        for (let n = 0; n < 5; n++) {
          const blob = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.24 + rnd() * 0.15, 0),
            new THREE.MeshStandardMaterial({
              color: rnd() < 0.5 ? 0xe0899f : 0xf6dfe7,
              roughness: 0.72,
              emissive: new THREE.Color(0xeec2d2),
              emissiveIntensity: 0.24,
            }),
          );
          blob.position.set(
            -s.side * len * (0.45 + rnd() * 0.65),
            2.1 + rnd() * 3.0,
            (rnd() - 0.5) * 2.4,
          );
          grp.add(blob);
        }
      }
      const merged = mergeGeometries(wood, false);
      wood.forEach((x) => x.dispose());
      grp.add(new THREE.Mesh(merged,
        new THREE.MeshStandardMaterial({ color: 0x8d7c66, roughness: 0.92 })));

      grp.position.set(s.x, 0, s.z);
      g.add(grp);
      boughs.push({ grp, side: s.side, opened: 0, home: s.x });
    }

    Object.assign(api.st, { boughs, done: 0 });

    const next = () => {
      const b = api.st.boughs.find((x) => x.opened < 1);
      if (!b) { api.hint(''); api.finish(); return; }
      api.action({
        kind: 'drag',
        dir: b.side < 0 ? [-1, 0] : [1, 0],
        need: 145,
        anchor: new THREE.Vector3(b.home, 2.6, b.grp.position.z),
        hint: `按住鼠标向${b.side < 0 ? '左' : '右'}拖 · 拨开垂枝（${api.st.done} / 3）`,
        onDone() {
          b.opened = 1;
          api.st.done++;
          next();
        },
      });
    };
    next();
  },

  tick(dt, api) {
    for (const b of api.st.boughs) {
      const want = b.home + b.side * 5.6 * b.opened;
      b.grp.position.x = lerp(b.grp.position.x, want, Math.min(1, dt * 2.4));
      b.grp.rotation.z = lerp(b.grp.rotation.z, -b.side * 0.34 * b.opened, Math.min(1, dt * 2.4));
    }
  },

};

/* ============================================================
 * 三 · 得一山 —— 对准石缝
 * ============================================================ */
const cliff = {
  id: 'cliff',
  kind: '觅光',
  camera: { pos: [0, 2.4, 16], look: [0, 4.2, -6], fov: 52 },

  build(g, api) {
    baseScape(g, 2);
    g.add(makeGround({ w: 220, d: 280, seg: 100, amp: 0.7, seed: 13, color: 0x6a7260,
      river: { bed: 7.2, bank: 11, depth: 0.45 } }));

    const stream = makeStream({ len: 230, half: 2.6, zFrom: 30 });
    stream.position.y = 0.06;
    g.add(stream);

    g.add(makeGroveAlong({ count: 19, side: -1, seed: 301, zTo: 10, clear: [0, 0, 16, 11] }));
    g.add(makeGroveAlong({ count: 18, side: 1, seed: 302, zTo: 10, clear: [0, 0, 16, 11] }));

    const c = makeCliff({ seed: 11 });
    c.position.set(0, 0, -10);
    g.add(c);
    g.add(makeBoat(streamCenter(5) - 3.4, 0.14, 5, 0.35));
    g.add(makeRocks({ count: 22, xFrom: -26, xTo: 26, zFrom: -22, zTo: 14, seed: 403, scale: 1.0, color: 0x8e97a0 }));

    // 石缝的光从小变大 —— 玩家看到的，是自己盯出来的
    const { glow, halo } = c.userData;
    glow.scale.setScalar(0.5);
    halo.material.opacity = 0.08;

    Object.assign(api.st, { glow, halo, pushed: 0 });

    api.action({
      kind: 'aim',
      at: new THREE.Vector3(0, 4.6, -9.5),
      radius: 2.6,
      hint: '把鼠标移到石壁的裂缝上，盯住它',
      onDone() { api.hint(''); api.finish(); },
    });
  },

  tick(dt, api) {
    const { st, ctl } = api;
    const p = ease(ctl.progress);
    st.glow.scale.setScalar(0.5 + p * 0.9);
    st.halo.material.opacity = 0.08 + p * 0.6;
    st.halo.scale.setScalar(0.65 + p * 0.55);

    // 盯住之后被光吸过去一点
    st.pushed = lerp(st.pushed, clamp01((p - 0.55) / 0.45), Math.min(1, dt * 1.6));
    api.pushCamera(st.pushed, 3.4);
  },

};

/* ============================================================
 * 四 · 豁然开朗 —— 按住挤过窄口
 * ============================================================ */
const passage = {
  id: 'passage',
  kind: '侧身',
  camera: { pos: [0, 1.7, 9], look: [0, 2.0, -30], fov: 58 },

  build(g, api) {
    g.add(new THREE.Mesh(
      new THREE.BoxGeometry(320, 220, 100),
      new THREE.MeshBasicMaterial({ color: 0x272c33, side: THREE.BackSide, fog: false }),
    ));

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x545b63, roughness: 1.0, flatShading: true, fog: false,
    });
    const rnd = mulberry32(7);

    // 两侧岩壁：必须离开视轴，否则会把光挡死
    const left = new THREE.Group();
    const right = new THREE.Group();
    for (let i = 0; i < 15; i++) {
      const t = i / 14;
      const z = 7 - t * 56;
      const halfW = 3.3 - t * 1.8;     // 越走越窄，才通人
      const h = 9.2 - t * 3.8;
      const w = 3.2 + rnd() * 1.8;
      for (const [side, grp] of [[-1, left], [1, right]]) {
        const geo = new THREE.BoxGeometry(w, h, 5.6);
        geo.rotateZ((rnd() - 0.5) * 0.10);
        geo.translate(side * (halfW + w * 0.42), h / 2 - 0.6, z);
        grp.add(new THREE.Mesh(geo, rockMat));
      }
      const cap = new THREE.Mesh(new THREE.BoxGeometry(9 - t * 3, 2.4, 6.6), rockMat);
      cap.position.set(0, 8.8 - t * 3.0, z);
      left.add(cap);
    }
    g.add(left, right);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(9, 0.8, 76),
      new THREE.MeshStandardMaterial({ color: 0x5b544b, roughness: 1.0, fog: false }),
    );
    floor.position.set(0, -0.4, -18);
    g.add(floor);

    // 尽头的光：口子小，光要亮到溢出
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 3.4),
      new THREE.MeshBasicMaterial({ color: 0xfff6e2, fog: false }),
    );
    glow.position.set(0, 1.8, -48);
    g.add(glow);

    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 10),
      new THREE.MeshBasicMaterial({
        color: 0xffe9bb, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }),
    );
    halo.position.set(0, 1.9, -44);
    g.add(halo);

    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.26 + (i % 3) * 0.12, 0),
        rockMaterial(0x6d7a63),
      );
      m.position.set((i % 2 ? 1 : -1) * (1.2 + (i % 3) * 0.35), 0.08, 5 - i * 3.8);
      m.rotation.set(i * 0.7, i * 1.1, i * 0.5);
      g.add(m);
    }

    Object.assign(api.st, { left, right, glow, halo, floor });

    api.action({
      kind: 'press',
      need: 4.2,
      anchor: new THREE.Vector3(0, 1.9, -46),
      hint: '按住鼠标不放 · 侧身挤过去',
      onDone() { api.hint(''); api.finish(); },
    });
  },

  tick(dt, api) {
    const { st, ctl } = api;
    const p = ctl.progress;      // 用线性进度，挤的过程要"费力"

    api.pushCamera(p, 22);
    st.left.position.x = -p * 1.3;
    st.right.position.x = p * 1.3;

    st.glow.scale.setScalar(0.7 + p * 2.4);
    st.halo.scale.setScalar(0.55 + p * 1.7);
    st.halo.material.opacity = 0.22 + p * 0.6;

    // 越往里越亮，暗盒压不住光了
    st.floor.material.color.setRGB(0.36 + p * 0.32, 0.33 + p * 0.30, 0.29 + p * 0.24);
  },

};

/* ============================================================
 * 五 · 桃花源 —— 按住注酒，满则溢
 * ============================================================ */
const paradise = {
  id: 'paradise',
  kind: '注酒',
  // 从高处俯瞰全境，然后落到席前
  // 站高看全境：这一幕要看的是整片田地屋舍，不是一张案
  camera: { pos: [0, 7.5, 26], look: [0, 1.2, -30], fov: 56 },

  build(g, api) {
    baseScape(g, 3);
    g.add(makeGround({ w: 340, d: 340, seg: 58, amp: 0.45, seed: 17, color: 0xaba576 }));

    // 全境：屋舍、桑竹、良田、美池
    g.add(makeCottage({ x: -30, z: -34, rotY: 0.35, seed: 60, w: 6.6 }));
    g.add(makeCottage({ x: 28, z: -40, rotY: -0.5, seed: 61, w: 6.2 }));
    g.add(makeCottage({ x: -58, z: -52, rotY: 0.9, seed: 62 }));
    g.add(makeCottage({ x: 56, z: -56, rotY: -1.1, seed: 63, w: 5.8 }));

    g.add(makeBamboo({ count: 56, xFrom: -78, xTo: -20, zFrom: -70, zTo: 16, seed: 71 }));
    g.add(makeBamboo({ count: 46, xFrom: 22, xTo: 78, zFrom: -70, zTo: 14, seed: 72 }));
    g.add(makeGrove({ count: 20, xFrom: -70, xTo: -18, zFrom: -76, zTo: 12, seed: 73, scale: 0.95 }));
    g.add(makeGrove({ count: 18, xFrom: 20, xTo: 70, zFrom: -76, zTo: 10, seed: 74, scale: 0.95 }));

    const pond = makeWater({ w: 30, d: 18 });
    pond.position.set(-36, 0.5, 4);
    g.add(pond);

    for (let i = 0; i < 12; i++) {
      const f = new THREE.Mesh(
        new THREE.PlaneGeometry(11 + (i % 3) * 4, 8 + (i % 2) * 4),
        groundMaterial(0xa8a678),
      );
      f.rotation.x = -Math.PI / 2;
      f.position.set(-24 + (i % 4) * 17, 0.07, 14 + Math.floor(i / 4) * 15);
      g.add(f);
    }

    // 席前的案与碗 —— 本幕的操作部件
    g.add(makeTable(0, 0, -9, 0.22, 31));
    g.add(makeJar(-3.4, 0, -7.6, 21));
    g.add(makeJar(-4.6, 0, -10.2, 23));
    g.add(makeBasket(3.6, 0, -7.0, 41));
    g.add(makeVillager(-3.0, 0, -11.4, 1.2, 54, 1.26));
    g.add(makeVillager(2.8, 0, -11.8, -1.0, 55, 1.2));
    g.add(makeVillager(7.0, 0, -8.4, -1.6, 56, 1.15));

    const bowl = makeBowl(0.5, 0.78, -8.6);
    g.add(bowl);

    // 酒液溢出的痕迹：几滴落在案上
    const drips = [];
    for (let i = 0; i < 4; i++) {
      const d = new THREE.Mesh(
        new THREE.CircleGeometry(0.09 + i * 0.02, 10),
        new THREE.MeshStandardMaterial({ color: 0xb08c50, roughness: 0.3, transparent: true, opacity: 0 }),
      );
      d.rotation.x = -Math.PI / 2;
      d.position.set(0.5 + (i - 1.5) * 0.22, 0.8, -3.0 + (i - 1.5) * 0.2);
      g.add(d);
      drips.push(d);
    }

    Object.assign(api.st, { bowl, drips, spilled: false, tries: 0 });

    startPour(api);
  },

  tick(dt, api) {
    const { st, ctl } = api;
    // 液位直接由动作进度驱动 —— 手和结果之间不隔一层
    st.bowl.setFill(clamp01(ctl.progress));

    // 溢出后酒迹慢慢洇开
    for (const d of st.drips) {
      const want = st.spilled ? 0.55 : 0;
      d.material.opacity = lerp(d.material.opacity, want, Math.min(1, dt * 2.2));
    }
  },

};

/**
 * 注酒。
 * 满则溢 —— 溢了要擦掉重来。这是全篇唯一有失败可能的动作，
 * 也是"设酒"这件事本身的分量所在。
 */
function startPour(api) {
  const { ctl, st } = api;
  ctl.start({
    kind: 'pour',
    rate: 0.55,
    minFill: 0.62,
    anchor: st.bowl.position,
    hint: '按住鼠标注酒 · 快满时松手',
    onShort() {
      api.hint('太少了 —— 再来');
      setTimeout(() => startPour(api), 900);
    },
    onSpill() {
      st.spilled = true;
      st.tries++;
      api.st.bowl.setFill(0);
      api.hint('溢了 —— 重来一碗');
      setTimeout(() => {
        st.spilled = false;
        if (st.tries >= 3) { api.hint(''); api.finish(); return; }
        startPour(api);
      }, 1500);
    },
    onDone() {
      api.hint('');
      api.finish();
    },
  });
}

/* ============================================================
 * 六 · 设酒杀鸡作食 —— 端起酒碗递过去
 * ============================================================ */
const feast = {
  id: 'feast',
  kind: '递碗',
  camera: { pos: [1.6, 1.9, 3.4], look: [-1.4, 1.0, -6.4], fov: 54 },

  build(g, api) {
    baseScape(g, 4);
    g.add(makeGround({ w: 240, d: 240, seg: 40, amp: 0.3, seed: 19, color: 0xb0a878 }));
    g.add(makeCottage({ x: -14, z: -14, rotY: 0.7, seed: 61, w: 7.4, d: 5.6 }));

    g.add(makeTable(0.2, 0, -5.2, 0.22, 31));
    g.add(makeJar(-3.0, 0, -3.2, 21));
    g.add(makeJar(2.0, 0, -7.0, 22));
    g.add(makeBasket(4.2, 0, -2.6, 41));
    g.add(makeBamboo({ count: 20, xFrom: -50, xTo: -24, zFrom: -32, zTo: 12, seed: 75 }));

    // 主人与客
    const host = makeVillager(-3.6, 0, -7.0, 1.1, 54, 1.3);
    const guest = makeVillager(2.8, 0, -7.6, -0.9, 55, 1.24);
    g.add(host, guest);

    // 碗：从案上端起，递到客人手边
    const bowl = makeBowl(-0.6, 0.78, -4.6);
    g.add(bowl);
    // 已注满的样子
    bowl.setFill(0.92);

    const home = new THREE.Vector3(-0.6, 0.78, -4.6);
    const hand = new THREE.Vector3(2.10, 1.05, -7.1);   // 客人身前

    Object.assign(api.st, { bowl, home, hand, delivered: false, snapping: false });

    api.action({
      kind: 'carry',
      from: home,
      to: hand,
      radius: 1.7,
      grabRadius: 1.5,
      hint: '按住酒碗端起来 · 送到客人手边再松手',
      onMove(x, y, z) {
        api.st.bowl.position.set(x, y, z);
      },
      onSnap(on) { api.st.snapping = on; },
      onDone() {
        api.st.delivered = true;
        api.hint('');
        api.finish();
      },
    });
  },

  tick(dt, api) {
    const { st } = api;
    // 交付后碗稳住、略微倾斜，像真的交到了手上
    if (st.delivered) {
      st.bowl.position.lerp(st.hand, Math.min(1, dt * 3));
      st.bowl.rotation.z = lerp(st.bowl.rotation.z, -0.18, Math.min(1, dt * 3));
    }
    // 对准目标时碗边泛一点暖光，做吸附感
    const want = st.snapping && !st.delivered ? 0.5 : 0;
    st.bowl.traverse((o) => {
      if (o.material?.emissive) {
        o.material.emissiveIntensity = lerp(o.material.emissiveIntensity ?? 0, want, Math.min(1, dt * 6));
      }
    });
  },

};

/* ============================================================
 * 七 · 不知有汉 —— 高下取势，引水入田
 * ============================================================ */
const history = {
  id: 'history',
  kind: '引水',
  camera: { pos: [0, 4.6, 20], look: [0, 1.0, -16], fov: 52 },

  build(g, api) {
    baseScape(g, 5);
    g.add(makeGround({ w: 280, d: 300, seg: 50, amp: 0.32, seed: 23, color: 0xaaa476 }));
    g.add(makeCottage({ x: -26, z: -40, rotY: 0.5, seed: 62, w: 7.0 }));
    g.add(makeCottage({ x: 28, z: -46, rotY: -0.6, seed: 63, w: 6.6 }));
    g.add(makeBamboo({ count: 30, xFrom: -66, xTo: -26, zFrom: -52, zTo: 10, seed: 76 }));
    g.add(makeGrove({ count: 14, xFrom: 26, xTo: 64, zFrom: -54, zTo: 8, seed: 77 }));

    /*
     * 一列田畦，从近到远依次抬高。
     * 玩家要相邻两块之间点一下，把水从下一块引到上一块。
     * 顺序错了水倒流，不涨反退 —— 有正误的动作才是玩法。
     */
    const beds = [];
    for (let i = 0; i < 5; i++) {
      const z = -2 - i * 6.6;
      const w = 12 + (i % 2) * 3;
      const bed = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.7 + i * 0.26, 5.4),
        groundMaterial(i % 2 ? 0x9a9a68 : 0x8f9060),
      );
      bed.position.set(0, (0.7 + i * 0.26) / 2 - 0.35, z);
      bed.receiveShadow = true;
      g.add(bed);
      beds.push({ mesh: bed, z, top: 0.7 + i * 0.26 - 0.35, i });
    }

    // 水源：最远处那口小池
    const spring = makeWater({ w: 7, d: 5 });
    spring.position.set(0, 1.72, -2 - 4 * 6.6 - 5.6);
    g.add(spring);

    // 每一块田上一道水光，引到才亮
    const sheets = [];
    for (const b of beds) {
      const s = new THREE.Mesh(
        new THREE.PlaneGeometry(11 + (b.i % 2) * 3, 5.0),
        new THREE.MeshBasicMaterial({
          color: 0x9fc0cc, transparent: true, opacity: 0, depthWrite: false,
        }),
      );
      s.rotation.x = -Math.PI / 2;
      s.position.set(0, b.top + 0.06, b.z);
      g.add(s);
      sheets.push(s);
    }

    Object.assign(api.st, { beds, sheets, irrigated: 0 });

    api.action({
      kind: 'mark',
      need: 5,
      resolve: () => api.groundPoint(40),
      hint: '从最远那块起，依次点田埂 · 把水引下来（0 / 5）',
      onHit(n) {
        // 第 n 次点击对应从远到近的第 n 块田：n=1 → 最远的那块
        const idx = 5 - n;
        const bed = api.st.beds[idx];
        if (bed && !bed.watered) {
          bed.watered = true;
          api.st.irrigated++;
          api.hint(`从最远那块起，依次点田埂 · 把水引下来（${api.st.irrigated} / 5）`);
        }
      },
      onDone() { api.hint(''); api.finish(); },
    });
  },

  tick(dt, api) {
    const { st } = api;
    // 水从远处一层层漫下来 —— 顺序对了才连成一片
    st.sheets.forEach((s, i) => {
      const bed = st.beds[4 - i];
      const want = bed?.watered ? 0.62 : 0;
      s.material.opacity = lerp(s.material.opacity, want, Math.min(1, dt * 1.8));
    });
  },

};

/* ============================================================
 * 八 · 不复得路 —— 亲手做记号，再看它消失
 * ============================================================ */
const loss = {
  id: 'loss',
  kind: '志路',
  // 朝向来路（+z，船停的方向）。这一幕本身就是"回望"，
  // 所以镜头从一开始就看着走过的路，记号就插在眼前。
  camera: { pos: [0.6, 2.4, -14], look: [0.2, 1.5, 8], fov: 54 },

  build(g, api) {
    baseScape(g, 6);
    g.add(makeGround({ w: 240, d: 300, seg: 104, amp: 0.5, seed: 29, color: 0x727a64,
      river: { bed: 7.2, bank: 11, depth: 0.45 } }));

    const stream = makeStream({ len: 300, half: 2.7, zFrom: 52 });
    stream.position.y = 0.06;
    g.add(stream);
    g.add(makeGroveAlong({ count: 24, side: -1, seed: 801, zFrom: -34, zTo: 44, scale: 0.9, clear: [0.6, 0, -14, 10] }));
    g.add(makeGroveAlong({ count: 22, side: 1, seed: 802, zFrom: -34, zTo: 44, scale: 0.9, clear: [0.6, 0, -14, 10] }));
    g.add(makeBoat(streamCenter(13) + 5.0, 0.14, 13, 0.5));

    /*
     * 记号。这一幕的全部力量在于：你先花力气把它们一个个插下去，
     * 然后什么也做不了，看着雾把它们抹掉。
     * 所以"做"必须是有付出、可累计的动作，不能是一次点击。
     */
    /*
     * 记号不预设位置 —— 在哪儿点，就插在哪儿。
     *
     * 之前是五根固定位置的牌子，玩家点哪儿都一样，
     * 完全看不出那是自己的动作。现在点击会打到地面，
     * 牌子就立在落点，路径由玩家自己走出。
     */
    const marks = [];
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a7a5c, roughness: 0.95 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xbcac86, roughness: 0.9 });

    function plantAt(p) {
      const grp = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.5, 0.16), woodMat);
      post.position.y = 0.75;
      post.castShadow = true;
      grp.add(post);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.36, 0.06), plateMat);
      plate.position.y = 1.42;
      grp.add(plate);
      // 稍微随机朝向，像随手插的
      grp.position.set(p.x, 0, p.z);
      grp.rotation.y = (marks.length * 1.7) % 1.2 - 0.6;
      grp.scale.setScalar(0.01);
      g.add(grp);
      // 倒向在插下时就定好 —— 中途改主意会让牌子在倒的过程中扭一下
      marks.push({ grp, planted: 1, gone: 0, fall: 0, tilt: marks.length % 2 ? 1 : -1 });
    }

    Object.assign(api.st, { marks, forgetting: false, fog: 0 });

    api.action({
      kind: 'mark',
      need: 5,
      // 把鼠标位置投到地面；点天空或太远处返回 null，那一下不算
      resolve: () => api.groundPoint(30),
      hint: '在地上的路旁点五下 · 插下记号（0 / 5）',
      onHit(n, pt) {
        if (pt) plantAt(pt);
        api.hint(`在地上的路旁点五下 · 插下记号（${n} / 5）`);
      },
      onDone() {
        api.hint('');
        // 先站定两秒，让玩家看清自己插了什么，再让雾上来
        setTimeout(() => startForget(api), 2200);
      },
    });
  },

  tick(dt, api) {
    const { st } = api;
    for (const m of st.marks) {
      /*
       * 生根：从 0.01 长到 1。
       * mark 的 grp 原点是地面（y=0），所以缩放是"从地里钻出来"。
       */
      const grow = m.planted ? 1 : 0.01;
      const k = Math.min(1, dt * 3.2);
      m.grp.scale.x = lerp(m.grp.scale.x, grow, k);
      m.grp.scale.z = m.grp.scale.x;

      if (m.gone > 0) {
        /*
         * 倒了。
         *
         * 用一个单调推进的进度 m.fall 统一驱动旋转、下沉、缩高 ——
         * 之前是 `rotation.z += gone * dt`，而 gone 一旦设上就是常量，
         * 于是牌子会越转越快、永不停下来，看着像陀螺。
         * 而且 scale.y 每帧被 scale.x 覆盖，"矮下去"根本没生效。
         *
         * 有终点的动作必须用「目标值 + 缓动」，不能用「每帧累加」。
         */
        m.fall = Math.min(1, (m.fall ?? 0) + dt * m.gone * 0.55);
        const e = m.fall * m.fall * (3 - 2 * m.fall);   // smoothstep

        // 倒向随机一侧（插下时就定好，免得中途改主意看着别扭）
        m.grp.rotation.z = (m.tilt ?? 1) * e * 1.35;
        // 高度塌下去，同时整体沉入地面
        m.grp.scale.y = m.grp.scale.x * Math.max(0.04, 1 - e * 0.92);
        m.grp.position.y = -e * 0.55;
      } else {
        m.grp.scale.y = m.grp.scale.x;
      }
    }
    if (st.forgetting) api.setFog(st.fog);
  },

};

/**
 * 做完记号之后：回望。
 * 这一段不需要玩家操作 —— 能做的已经做完了，现在只能看着。
 * 雾缓缓涌上来，记号一根根矮下去。
 */
function startForget(api) {
  const { st, ctl } = api;
  ctl.clear();
  api.hint('回头看看来时的路');
  st.forgetting = true;

  /*
   * 不转身。这一幕的机位从一开始就朝向来路，
   * 记号就插在眼前 —— 玩家看着自己亲手插下的东西被雾抹掉，
   * 比"转身才发现不见了"更直接。
   */

  let t = 0;
  let step = 0;
  const steps = [
    { at: 3.0, fn: () => { st.marks[0].gone = 0.5; } },
    { at: 7.0, fn: () => { st.marks[1].gone = 0.6; st.marks[2].gone = 0.4; } },
    { at: 11.0, fn: () => { st.marks.forEach((m) => (m.gone = Math.max(m.gone, 0.6))); } },
    { at: 16.0, fn: () => { st.marks.forEach((m) => (m.gone = 0.85)); } },
    { at: 22.0, fn: () => { ctl.clear(); api.hint(''); api.finish(true); } },
  ];

  const timer = setInterval(() => {
    t += 0.25;
    st.fog = Math.min(1, t / 19);
    while (step < steps.length && t >= steps[step].at) {
      steps[step].fn();
      step++;
    }
    if (step >= steps.length) clearInterval(timer);
  }, 250);
  api.timer = timer;
}

export const ACTS = [river, grove, cliff, passage, paradise, feast, history, loss];
