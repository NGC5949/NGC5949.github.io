/**
 * 氛围系统 —— 雾与光照的冷暖切换。
 *
 * 中国山水画的"三远法"靠雾气分隔层次。色调承担叙事：
 * 外部世界全程冷调偏灰，进洞后转暖金，出洞时豁然开朗。
 * 六幕参数全部来自 tokens.js 的 ACTS。
 */
import * as THREE from 'three';
import { PALETTE } from './tokens.js';

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene;
    // 必须最先赋值 —— _buildEnvironment() 马上就会用到 renderer
    this.renderer = renderer;

    // 环境贴图：金属/低粗糙度材质没有环境可反射时会渲染成近黑
    // （水面会变成一条"柏油路"）。用天空渐变烘一张 PMREM 即可。
    if (renderer) this._buildEnvironment();

    this.fog = new THREE.FogExp2(PALETTE.fogCold, 0.03);
    scene.fog = this.fog;

    // ---- 光照 ----
    // 整体强度刻意压低。之前 key 1.15 + ambient 0.25 时，画面均值落在
    // 213/255，动态范围只用了全尺度的四分之一，整幅糊成一片白。
    // 水墨要靠对比立住，宁可暗一些。
    this.hemi = new THREE.HemisphereLight(0xdce8f0, 0x8a8270, 0.62);
    scene.add(this.hemi);

    // 主光：低角度，模拟晨雾斜阳，影子长而淡
    this.key = new THREE.DirectionalLight(0xfff4e2, 0.82);
    this.key.position.set(-28, 22, -34);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 240;
    this.key.shadow.camera.left = -80;
    this.key.shadow.camera.right = 80;
    this.key.shadow.camera.top = 80;
    this.key.shadow.camera.bottom = -80;
    this.key.shadow.bias = -0.0012;
    this.key.shadow.normalBias = 0.03;
    scene.add(this.key);
    scene.add(this.key.target);

    // 补光：从背景方向压出剪影层次
    this.fill = new THREE.DirectionalLight(0xbcd0e4, 0.26);
    this.fill.position.set(30, 12, 30);
    scene.add(this.fill);

    this.ambient = new THREE.AmbientLight(0xc8d4de, 0.16);
    scene.add(this.ambient);

    // 当前值 / 目标值
    // 注意：THREE.Color 是对象，展开运算符只复制引用。
    // 若用 {...cur} 初始化 target，两者会共享同一个 Color，
    // 插值就变成"朝自己插值"，永远不动。必须逐字段克隆。
    this.cur = {
      fogColor: new THREE.Color(PALETTE.fogCold),
      fogWarm: new THREE.Color(PALETTE.fogWarm),
      fogDensity: 0.03,
      exposure: 1.0,
      bloom: 0.5,
      keyColor: new THREE.Color(0xfff4e2),
      keyIntensity: 0.82,
      hemiSky: new THREE.Color(0xdce8f0),
      hemiGround: new THREE.Color(0x8a8270),
      hemiIntensity: 0.62,
      ambientColor: new THREE.Color(0xc8d4de),
      ambientIntensity: 0.16,
      skyTop: new THREE.Color(0xb4c8db),
      skyBottom: new THREE.Color(0xe9eae3),
    };
    this.target = {
      fogColor: this.cur.fogColor.clone(),
      fogWarm: this.cur.fogWarm.clone(),
      fogDensity: this.cur.fogDensity,
      exposure: this.cur.exposure,
      bloom: this.cur.bloom,
      keyColor: this.cur.keyColor.clone(),
      keyIntensity: this.cur.keyIntensity,
      hemiSky: this.cur.hemiSky.clone(),
      hemiGround: this.cur.hemiGround.clone(),
      hemiIntensity: this.cur.hemiIntensity,
      ambientColor: this.cur.ambientColor.clone(),
      ambientIntensity: this.cur.ambientIntensity,
      skyTop: this.cur.skyTop.clone(),
      skyBottom: this.cur.skyBottom.clone(),
    };
  }

  /**
   * 环境贴图。
   *
   * 金属/低粗糙度材质没有环境可反射时会渲染成近黑（水面会变成一条
   * "柏油路"）。这里用一个只含天空渐变的临时场景烘 PMREM。
   * 不依赖外部 HDR，冷调天空与整体色调天然一致。
   */
  _buildEnvironment() {
    const envScene = new THREE.Scene();

    const skyGeo = new THREE.SphereGeometry(100, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x9fb6cc) },
        uMid: { value: new THREE.Color(0xdce8f0) },
        uBottom: { value: new THREE.Color(0x8c8878) },
      },
      vertexShader: /* glsl */`
        varying float vY;
        void main() {
          vY = normalize(position).y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uBottom;
        varying float vY;
        void main() {
          // 天顶偏青 → 地平线泛白 → 地面偏暖灰
          vec3 col = vY > 0.0
            ? mix(uMid, uTop, smoothstep(0.0, 0.85, vY))
            : mix(uMid, uBottom, smoothstep(0.0, 0.7, -vY));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    // 必须传显式的尺寸：r169 的 PMREMGenerator 在构造函数里就调用了
    // _compileMaterial(this._blurMaterial)，而无参构造不会赋值 _blurMaterial，
    // 于是直接抛 "Cannot read properties of undefined (reading 'compile')"。
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const pmrem = new THREE.PMREMGenerator(
      this.renderer,
      Math.max(16, Math.floor(Math.min(size.x, size.y))),
    );
    const rt = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = rt.texture;

    skyGeo.dispose();
    skyMat.dispose();
    pmrem.dispose();
  }

  /**
   * 设定目标氛围，随后由 update() 平滑过渡。
   * @param {object} act tokens.js ATMOS 中的一项
   * @param {number} [speed] 过渡速度，越小越慢
   */
  setAct(act, speed = 1) {
    const t = this.target;
    t.fogColor.set(act.fogCold);
    if (act.fogWarm !== undefined) t.fogWarm.set(act.fogWarm);
    if (act.fogDensity !== undefined) t.fogDensity = act.fogDensity;
    if (act.exposure !== undefined) t.exposure = act.exposure;
    if (act.bloom !== undefined) t.bloom = act.bloom;
    // 每幕的光源冷暖是区分"外部冷调 / 源内暖金"的关键，
    // 只设雾色而不设光色的话，八幕会看起来几乎一样。
    if (act.key !== undefined) t.keyColor.set(act.key);
    if (act.keyI !== undefined) t.keyIntensity = act.keyI;
    if (act.hemiSky !== undefined) t.hemiSky.set(act.hemiSky);
    if (act.hemiGround !== undefined) t.hemiGround.set(act.hemiGround);
    if (act.hemiI !== undefined) t.hemiIntensity = act.hemiI;
    if (act.ambientColor !== undefined) t.ambientColor.set(act.ambientColor);
    if (act.ambientIntensity !== undefined) t.ambientIntensity = act.ambientIntensity;
    if (act.skyTop !== undefined) t.skyTop.set(act.skyTop);
    if (act.skyBottom !== undefined) t.skyBottom.set(act.skyBottom);
    this.speed = speed;
  }

  /**
   * 接管天空球的颜色。
   * 天空每幕都重建了一张，但颜色必须随幕变化 ——
   * 否则源内地面转暖之后，顶上还顶着一片冷蓝灰，暖调会被稀释。
   */
  registerSky(mesh) {
    this.skyMat = mesh?.material ?? null;
  }

  /** 立即到位，不做过渡 —— 分幕切换时用 */
  snapAct(act) {
    this.setAct(act, 1);
    const c = this.cur, t = this.target;
    c.fogColor.copy(t.fogColor);
    c.fogWarm.copy(t.fogWarm);
    c.fogDensity = t.fogDensity;
    c.exposure = t.exposure;
    c.bloom = t.bloom;
    c.keyColor.copy(t.keyColor);
    c.keyIntensity = t.keyIntensity;
    c.hemiSky.copy(t.hemiSky);
    c.hemiGround.copy(t.hemiGround);
    c.hemiIntensity = t.hemiIntensity;
    c.ambientColor.copy(t.ambientColor);
    c.ambientIntensity = t.ambientIntensity;
    c.skyTop.copy(t.skyTop);
    c.skyBottom.copy(t.skyBottom);
  }

  /**
   * 追加的雾密度倍率。
   * 第六幕「不复得路」要把来路吞进雾里，但 update() 每帧都会用 cur 覆盖
   * fog.density —— 所以叠加项必须进入 Atmosphere 内部，在外面改 fog 是无效的。
   */
  setFogBoost(mul, colorHex, mix) {
    this._fogMul = mul ?? 1;
    this._fogMixColor = colorHex !== undefined ? new THREE.Color(colorHex) : null;
    this._fogMix = mix ?? 0;
  }

  update(dt) {
    // 帧率无关的平滑；speed < 1 时过渡更慢（"豁然开朗"需要缓）
    const base = this.speed ?? 1;
    const k = 1 - Math.pow(1 - 0.16 * base, dt * 60);

    const c = this.cur;
    const t = this.target;

    c.fogColor.lerp(t.fogColor, k);
    c.fogDensity += (t.fogDensity - c.fogDensity) * k;
    c.exposure += (t.exposure - c.exposure) * k;
    c.bloom += (t.bloom - c.bloom) * k;
    c.keyColor.lerp(t.keyColor, k);
    c.keyIntensity += (t.keyIntensity - c.keyIntensity) * k;
    c.hemiSky.lerp(t.hemiSky, k);
    c.hemiGround.lerp(t.hemiGround, k);
    c.hemiIntensity += (t.hemiIntensity - c.hemiIntensity) * k;
    c.ambientColor.lerp(t.ambientColor, k);
    c.ambientIntensity += (t.ambientIntensity - c.ambientIntensity) * k;
    c.skyTop.lerp(t.skyTop, k);
    c.skyBottom.lerp(t.skyBottom, k);

    // 雾：基础色 + 叠加倍率 + 可选的漂白混色
    _tmpColor.copy(c.fogColor);
    if (this._fogMixColor && this._fogMix > 0) {
      _tmpColor.lerp(this._fogMixColor, this._fogMix);
    }
    this.fog.color.copy(_tmpColor);
    this.fog.density = c.fogDensity * (this._fogMul ?? 1);

    this.key.color.copy(c.keyColor);
    this.key.intensity = c.keyIntensity;
    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemiIntensity;
    this.ambient.color.copy(c.ambientColor);
    this.ambient.intensity = c.ambientIntensity;
    if (this.skyMat) {
      this.skyMat.uniforms.uTop.value.copy(c.skyTop);
      this.skyMat.uniforms.uBottom.value.copy(c.skyBottom);
    }

    return { exposure: c.exposure, bloom: c.bloom };
  }
}

const _tmpColor = new THREE.Color();
