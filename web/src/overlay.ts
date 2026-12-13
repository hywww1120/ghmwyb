/**
 * 文字层：纯 DOM（比 canvas 文字更锐利，也方便之后加字距/字重细节）。
 * 全部坐标在 1920×1080 设计稿里，外层 #stage 统一缩放，保证任何窗口尺寸下版式不变。
 */
import { OVERLAY, SHOW, TEXTS } from './config'
import { ringAlphaAt } from './rings'
import type { ShowFrame } from './show'

interface TextEl {
  el: HTMLElement
  alpha: number
}

export class Overlay {
  readonly root: HTMLDivElement
  private stage: HTMLDivElement
  private intro: TextEl[] = []
  private prompt: TextEl
  private caption: TextEl[] = []
  private ending: TextEl[] = []
  private hint: TextEl
  /** 遗址「年轮」：每年轮一行（年份 + 短句），随 settle 依次浮现 */
  private ring: { el: HTMLDivElement; alpha: number }[] = []
  /** 已清晰可见的年轮条数（HUD/无头核验用） */
  ringVisibleCount = 0
  private blackout: HTMLDivElement
  private gbar: HTMLDivElement
  private gfill: HTMLDivElement
  private glabel: HTMLDivElement
  private gprogress = -1
  private scale = 1

  constructor(host: HTMLElement) {
    this.root = document.createElement('div')
    this.root.className = 'overlay'

    this.blackout = document.createElement('div')
    this.blackout.className = 'blackout'
    this.root.appendChild(this.blackout)

    this.stage = document.createElement('div')
    this.stage.className = 'stage'
    this.root.appendChild(this.stage)

    // 手势保持进度（0.9 秒保持才会切态，给个可见反馈）
    this.gbar = document.createElement('div')
    this.gbar.className = 'gbar'
    this.gfill = document.createElement('div')
    this.gfill.className = 'gfill'
    this.gbar.appendChild(this.gfill)
    this.glabel = document.createElement('div')
    this.glabel.className = 'glabel'
    this.root.appendChild(this.gbar)
    this.root.appendChild(this.glabel)

    const L = TEXTS.layout
    const base = (size: number, weight: number): Partial<CSSStyleDeclaration> => ({
      position: 'absolute',
      fontFamily: OVERLAY.font,
      fontSize: `${size}px`,
      fontWeight: `${weight}`,
      letterSpacing: OVERLAY.letterSpacing,
      lineHeight: `${OVERLAY.lineHeight}`,
      color: OVERLAY.color,
      textShadow: OVERLAY.glow,
      whiteSpace: 'pre',
      opacity: '0',
    })

    const mk = (
      text: string,
      style: Partial<CSSStyleDeclaration>,
      left?: number,
      bottom?: number,
      right?: number,
      width?: number,
      align?: string,
    ): TextEl => {
      const el = document.createElement('div')
      Object.assign(el.style, style)
      el.textContent = text
      if (left !== undefined) el.style.left = `${left}px`
      if (bottom !== undefined) el.style.bottom = `${bottom}px`
      if (right !== undefined) el.style.right = `${right}px`
      if (width !== undefined) {
        el.style.width = `${width}px`
        el.style.textAlign = align ?? 'left'
      }
      this.stage.appendChild(el)
      return { el, alpha: 0 }
    }

    TEXTS.intro.forEach((line, i) => {
      this.intro.push(
        mk(line, base(L.intro.size, OVERLAY.weightTitle), L.intro.x, L.intro.y[i], undefined, L.intro.width, L.intro.align),
      )
    })
    this.prompt = mk(
      TEXTS.prompt,
      base(L.prompt.size, OVERLAY.weightBody),
      L.prompt.x,
      L.prompt.y,
      undefined,
      L.prompt.width,
      L.prompt.align,
    )


    TEXTS.caption.forEach((text) => {
      const st = base(L.caption.size, OVERLAY.weightBody)
      st.whiteSpace = 'pre-line'
      st.lineHeight = `${L.caption.line / L.caption.size}`
      st.textShadow = '0 0 34px rgba(0,0,0,1), 0 0 18px rgba(0,0,0,0.98), 0 0 6px rgba(0,0,0,0.9), 0 0 16px rgba(226,232,255,0.14)'
      // 三态正文共用左下角位置（设计稿原位置）
      this.caption.push(mk(text, st, L.caption.x, L.caption.y))
    })

    TEXTS.ending.forEach((line, i) => {
      this.ending.push(mk(line, base(L.ending.size, OVERLAY.weightTitle), L.ending.x, L.ending.y[i]))
    })

    // 遗址「年轮」：年份（亮）+ 短句（弱），自下而上叠
    TEXTS.rings.forEach((r, i) => {
      const row = document.createElement('div')
      Object.assign(row.style, {
        position: 'absolute',
        left: `${L.rings.x}px`,
        bottom: `${L.rings.y[i]}px`,
        width: `${L.rings.width}px`,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'baseline',
        gap: '30px',
        opacity: '0',
      } satisfies Partial<CSSStyleDeclaration>)

      const year = document.createElement('span')
      Object.assign(year.style, {
        fontFamily: OVERLAY.font,
        fontSize: `${L.rings.size}px`,
        fontWeight: `${OVERLAY.weightTitle}`,
        letterSpacing: '0.22em',
        lineHeight: `${OVERLAY.lineHeight}`,
        color: OVERLAY.color,
        textShadow: OVERLAY.glow,
        whiteSpace: 'pre',
      } satisfies Partial<CSSStyleDeclaration>)
      year.textContent = r.year

      const line = document.createElement('span')
      Object.assign(line.style, {
        fontFamily: OVERLAY.font,
        fontSize: `${L.rings.lineSize}px`,
        fontWeight: `${OVERLAY.weightBody}`,
        letterSpacing: '0.16em',
        lineHeight: `${OVERLAY.lineHeight}`,
        color: 'rgba(243,240,232,0.66)',
        textShadow: '0 0 16px rgba(0,0,0,0.55)',
        whiteSpace: 'pre',
      } satisfies Partial<CSSStyleDeclaration>)
      line.textContent = r.line

      row.appendChild(year)
      row.appendChild(line)
      this.stage.appendChild(row)
      this.ring.push({ el: row, alpha: 0 })
    })

    // 角标：设计稿里是右对齐（TD 版 alignx=right），右侧留白与左侧对称
    this.hint = mk(TEXTS.hint, base(L.hint.size, OVERLAY.weightBody), undefined, L.hint.y, OVERLAY.stageW - L.hint.x)

    host.appendChild(this.root)
  }

  resize(w: number, h: number): void {
    this.scale = Math.min(w / OVERLAY.stageW, h / OVERLAY.stageH)
    this.stage.style.width = `${OVERLAY.stageW}px`
    this.stage.style.height = `${OVERLAY.stageH}px`
    this.stage.style.transform = `translate(-50%, -50%) scale(${this.scale})`
  }

  /** progress: 0..1 保持进度；active=false 时淡出 */
  setGesture(progress: number, active: boolean, label = ''): void {
    const p = active ? Math.max(0, Math.min(1, progress)) : 0
    if (Math.abs(p - this.gprogress) > 0.004) {
      this.gprogress = p
      this.gfill.style.transform = `scaleX(${p.toFixed(3)})`
    }
    const on = p > 0.02 && label !== ''
    this.gbar.style.opacity = on ? '1' : '0'
    this.glabel.style.opacity = on ? '1' : '0'
    if (on && this.glabel.textContent !== label) this.glabel.textContent = label
  }

  update(f: ShowFrame, dt: number): void {
    const set = (t: TextEl, a: number): void => {
      const v = Math.max(0, Math.min(1, a))
      if (Math.abs(v - t.alpha) < 0.004) return
      t.alpha = v
      t.el.style.opacity = v.toFixed(3)
    }

    const captionAmp = SHOW.CAPTION_ALPHA
    const hintAmp = SHOW.HINT_ALPHA

    for (let i = 0; i < this.intro.length; i++) set(this.intro[i], f.intro[i])
    set(this.prompt, f.prompt)
    let captionA = 0
    for (let i = 0; i < this.caption.length; i++) {
      // 三态正文共用同一位置；只有当前状态那一段淡入
      const a = f.caption[i] * captionAmp
      captionA = Math.max(captionA, f.caption[i])
      set(this.caption[i], a)
    }
    for (let i = 0; i < this.ending.length; i++) set(this.ending[i], f.ending[i])
    set(this.hint, f.hint * hintAmp)

    // 遗址「年轮」：settle 到点后依次浮现；离开遗址（settle 归 0）自动淡出
    const ringsOn = f.state === 2 && f.phase === 'show'
    const ringK = 1 - Math.exp(-Math.max(0, dt) / 0.45)
    let visible = 0
    for (let i = 0; i < this.ring.length; i++) {
      const at = SHOW.RING_AT[i] ?? Number.POSITIVE_INFINITY
      const target = ringsOn ? ringAlphaAt(f.settle, at, SHOW.RING_FADE) : 0
      const r = this.ring[i]
      r.alpha += (target - r.alpha) * ringK
      const v = Math.max(0, Math.min(1, r.alpha))
      r.el.style.opacity = v.toFixed(3)
      r.el.style.transform = `translateY(${((1 - v) * 18).toFixed(1)}px)`
      if (v > 0.5) visible += 1
    }
    this.ringVisibleCount = visible

    this.blackout.style.opacity = f.blackout.toFixed(3)
  }
}
