/**
 * 水墨着色器。
 *
 * 三层叠加：
 *   1. 边缘检测（Sobel）→ 墨线勾边，模拟毛笔轮廓
 *   2. 局部对比压低 + 去饱和 → 墨晕、水墨的"灰调"
 *   3. 纸纹 + 宣纸底色 → 打破 3D 的塑料感
 *
 * 顺序很重要：先去饱和再勾边，否则彩色边缘会被误判为墨线。
 */

export const InkShader = {
  name: 'InkShader',

  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: [1, 1] },
    uEdgeStrength: { value: 0.55 },
    uEdgeThreshold: { value: 0.14 },
    uWash: { value: 0.18 },
    uContrast: { value: 0.38 },
    uGrain: { value: 0.10 },
    uDesaturate: { value: 0.22 },
    uPaperTint: { value: [0.965, 0.949, 0.918] },
    uPaperTintStrength: { value: 0.10 },
    /** 墨色。注意：EffectComposer 内部走线性空间，颜色须由 THREE.Color 提供 */
    uInkColor: { value: [0.026, 0.034, 0.052] },
    uTime: { value: 0 },
    /** 全局淡入淡出，用于场景转场 */
    uFade: { value: 1.0 },
  },

  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */`
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform vec2  uResolution;
    uniform float uEdgeStrength;
    uniform float uEdgeThreshold;
    uniform float uWash;
    uniform float uContrast;
    uniform float uGrain;
    uniform float uDesaturate;
    uniform vec3  uPaperTint;
    uniform float uPaperTintStrength;
    uniform vec3  uInkColor;
    uniform float uTime;
    uniform float uFade;

    varying vec2 vUv;

    float luma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    // 廉价哈希噪声，做纸纹
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 texel = 1.0 / uResolution;

      // 场景渲染在半浮点线性空间，先转回 sRGB 再做阈值/墨线判断。
      // 否则亮度值被 gamma 压扁，边缘检测几乎失效。
      vec3 scene = texture2D(tDiffuse, vUv).rgb;
      vec3 L = pow(max(scene, 0.0), vec3(0.4545));

      // ---- 1. 先降饱和，避免彩色边缘被 Sobel 误判 ----
      float l = luma(L);
      vec3 col = mix(L, vec3(l), uDesaturate);

      // ---- 2. Sobel 边缘检测 → 墨线 ----
      // 采样步长略大于 1 像素，并配合模糊的对比度函数：
      // 否则低模地面的三角面接缝会被误判成轮廓线，画面上全是横竖硬线。
      vec2 step = texel * 1.35;

      float tl = luma(pow(texture2D(tDiffuse, vUv + step * vec2(-1.0, -1.0)).rgb, vec3(0.4545)));
      float tc = luma(pow(texture2D(tDiffuse, vUv + step * vec2( 0.0, -1.0)).rgb, vec3(0.4545)));
      float tr = luma(pow(texture2D(tDiffuse, vUv + step * vec2( 1.0, -1.0)).rgb, vec3(0.4545)));
      float ml = luma(pow(texture2D(tDiffuse, vUv + step * vec2(-1.0,  0.0)).rgb, vec3(0.4545)));
      float mr = luma(pow(texture2D(tDiffuse, vUv + step * vec2( 1.0,  0.0)).rgb, vec3(0.4545)));
      float bl = luma(pow(texture2D(tDiffuse, vUv + step * vec2(-1.0,  1.0)).rgb, vec3(0.4545)));
      float bc = luma(pow(texture2D(tDiffuse, vUv + step * vec2( 0.0,  1.0)).rgb, vec3(0.4545)));
      float br = luma(pow(texture2D(tDiffuse, vUv + step * vec2( 1.0,  1.0)).rgb, vec3(0.4545)));

      float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
      float gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
      float edge = sqrt(gx * gx + gy * gy);

      // 软阈值 + 平方衰减：弱边缘（面接缝）被压掉，强边缘（轮廓）保留
      float ink = smoothstep(uEdgeThreshold, uEdgeThreshold * 2.4, edge);
      ink = ink * ink;
      ink *= uEdgeStrength;

      // 只在中暗部落墨，避免把高光的留白弄脏
      ink *= mix(1.0, 0.25, smoothstep(0.72, 0.96, l));

      col = mix(col, uInkColor, ink);

      // ---- 3. 墨晕：把中间调压平一点，留白更干净 ----
      float mid = 1.0 - abs(l * 2.0 - 1.0);
      col = mix(col, col * (1.0 - 0.25 * mid), uWash);

      // ---- 3b. 对比曲线 ----
      // 水墨讲究留白，但也必须有浓墨。没有暗部锚点，画面会整片发灰、
      // 失去"微写实"的重量。这条 S 曲线把亮部推得更白、暗部压得更实。
      vec3 cc = clamp(col, 0.0, 1.0);
      col = mix(cc, cc * cc * (3.0 - 2.0 * cc), uContrast);

      // ---- 4. 宣纸底 + 纸纹 ----
      col = mix(col, uPaperTint, uPaperTintStrength);

      float grain = hash(floor(vUv * uResolution * 0.5));
      grain = (grain - 0.5) * uGrain;
      col += grain;

      // 极缓慢的呼吸，让静止画面不"死"
      col *= 1.0 + 0.006 * sin(uTime * 0.35);

      col = clamp(col, 0.0, 1.0);

      // 转场：淡出到宣纸色（不是黑）。
      // 手卷收起时是卷到纸背里，不是沉进黑暗 —— 淡出到纸色才对。
      col = mix(uPaperTint, col, uFade);

      // 转回线性，交给 OutputPass 统一做色调映射与 sRGB 编码
      gl_FragColor = vec4(pow(col, vec3(2.2)), 1.0);
    }
  `,
};
