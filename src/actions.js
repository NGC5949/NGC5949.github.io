/**
 * 做 —— 动作交互框架。
 *
 * 前一版是"点一下器物，弹一句原文"，那本质还是配了图的幻灯片。
 * 这里换掉：玩家的鼠标要真的做出原文里的动作，并承担后果。
 *
 * 五种动作：
 *   drag   撑篙 / 推门 —— 向指定方向拖够距离
 *   press  挤过窄口 / 举杯 —— 按住不动够长时间
 *   aim    看洞口有没有光 —— 把鼠标移到目标附近
 *   mark   处处志之 —— 在指定区域内点击若干次
 *   answer 与村人问答 —— 从几个选项里挑一个
 *
 * 每个动作都通过 onDone 推进一幕，且都带即时反馈（进度、液位、光晕）。
 */
import * as THREE from 'three';

const _v = new THREE.Vector3();

export class ActionController {
  constructor(camera) {
    this.camera = camera;
    this.ndc = { x: 0, y: 0 };
    this.px = { x: 0, y: 0 };

    /** 当前动作 */
    this.action = null;
    /** 当前动作的进度 0~1 */
    this.progress = 0;
    /** 按住 / 拖拽中 */
    this.holding = false;
    /** 选项 UI 的回调，由 main 注入 */
    this.onChoices = null;

    this._bind();
  }

  _bind() {
    window.addEventListener('pointermove', (e) => {
      this.px.x = e.clientX;
      this.px.y = e.clientY;
      this.ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;

      if (this.action?.kind === 'drag' && this.holding) {
        // 累计拖动方向上的位移
        const a = this.action;
        const dx = e.clientX - a._lastX;
        const dy = e.clientY - a._lastY;
        a._lastX = e.clientX;
        a._lastY = e.clientY;
        a._moved += dx * a.dir[0] + dy * a.dir[1];
        a._moved = Math.max(0, a._moved);
      }
    });

    window.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const a = this.action;
      if (!a) return;

      if (a.kind === 'drag') {
        this.holding = true;
        a._lastX = e.clientX;
        a._lastY = e.clientY;
        if (a._moved === undefined) a._moved = 0;
      } else if (a.kind === 'press') {
        this.holding = true;
      } else if (a.kind === 'pour') {
        this.holding = true;
      } else if (a.kind === 'carry') {
        // 只有按在碗上才端得起来
        if (this._near(a.from, a.grabRadius ?? 1.4)) {
          this.carrying = true;
          a._carrying = true;
        }
      } else if (a.kind === 'mark') {
        /*
         * 做记号：交给 a.resolve() 把鼠标位置转成世界坐标。
         * resolve 返回 null 就当这次点击无效 —— 点在天空上不该长出牌子。
         *
         * 之前是"全屏可点"，而且记号固定在预设位置：
         * 玩家点哪儿都一样，看不出是自己的动作。
         * 现在记号落在**点的地方**，手的动作才有结果。
         */
        let pt = null;
        if (a.resolve) {
          pt = a.resolve();
          if (!pt) return;
        } else if (a.at && !this._near(a.at, a.radius ?? 1.4)) {
          return;
        }
        a._hits = (a._hits ?? 0) + 1;
        a.onHit?.(a._hits, pt);
      } else if (a.kind === 'answer') {
        for (const c of a.choices) {
          if (this._near(c.at, c.radius ?? 1)) {
            a.picked = c.id;
            a.onPick?.(c);
            break;
          }
        }
      }
    });

    window.addEventListener('pointerup', () => {
      this.holding = false;
      const a = this.action;
      if (!a) return;

      // 斟酒：松手时看注了多少。落在区间里算成，太少或溢了都不算。
      if (a.kind === 'pour' && !a._spilled && !a.done) {
        const fill = a._fill ?? 0;
        if (fill >= (a.minFill ?? 0.62)) {
          a._poured = true;
        } else if (fill > 0) {
          a._fill = 0;
          a.onShort?.();
        }
      }

      /*
       * 递碗：松手的那一刻看有没有到位。
       * 端起——移动——交付，是一个完整的动作链；
       * 中途松手就掉回原处，得重新来。
       */
      if (a.kind === 'carry' && a._carrying) {
        a._carrying = false;
        this.carrying = false;
        if (this._near(a.to, a.radius ?? 1.6)) {
          a._delivered = true;
        } else {
          a._returning = true;
        }
      }
    });
    window.addEventListener('pointercancel', () => { this.holding = false; });
  }

  /** 鼠标是不是靠近某个世界坐标（屏幕空间判定） */
  _near(pos, radius = 1) {
    // 'mark' 这类动作没有目标点，调用方会传 undefined。
    // 不判空会直接抛 "Cannot read properties of undefined (reading 'x')"。
    if (!pos) return false;
    const dist = _v.copy(pos).distanceTo(this.camera.position);
    _v.copy(pos).project(this.camera);
    if (_v.z > 1) return false;
    const aspect = window.innerWidth / window.innerHeight;
    const dx = _v.x - this.ndc.x;
    const dy = (_v.y - this.ndc.y) / aspect;
    const d = Math.hypot(dx, dy);
    // 容差按物件的视半径给，远处才点得中
    const tol = Math.max(0.05, (radius / Math.max(1, dist)) * 0.5 * 0.9);
    return d <= tol;
  }

  /** 鼠标是否在某个世界坐标的屏幕邻域内（供"看"这类动作） */
  isNear(pos, radius) {
    return this._near(pos, radius);
  }

  /**
   * 起一个动作。
   * @param {object} a
   *   kind: 'drag' | 'press' | 'aim' | 'mark' | 'answer'
   *   need: 需要的量（拖动像素 / 按住秒数 / 标记次数）
   *   hint: 底部提示文字
   *   onDone, onHit, onPick
   */
  start(a) {
    a._moved = 0;
    a._hits = 0;
    a.done = false;
    this.action = a;
    this.holding = false;
    this.progress = 0;
    return a;
  }

  clear() {
    this.action = null;
    this.holding = false;
    this.carrying = false;
    this.progress = 0;
  }

  /**
   * 每帧推进。返回当前进度 0~1，完成时触发一次 onDone。
   */
  update(dt) {
    const a = this.action;
    if (!a || a.done) return this.progress;

    let p = 0;

    if (a.kind === 'drag') {
      const need = a.need ?? 200;
      p = Math.min(1, (a._moved ?? 0) / need);
      // 松手会缓慢回退 —— 撑船本来就是一篙一篙的
      if (!this.holding) a._moved = Math.max(0, (a._moved ?? 0) - dt * need * 0.35);
    } else if (a.kind === 'press') {
      const need = a.need ?? 2.4;
      if (this.holding) a._held = (a._held ?? 0) + dt;
      else a._held = Math.max(0, (a._held ?? 0) - dt * 1.5);
      p = Math.min(1, (a._held ?? 0) / need);
    } else if (a.kind === 'pour') {
      /*
       * 斟酒：按住就注，注满则溢。
       *
       * 注意"完成"不能定义成进度到 1 —— 那和"溢出"是同一个阈值，
       * 等于要求玩家恰好在阈值上收手，几乎不可能。
       * 正确的判定是：**松手那一刻**液位落在合适的区间里算成。
       * 所以完成由 pointerup 触发，这里只管涨和溢。
       */
      const rate = a.rate ?? 0.62;
      if (this.holding && !a._spilled) {
        a._fill = (a._fill ?? 0) + dt * rate;
        if (a._fill > 1.0) {
          a._spilled = true;
          this.holding = false;
          a._fill = 0;
          a.onSpill?.();
        }
      }
      p = Math.min(1, a._fill ?? 0);
    } else if (a.kind === 'carry') {
      // 端起来时跟着鼠标走；松手后要么交付、要么退回原位
      if (a._carrying) {
        // 把鼠标的 NDC 反投影成前方平面上的一个世界位置
        const pt = _worldFromNdc(this.camera, this.ndc, 4.2);
        a.onMove?.(pt.x, pt.y, pt.z);
        p = this._near(a.to, a.radius ?? 1.6) ? 1 : 0.35;
      } else if (a._returning) {
        a.onMove?.(a.from.x, a.from.y, a.from.z);
        a._returning = false;
      }
      if (a._delivered) p = 1;
      // 靠近目标时给一点吸附感
      a.onSnap?.(a._carrying && this._near(a.to, (a.radius ?? 1.6) * 1.5));
    } else if (a.kind === 'aim') {
      const ok = this._near(a.at, a.radius ?? 2);
      a._ok = ok;
      p = ok ? 1 : 0;
    } else if (a.kind === 'mark') {
      const need = a.need ?? 4;
      p = Math.min(1, (a._hits ?? 0) / need);
    } else if (a.kind === 'answer') {
      p = a.picked ? 1 : 0;
    }

    // 斟酒：松手时液位落进区间才算成
    if (a.kind === 'pour' && a._poured && !a.done) p = 1;

    this.progress = p;
    a.onProgress?.(p);

    if (p >= 1 && !a.done) {
      a.done = true;
      a.onDone?.(a);
    }
    return p;
  }

  /** 当前动作的提示文字 */
  hint() {
    return this.action?.hint ?? '';
  }
}

/**
 * 把鼠标的 NDC 位置反投影到相机前方 dist 米处的一个世界点。
 * 用于"端着碗跟着鼠标走"这类需要世界坐标的动作。
 */
function _worldFromNdc(camera, ndc, dist) {
  const v = new THREE.Vector3(ndc.x, ndc.y, 0.5);
  v.unproject(camera);
  v.sub(camera.position).normalize();
  return camera.position.clone().addScaledVector(v, dist);
}
