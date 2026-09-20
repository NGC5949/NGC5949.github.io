/**
 * 入口 —— 八幕，每幕一个动作。
 *
 * 不出原文。文字只做操作提示；画面与手感承担全部表达。
 * 玩家每一幕都要真的动手：撑篙、拨枝、觅光、侧身、注酒、递碗、引水、志路。
 */
import * as THREE from 'three';
import { PostFX } from './postfx.js';
import { Atmosphere } from './atmosphere.js';
import { ActionController } from './actions.js';
import { makePetals, updatePetals } from './world/piece.js';
import { POSTFX, ATMOS } from './tokens.js';
import { ACTS } from './acts/scenes.js';

const canvas = document.getElementById('scene');
const cursorEl = document.getElementById('cursor');
const titleEl2 = document.getElementById('title');
const endingEl = document.getElementById('ending');
const hintEl = document.getElementById('hint');
const meterEl = document.getElementById('meter');
const meterFill = document.getElementById('meterFill');
const nextEl = document.getElementById('next');
const titleEl = document.getElementById('actTitle');

const DEBUG = new URLSearchParams(location.search).has('debug');

/* ---------------- 渲染器 ---------------- */
const renderer = new THREE.WebGLRenderer({
  canvas, antialias: false, powerPreference: 'high-performance',
  stencil: false, preserveDrawingBuffer: DEBUG,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  POSTFX.fov, window.innerWidth / window.innerHeight, 0.1, 2000,
);

const atmosphere = new Atmosphere(scene, renderer);
const postfx = new PostFX(renderer, scene, camera);
const ctl = new ActionController(camera);

/* ---------------- 尺寸 ---------------- */
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  postfx.setSize(w, h);
}
window.addEventListener('resize', resize);

/* ---------------- 鼠标 ---------------- */
const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
const ctrlNdc = { x: 0, y: 0 };
window.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  ctrlNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  ctrlNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
}, { passive: true });

/* ---------------- 动作指示环 ---------------- */
/*
 * 固定机位下，可交互的物件可能只是画面里的一个小点，
 * 玩家不知道手该往哪儿放。这里用一个缓慢呼吸的光环标出它。
 *
 * 只标位置，不写文字 —— 指示"这里可以动"，
 * 具体怎么动交给底部的操作提示。
 */
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.34, 0.44, 36),
  new THREE.MeshBasicMaterial({
    color: 0xfff0d0, transparent: true, opacity: 0.75,
    side: THREE.DoubleSide, depthWrite: false, depthTest: false, fog: false,
  }),
);
marker.renderOrder = 999;
marker.visible = false;
scene.add(marker);

/** 当前动作该在哪儿显示指示环 */
function markerAnchor() {
  const a = ctl.action;
  if (!a || a.done) return null;
  // 通用锚点优先 —— 各幕自己指定该指哪儿
  if (a.anchor) return a.anchor;
  if (a.at) return a.at;               // aim / answer 的选项
  if (a.from) return a.from;            // carry 的起点（碗）
  return null;                          // mark 随处可点，不标
}

/* ---------------- 落英 ---------------- */
/*
 * 花瓣场常驻，不随幕重建 —— 花瓣一直在飘，换幕只是密度变了。
 * 每幕重建的话，转场时会看到花瓣整批"跳"一下。
 */
const petals = makePetals(2200, 771);
scene.add(petals);

/* ---------------- 分幕状态 ---------------- */
let sceneGroup = null;
let actIndex = 0;
let act = null;
let busy = false;
let started = false;   // 是否已入卷（开始幕之前不接受输入）
let fade = 1;
let fadeTarget = 1;

const waterMats = [];      // 本幕的水面材质
let baseCamera = null;     // 本幕机位，动作会在其上叠加位移

/* ================= 一幕的接口 ================= */
// build 拿到的 api —— 让每一幕能起动作、报进度、推进
function makeApi() {
  // 先建对象，再补方法 —— action() 里要调用 hint()，需要拿到 api 自身
  const api = {
    st: {},                                   // 本幕可变状态
    ctl,
    camera,
    /**
     * 起一个动作。
     * 顺手把动作自带的 hint 显示出来 —— 之前只存不显，
     * 结果每一幕开始时底部都是空的，玩家不知道该干什么。
     */
    action: (a) => {
      ctl.start(a);
      if (a.hint) api.hint(a.hint);
      return a;
    },
    /**
     * 把当前鼠标位置投到地面上，返回世界坐标；没打中就返回 null。
     * 用 y=0 平面求交，不做真射线 —— 地面本身就是起伏的坡，
     * 逐三角求交既慢又没必要，做记号只需落个大概位置。
     */
    groundPoint: (limit = 26) => {
      const v = new THREE.Vector3(ctrlNdc.x, ctrlNdc.y, 0.5).unproject(camera);
      v.sub(camera.position).normalize();
      if (Math.abs(v.y) < 1e-4) return null;
      const t = -camera.position.y / v.y;
      if (t <= 0) return null;
      const p = camera.position.clone().addScaledVector(v, t);
      // 太远的点不要（等于点在天空或远山上）
      if (camera.position.distanceTo(p) > limit) return null;
      return p;
    },
    /** 更新底部操作提示 */
    hint: (s) => { hintEl.textContent = s || ''; hintEl.classList.toggle('on', !!s); },
    /** 一幕做完。auto=true 表示立刻推进下一幕（终章用） */
    finish: (auto = false) => { markReady(auto); },
    /**
     * 让镜头沿视轴推近。
     * 不要直接改 camera.position —— 主循环的"呼吸"每帧会把机位拉回基准，
     * 两者会互相打架。所有机位变化都通过这里表达。
     * @param {number} amount 0~1
     * @param {number} [dist] 推进的最大距离
     */
    pushCamera: (amount, dist = 3.2) => {
      baseCamera.push = amount;
      baseCamera.pushDist = dist;
    },
    /**
     * 转身回望。
     * 不要直接改 camera.lookAt —— 主循环每帧都会重设视线。
     * @param {number} angle 转多少弧度（PI 即完全转身）
     * @param {number} [dur] 转多久
     */
    turnTo: (angle, dur = 6) => {
      baseCamera.turn = { angle, dur, t: 0 };
    },
    /** 追加雾（第八幕回望用） */
    setFog: (t) => {
      atmosphere.setFogBoost(1 + t * 1.5, 0xdfe4ea, t * 0.72);
    },
  };
  return api;
}

/* ---------------- 构建一幕 ---------------- */
function buildAct(index) {
  if (sceneGroup) {
    scene.remove(sceneGroup);
    disposeTree(sceneGroup);
    sceneGroup = null;
  }
  ctl.clear();
  waterMats.length = 0;
  atmosphere.skyMat = null;
  atmosphere.setFogBoost(1, null, 0);

  act = ACTS[index];
  actIndex = index;
  sceneGroup = new THREE.Group();
  scene.add(sceneGroup);

  const api = makeApi();
  act._api = api;
  act.build(sceneGroup, api);

  // 机位
  const cam = act.camera;
  camera.fov = cam.fov ?? POSTFX.fov;
  camera.updateProjectionMatrix();
  camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
  camera.lookAt(cam.look[0], cam.look[1], cam.look[2]);
  baseCamera = { pos: cam.pos.slice(), look: cam.look.slice(), push: 0, pushDist: 0 };

  // 氛围
  const a = ATMOS[act.id];
  if (a) atmosphere.snapAct(a);

  // 水面材质与天空
  sceneGroup.traverse((o) => {
    if (o.userData.waterMat) waterMats.push(o.userData.waterMat);
    if (!atmosphere.skyMat && o.material?.uniforms?.uTop && o.material?.uniforms?.uBottom) {
      atmosphere.registerSky(o);
    }
  });

  // 幕题（只作导航，不复述原文）
  titleEl.textContent = `${index + 1} · ${act.kind}`;
  titleEl.classList.add('on');
  setTimeout(() => titleEl.classList.remove('on'), 2600);

  setReady(false);
}

/** 释放一幕占用的 GPU 资源 */
function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m.dispose();
    }
  });
}

/* ---------------- 完成与推进 ---------------- */
let canAdvance = false;

function setReady(on) {
  canAdvance = on;
  nextEl.classList.toggle('ready', on && !busy);
}

/**
 * 一幕的动作做完了。
 * @param {boolean} [auto] 是否直接推进下一幕
 *
 * 最后一幕用 auto：记号一根根被雾吃掉之后，再让玩家去点「展卷」
 * 是把人从那个情境里拽出来。这一幕该自己收束。
 */
function markReady(auto = false) {
  ctl.clear();
  hintEl.classList.remove('on');
  setReady(true);
  if (auto) setTimeout(() => advance(), 1400);
}

async function advance() {
  if (busy || !canAdvance) return;
  busy = true;
  setReady(false);
  clearTimers();

  // 最后一幕交给终章处理淡出，别在这儿先淡一遍
  if (actIndex >= ACTS.length - 1) {
    await runEnding();
    busy = false;
    return;
  }

  fadeTarget = 0;
  await wait(1400);

  buildAct(actIndex + 1);
  fadeTarget = 1;
  await wait(500);
  busy = false;
}

/** 终章：不留文字，只把画面交给雾 */
async function runEnding() {
  /*
   * 终章不重跑最后一幕 —— 玩家刚做完记号、看过它们倒下，
   * 再来一遍反而把那个余韵冲掉了。
   * 直接把画面缓缓沉入宣纸，结束幕从这层纸里浮出来。
   */
  nextEl.classList.remove('ready');
  nextEl.classList.remove('finished');
  hintEl.classList.remove('on');
  // 画面缓缓沉入宣纸，结束幕从这层纸里浮出来
  fadeTarget = 0;
  await wait(3600);
  endingEl.classList.remove('gone');
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 第八幕用定时器推进回望，切幕时要清掉 */
function clearTimers() {
  for (const a of ACTS) if (a._api?.timer) { clearInterval(a._api.timer); a._api.timer = null; }
}

/* ---------------- 交互 ---------------- */
nextEl.addEventListener('click', advance);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    advance();
  }
});

/* ---------------- 主循环 ---------------- */
const clock = new THREE.Clock();
let t = 0;
const _look = new THREE.Vector3();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;

  if (fade !== fadeTarget) {
    const k = 1 - Math.pow(0.004, dt);
    fade += (fadeTarget - fade) * k;
    if (Math.abs(fade - fadeTarget) < 0.004) fade = fadeTarget;
    postfx.setFade(fade);
  }

  for (const m of waterMats) m.uniforms.uTime.value = t;

  // 落英：密度随幕变化，甬道里几乎没有
  const petalDensity = act ? (ATMOS[act.id]?.petals ?? 0.5) : 0.5;
  updatePetals(petals, dt, camera, t, petalDensity);

  // 动作推进 —— 入卷之前不响应
  if (!busy && started && act) ctl.update(dt);

  // 极缓的呼吸 + 动作带来的推进
  if (act && baseCamera) {
    const drift = Math.sin(t * 0.11) * 0.05;
    const rise = Math.cos(t * 0.083) * 0.04;
    // 沿视轴推近（第三、四幕用），其余幕为 0
    const push = (baseCamera.push ?? 0) * (baseCamera.pushDist ?? 3.2);

    camera.position.x += (baseCamera.pos[0] + drift - camera.position.x) * Math.min(1, dt * 0.9);
    camera.position.y += (baseCamera.pos[1] + rise - camera.position.y) * Math.min(1, dt * 0.9);
    camera.position.z += (baseCamera.pos[2] - push - camera.position.z) * Math.min(1, dt * 1.2);

    // 转身回望：把视线沿水平面转到身后
    const tn = baseCamera.turn;
    if (tn) {
      tn.t += dt;
      const k = Math.min(1, tn.t / tn.dur);
      const e = k * k * (3 - 2 * k);
      baseCamera.turnEase = e;
      const a = tn.angle * e;
      // 以基点为轴，把 forward 旋 a 弧度
      const dx = baseCamera.look[0] - baseCamera.pos[0];
      const dz = baseCamera.look[2] - baseCamera.pos[2];
      const ca = Math.cos(a), sa = Math.sin(a);
      _look.set(
        baseCamera.pos[0] + (dx * ca - dz * sa) + drift * 0.5,
        baseCamera.look[1] + rise * 0.6,
        baseCamera.pos[2] + (dx * sa + dz * ca),
      );
    } else {
      _look.set(
        baseCamera.look[0] + drift * 0.5,
        baseCamera.look[1] + rise * 0.6,
        baseCamera.look[2],
      );
    }
    camera.lookAt(_look);
  }

  // 本幕自己的动效
  if (act?._api && !busy && started) act.tick?.(dt, act._api);

  // 底部进度条：有进度才显示
  const p = act ? ctl.progress : 0;
  const show = !!ctl.action && !ctl.action.done && ctl.action.kind !== 'aim';
  meterEl.classList.toggle('on', show);
  meterFill.style.width = (p * 100).toFixed(1) + '%';

  // 准星
  cursorEl.style.transform = `translate(${mouse.x}px, ${mouse.y}px)`;
  cursorEl.classList.toggle('on', !!ctl.action && !ctl.action.done);

  // 指示环：标出该动手的地方
  const anchor = started ? markerAnchor() : null;
  if (anchor) {
    marker.visible = true;
    marker.position.set(anchor.x, anchor.y, anchor.z);
    marker.quaternion.copy(camera.quaternion);
    /*
     * 按距离缩放，让光环在屏幕上保持恒定大小。
     * 固定尺寸的话，二三十米外的目标只剩几个像素，等于没标。
     * fov 是垂直视场角，屏幕上 1 单位 NDC 对应距离 d 处的
     * 世界高度 = d * tan(fov/2)。
     */
    const d = anchor.distanceTo(camera.position);
    // NDC 的 y 从 -1 到 1，所以「半屏高」对应 1.0；
    // 距离 d 处，1 个 NDC 单位对应的世界高度 = d * tan(fov/2)
    const worldPerNdc = d * Math.tan((camera.fov * Math.PI / 180) / 2);
    // 想要环在屏上占半屏高的 7%
    const worldRadius = worldPerNdc * 0.07;
    // 环的基准外径是 0.44，缩放要除以它 ——
    // 直接把 worldRadius 当 scale 用的话，环会小得看不见
    const pulse = 1 + Math.sin(t * 2.2) * 0.14;
    marker.scale.setScalar((worldRadius / 0.44) * pulse);
    marker.material.opacity = 0.42 + Math.sin(t * 2.2) * 0.22;
    marker.material.color.setHex(ctl.holding ? 0xffdca0 : 0xfff2dc);
  } else {
    marker.visible = false;
  }

  const env = atmosphere.update(dt);
  postfx.bloom.strength = env.bloom;
  renderer.toneMappingExposure = env.exposure;

  postfx.render(dt);
}

/* ---------------- 启动 ---------------- */
resize();
buildAct(0);
fade = 1;
fadeTarget = 1;
postfx.setFade(1);
frame();

/*
 * 开始幕。
 * 先把第一幕搭好、渲染起来（后面的落英还在飘），
 * 界面是蒙在上面的一层纸 —— 点了「入卷」才真正开始。
 */
document.getElementById('enterBtn').addEventListener('click', () => {
  if (started) return;
  started = true;
  titleEl2.classList.add('gone');
  // 缓入第一幕，像展开一幅卷
  fade = 0;
  fadeTarget = 1;
  postfx.setFade(0);
});

document.getElementById('againBtn').addEventListener('click', () => {
  endingEl.classList.add('gone');
  started = true;
  buildAct(0);
  fade = 0;
  fadeTarget = 1;
  postfx.setFade(0);
  clearTimers();
});

/* ---------------- 调试钩子 ---------------- */
window.__goto = (idOrIndex) => {
  const i = typeof idOrIndex === 'number'
    ? idOrIndex : ACTS.findIndex((a) => a.id === idOrIndex);
  if (i < 0) return { err: 'no such act' };
  clearTimers();
  buildAct(i);
  fade = 1; fadeTarget = 1; postfx.setFade(1);
  return window.__state();
};
window.__advance = () => advance();
window.__state = () => ({
  index: actIndex,
  id: act?.id,
  kind: act?.kind,
  action: ctl.action ? ctl.action.kind : null,
  progress: +ctl.progress.toFixed(3),
  holding: ctl.holding,
  canAdvance,
  started,
  fade: +fade.toFixed(2),
  busy,
  hint: hintEl.textContent,
});
window.__actPoint = (what) => {
  const api = act?._api;
  const o = api?.st?.[what];
  const v = new THREE.Vector3();
  if (o?.isObject3D) o.getWorldPosition(v);
  else if (o?.x !== undefined) v.set(o.x, o.y, o.z);
  else return { sx: 640, sy: 360 };
  v.project(camera);
  return { sx: Math.round((v.x*0.5+0.5)*window.innerWidth), sy: Math.round((-v.y*0.5+0.5)*window.innerHeight) };
};
window.__hold = (on) => {
  ctl.holding = !!on;
  if (on && ctl.action) {
    if (ctl.action.kind === 'carry') {
      ctl.action._carrying = true;
      ctl.carrying = true;
    }
  } else if (!on) {
    // 模拟松手：pour 靠 pointerup 定成败，press / carry 也要收到
    window.dispatchEvent(new Event('pointerup'));
  }
};
window.__drag = (steps = 30, dx = -24, dy = 24) => {
  // 模拟一次拖拽（供无头测试断言"拖动即推进"）
  ctl.holding = true;
  const e = new MouseEvent('pointermove', { clientX: 0, clientY: 0, bubbles: true });
  window.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
  for (let i = 0; i < steps; i++) {
    e.clientX = mouse.x + dx * (i + 1);
    e.clientY = mouse.y + dy * (i + 1);
    window.dispatchEvent(new MouseEvent('pointermove', {
      clientX: e.clientX, clientY: e.clientY, bubbles: true,
    }));
  }
  window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
};
window.__scene = scene;
window.__THREE = THREE;
window.__ink = (k, v) => { postfx.ink.uniforms[k].value = v; return v; };
window.__probe = () => ({
  fog: +atmosphere.fog.density.toFixed(5),
  exposure: +renderer.toneMappingExposure.toFixed(3),
  bloom: +postfx.bloom.strength.toFixed(3),
  cam: [+camera.position.x.toFixed(2), +camera.position.y.toFixed(2), +camera.position.z.toFixed(2)],
});
