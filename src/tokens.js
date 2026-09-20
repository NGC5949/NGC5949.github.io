/**
 * 设计令牌 —— 全部美术决策集中于此。
 * 改氛围先改这里，不要在场景代码里散落硬编码颜色。
 */

export const PALETTE = {
  // 基础色
  moonWhite: 0xe8eef5,   // 月白
  mountainBlue: 0x8fa8bd, // 远山青
  inkBlack: 0x2c3540,    // 墨
  inkDeep: 0x1a2027,     // 深墨

  // 点缀
  // 桃粉刻意调得比直觉更深。背景是极浅的雾色，淡粉会被雾和去饱和
  // 一起吃成近白，整棵树就"没开花"了。桃花要当画面里最醒目的颜色。
  peachPink: 0xe0899f,   // 桃粉
  petalWhite: 0xf6dfe7,  // 落英白
  petalPale: 0xeec2d2,   // 淡粉

  // 暖光（洞中 / 源内）
  warmGold: 0xf5d8a8,    // 金黄
  warmAmber: 0xe8b878,   // 琥珀

  // 雾
  fogCold: 0xc8d4de,     // 冷雾（外部世界）
  fogWarm: 0xe8d8bc,     // 暖雾（源内）
};

/**
 * 每一幕的色调与雾参数 —— 色调本身承担叙事。
 * 键名与 acts/scenes.js 里各幕的 id 对应。
 *
 * 注意：这里的 ATMOS 是"氛围表"，scenes.js 里的 ACTS 是"场景表"，
 * 两者刻意分开命名，避免混淆。
 */
export const ATMOS = {
  river: {              // 一 · 缘溪行
    // 雾色贴近地平线天色。否则远处地形被染成雾色后，会和更亮的天空
    // 之间留下一道横向硬边，看着像一堵灰墙。
    fogCold: 0xe6edf1,
    fogDensity: 0.013,
    exposure: 0.94,
    bloom: 0.30,
    // 外部世界：冷调晨光
    key: 0xfff4e2, keyI: 0.82,
    hemiSky: 0xdce8f0, hemiGround: 0x8a8270, hemiI: 0.62,
    skyTop: 0xa8bed2, skyBottom: 0xdfe4e1,
    petals: 0.45,
  },
  grove: {              // 二 · 逢桃花林
    fogCold: 0xe8edf0,
    fogDensity: 0.011,
    exposure: 0.98,
    bloom: 0.46,
    key: 0xfff2e6, keyI: 0.80,
    hemiSky: 0xdce8f0, hemiGround: 0x8a8270, hemiI: 0.62,
    skyTop: 0xacc0d2, skyBottom: 0xe1e5e2,
    petals: 1.0,
  },
  cliff: {              // 三 · 得一山
    fogCold: 0xdce4ea,
    fogDensity: 0.016,
    exposure: 0.92,
    bloom: 0.52,
    key: 0xfff0dc, keyI: 0.74,
    hemiSky: 0xd4e0ea, hemiGround: 0x86806c, hemiI: 0.56,
    skyTop: 0xa6b8c8, skyBottom: 0xdce0dc,
    petals: 0.55,
  },
  passage: {            // 四 · 豁然开朗
    fogCold: 0x2a3038,   // 甬道内暗
    fogDensity: 0.0,     // 甬道自己有暗盒，不需要雾
    exposure: 0.96,
    bloom: 1.05,
    key: 0xffe8c0, keyI: 0.30,
    hemiSky: 0x3a4048, hemiGround: 0x322e28, hemiI: 0.30,
    skyTop: 0x2a3038, skyBottom: 0x2a3038,
    petals: 0.0,
  },
  paradise: {           // 五 · 桃花源
    // 「豁然开朗」要的是清亮开阔，雾必须很淡。
    fogCold: 0xf2ecdc,
    fogDensity: 0.0055,
    exposure: 1.04,
    bloom: 0.58,
    // 源内转暖金 —— 色调承担叙事，这是"豁然开朗"的关键
    key: 0xffe6b8, keyI: 1.05,
    hemiSky: 0xf0e4c8, hemiGround: 0x9c8c66, hemiI: 0.70,
    skyTop: 0xd8ccae, skyBottom: 0xeee6d4,
    petals: 0.6,
  },
  feast: {              // 六 · 设酒杀鸡作食 —— 暖，近
    fogCold: 0xeee4d0,
    fogDensity: 0.0075,
    exposure: 1.06,
    bloom: 0.62,
    // 偏夕照的金，人间烟火气
    key: 0xffdca8, keyI: 1.15,
    hemiSky: 0xf4e2c0, hemiGround: 0xa08c62, hemiI: 0.76,
    skyTop: 0xdccca4, skyBottom: 0xf0e4d2,
    petals: 0.3,
  },
  history: {            // 七 · 不知有汉 —— 略沉，像暮色
    fogCold: 0xe4e2d8,
    fogDensity: 0.010,
    exposure: 0.98,
    bloom: 0.44,
    key: 0xffe4c4, keyI: 0.90,
    hemiSky: 0xe8dcc4, hemiGround: 0x8e8266, hemiI: 0.62,
    skyTop: 0xcec2a8, skyBottom: 0xe6dccc,
    petals: 0.25,
  },
  loss: {               // 八 · 不复得路 —— 冷回去
    fogCold: 0xdfe4e9,
    fogDensity: 0.020,
    exposure: 0.90,
    bloom: 0.26,
    key: 0xf4f0e6, keyI: 0.72,
    hemiSky: 0xdcE4ec, hemiGround: 0x84806e, hemiI: 0.60,
    skyTop: 0xb6c6d4, skyBottom: 0xdde2e2,
    petals: 0.35,
  },
};

/** 后处理参数 */
export const POSTFX = {
  bloom: {
    strength: 0.6,
    radius: 0.5,
    threshold: 0.72,
  },
  ink: {
    /** 墨线强度：0 关闭，1 最强 */
    edgeStrength: 0.55,
    /** 勾边阈值，越大线越少 */
    edgeThreshold: 0.14,
    /** 墨晕（局部对比压低） */
    wash: 0.18,
    /** 对比曲线强度：留白之外还要有浓墨，否则整片发灰 */
    contrast: 0.38,
    /** 纸纹强度 */
    grain: 0.10,
    /** 整体去饱和（水墨感） */
    desaturate: 0.18,
    /** 墨色（会经 THREE.Color 转线性空间） */
    inkColor: 0x2c3540,
    /** 宣纸底色与暖度 */
    paperTint: 0xf6f2ea,
    paperTintStrength: 0.10,
  },
  /** 相机 */
  fov: 55,
  near: 0.1,
  far: 1200,
};

/** 供 CSS 复用的十六进制字符串 */
export const css = (hex) => '#' + hex.toString(16).padStart(6, '0');
