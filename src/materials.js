/**
 * 材质工具 —— 水墨感的材质工厂。
 *
 * 形体做减法，材质做加法：
 * 几何尽量简单，靠粗糙度/清漆/渐变贴图撑起"微写实"的重量感。
 */
import * as THREE from 'three';
import { PALETTE } from './tokens.js';

/** 远山剪影：纯色 + 纵向渐变，只做轮廓不写细节，靠雾拉开层次 */
export function mountainMaterial(colorTop, colorBottom) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(colorTop) },
      uBottom: { value: new THREE.Color(colorBottom) },
      uFogColor: { value: new THREE.Color(PALETTE.fogCold) },
      uFogDensity: { value: 0.03 },
    },
    vertexShader: /* glsl */`
      varying float vY;
      varying float vDepth;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vY = position.y;
        vec4 mv = viewMatrix * world;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uTop;
      uniform vec3 uBottom;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying float vY;
      varying float vDepth;
      void main() {
        float t = clamp(vY * 0.08 + 0.5, 0.0, 1.0);
        vec3 col = mix(uBottom, uTop, t);
        // 手动雾：远景剪影不吃标准雾，需要自己融进天色
        float f = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
        col = mix(col, uFogColor, clamp(f * 1.15, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    fog: false,
  });
}

/** 山石 / 岩壁 */
export function rockMaterial(color = 0x9aa3ac) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
}

/** 树皮：偏干、粗粝 */
export function barkMaterial(color = 0x6b5a4a) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.92,
    metalness: 0.0,
  });
}

/**
 * 花瓣材质：自发光偏低，让 bloom 能捡到，
 * 于是"落英"会自己微微发光而不是靠打光。
 */
export function petalMaterial(color = PALETTE.petalWhite) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.72,
    metalness: 0.0,
    emissive: new THREE.Color(PALETTE.petalPale),
    emissiveIntensity: 0.28,
    side: THREE.DoubleSide,
  });
}

/** 地面 / 草地 */
export function groundMaterial(color = 0x8f9683) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.98,
    metalness: 0.0,
  });
}

/**
 * 水面：溪流很窄，靠反射与流动的涟漪表达，不靠颜色。
 *
 * 用自定义 shader 而不是 MeshStandardMaterial —— 标准材质做不出
 * "顺流而下"的横向波纹，而溪水的灵魂恰在这道波纹。
 * 反射用环境贴图采样近似，避免真实反射的性能开销。
 */
export function waterMaterial() {
  return new THREE.ShaderMaterial({
    // 边缘羽化需要混合。水面的硬边是致命的：一块边缘锐利的平面
    // 铺在草地上，无论什么颜色都会读成"一条材料"，而不是水。
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        // 水要比岸暗，才读得出是水。
        // 之前偏亮（实测 rgb 208 vs 岸 175），整条溪看着像一块白板。
        uDeep: { value: new THREE.Color(0x536b7d) },
        uShallow: { value: new THREE.Color(0x76909f) },
        uSky: { value: new THREE.Color(0xc4d8e4) },
      },
    ]),
    vertexShader: /* glsl */`
      #include <fog_pars_vertex>
      varying vec2 vUv2;
      varying vec3 vWorld;
      void main() {
        vUv2 = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        // 名字必须是 mvPosition —— fog_vertex 代码块内部引用该变量
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */`
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uSky;
      uniform float uPale;
      varying vec2 vUv2;
      varying vec3 vWorld;

      void main() {
        // 顺流方向的细密波纹 + 横向慢波
        float flow = uTime * 0.42;
        float r1 = sin((vUv2.y * 150.0) - flow * 3.0) * 0.5 + 0.5;
        float r2 = sin((vUv2.y * 61.0) + (vUv2.x * 9.0) - flow * 1.7) * 0.5 + 0.5;
        float r3 = sin((vUv2.y * 23.0) - flow * 0.7) * 0.5 + 0.5;
        float ripple = (r1 * 0.42 + r2 * 0.34 + r3 * 0.24);

        // 靠近岸边的反光更强（浅水），溪心更深
        float edge = abs(vUv2.x - 0.5) * 2.0;
        vec3 col = mix(uDeep, uShallow, edge * 0.7);

        // 掠射角反光要克制。
        // 高机位俯瞰水面时 V.y 很小，若系数给大，整片水会被染成近白色，
        // 看上去就是一块白板，而不是水。
        vec3 V = normalize(cameraPosition - vWorld);
        float grazing = pow(1.0 - clamp(abs(V.y), 0.0, 1.0), 2.2);
        col = mix(col, uSky, grazing * 0.30);

        // 波峰高光
        float spec = smoothstep(0.86, 1.0, ripple);
        col = mix(col, uSky, spec * 0.26);
        col += 0.05 * smoothstep(0.95, 1.0, r1);

        // 边缘羽化：两侧岸边渐隐，水面才不会是一条"贴上去的带子"。
        // uv.x 横跨溪宽，两端收到 0；顺带用同一因子淡出透明度。
        // 注意别叫 edge —— 上面已经用它算过岸边深浅了。
        float rim = smoothstep(0.0, 0.16, vUv2.x) * smoothstep(1.0, 0.84, vUv2.x);
        col = mix(col * 0.92, col, rim);

        gl_FragColor = vec4(col, mix(0.55, 1.0, rim));
        #include <fog_fragment>
      }
    `,
  });
}

/** 茅屋草顶 */
export function thatchMaterial(color = 0xa89878) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.96,
    metalness: 0.0,
    flatShading: true,
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
