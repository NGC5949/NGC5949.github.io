/**
 * 后处理链：
 *   RenderPass → UnrealBloomPass → InkShader → OutputPass
 *
 * 说明：OutputPass 必须放最后，色调映射与色彩空间转换由它统一处理，
 * 否则水墨 shader 会在错误的色彩空间里算。
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { InkShader } from './shaders/InkShader.js';
import { POSTFX } from './tokens.js';

export class PostFX {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   */
  constructor(renderer, scene, camera) {
    this.renderer = renderer;

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      POSTFX.bloom.strength,
      POSTFX.bloom.radius,
      POSTFX.bloom.threshold,
    );
    this.composer.addPass(this.bloom);

    this.ink = new ShaderPass(InkShader);
    this.composer.addPass(this.ink);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.setSize(window.innerWidth, window.innerHeight);
    this.applyInkUniforms(POSTFX.ink);
  }

  setSize(w, h) {
    this.composer.setSize(w, h);
    const dpr = this.renderer.getPixelRatio();
    this.ink.uniforms.uResolution.value = [w * dpr, h * dpr];
  }

  /** 从 tokens 灌一次水墨参数 */
  applyInkUniforms(ink) {
    const u = this.ink.uniforms;
    u.uEdgeStrength.value = ink.edgeStrength;
    u.uEdgeThreshold.value = ink.edgeThreshold;
    u.uWash.value = ink.wash;
    if (ink.contrast !== undefined) u.uContrast.value = ink.contrast;
    u.uGrain.value = ink.grain;
    u.uDesaturate.value = ink.desaturate;

    // ColorManagement 开启时，THREE.Color 的 r/g/b 已是线性值，
    // 正好匹配 EffectComposer 内部的线性工作空间。
    const tint = new THREE.Color(ink.paperTint);
    u.uPaperTint.value = [tint.r, tint.g, tint.b];
    u.uPaperTintStrength.value = ink.paperTintStrength;

    if (ink.inkColor !== undefined) {
      const ic = new THREE.Color(ink.inkColor);
      u.uInkColor.value = [ic.r, ic.g, ic.b];
    }
  }

  /** 转场淡入淡出 */
  setFade(v) {
    this.ink.uniforms.uFade.value = v;
  }

  render(dt) {
    this.ink.uniforms.uTime.value += dt;
    this.composer.render(dt);
  }
}
