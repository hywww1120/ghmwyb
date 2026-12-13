/**
 * 演出状态机：移植自 TouchDesigner 版 ctrl/state_code 的节奏与文案时间轴。
 * 状态：-1 = 尘埃/序幕，0/1/2 = 原貌/破损/遗址，ending = 结尾三行，outro = 淡出复位。
 */
import { SHOW } from './config'
import { cutPulseAt } from './cutPulse'

export type Phase = 'intro' | 'show' | 'ending' | 'outro'

export interface ShowFrame {
  time: number
  phase: Phase
  entered: boolean
  state: number
  src: number
  dst: number
  morph: number
  assemble: number
  dustPresence: number
  /** 序幕三行 + "伸手，进入" */
  intro: number[]
  prompt: number
  /** 三态正文 */
  caption: number[]
  /** 结尾三行 */
  ending: number[]
  hint: number
  blackout: number
  /** 三态权重（含过渡插值），供相机/色调混合 */
  weight: number[]
  /** 结尾阶段的粒子消散量 0..1 */
  dissolve: number
  /** 遗址停留计时（秒）：仅在遗址上稳定停留时累加，离开遗址/形变中/结尾中清零；达到 endWait 即进结尾 */
  settle: number
  /** 切态余韵 0..1：形变落定瞬间起、约 3 秒内回落 */
  cutPulse: number
}

const smooth = (x: number): number => {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))

export class Show {
  time = 0
  paused = false
  entered = false
  enterT = 0
  state = -1
  src = -1
  dst = -1
  private morphT = -1
  private morph = 0
  seen = new Set<number>()
  /** 遗址停留计时（秒）：只在遗址上稳定停留时累加，离开遗址/形变中/结尾中清零 */
  private settleT = 0
  /** 遗址停留阈值（秒），默认取 config 的 SHOW.END_WAIT；ctor 可传参便于调试/短时序仿真 */
  readonly endWait: number
  private ending = false
  private endingT = 0
  private ended = false
  private captionAlpha = [0, 0, 0]
  private introAlpha: number[] = SHOW.INTRO_LINES.map(() => 0)
  private promptAlpha = 0
  private endingAlpha = [0, 0, 0]
  private hintAlpha = 0
  private blackout = 1
  private dissolve = 0
  private autoEntered = false
  /** 上一次形变落定（切态完成）的时刻；-1e9 表示还没切过态 */
  private cutT = -1e9

  /** endWait 可传参：默认 30 秒，测试里可传 2 秒等短阈值做时序仿真 */
  constructor(endWait: number = SHOW.END_WAIT) {
    this.endWait = endWait
    this.reset()
  }

  reset(): void {
    this.time = 0
    this.entered = false
    this.enterT = 0
    this.state = -1
    this.src = -1
    this.dst = -1
    this.morphT = -1
    this.morph = 0
    this.seen.clear()
    this.settleT = 0
    this.ending = false
    this.endingT = 0
    this.ended = false
    this.captionAlpha = [0, 0, 0]
    this.introAlpha = SHOW.INTRO_LINES.map(() => 0)
    this.promptAlpha = 0
    this.endingAlpha = [0, 0, 0]
    this.hintAlpha = 0
    this.blackout = 1
    this.dissolve = 0
    this.autoEntered = false
    this.cutT = -1e9
  }

  /** 进入某个状态（或从尘埃态首次进入） */
  goTo(next: number): void {
    if (this.ended || next < 0 || next > 2) return
    if (!this.entered) {
      this.entered = true
      this.enterT = this.time
      this.state = next
      this.src = next
      this.dst = next
      this.morphT = -1
      this.morph = 1
      this.seen.add(next)
      return
    }
    if (this.ending || next === this.state) return
    this.src = this.state
    this.dst = next
    this.state = next
    this.morphT = this.time
    this.morph = 0
    this.seen.add(next)
  }

  /** 手势/键盘推来的请求；置 -1 表示无请求 */
  request(next: number): void {
    this.goTo(next)
  }

  update(dt: number): ShowFrame {
    if (!this.paused) this.time += dt
    const t = this.time

    // 开场淡入
    this.blackout = this.ended ? 0 : 1 - smooth((t - 0.15) / 1.4)

    // 序幕文字
    for (let i = 0; i < SHOW.INTRO_LINES.length; i++) {
      const [start, fade] = SHOW.INTRO_LINES[i]
      const on = smooth((t - start) / fade)
      this.introAlpha[i] = this.entered ? this.introAlpha[i] * (1 - smooth((t - this.enterT) / 0.6)) : on
    }
    const promptOn = smooth((t - SHOW.PROMPT_AT) / 0.9)
    this.promptAlpha = this.entered ? this.promptAlpha * (1 - smooth((t - this.enterT) / 0.5)) : promptOn * (1 - smooth((t - 30) / 2))

    // 无操作自动进入（序幕兜底，避免现场"没人动就一直黑"）
    if (!this.entered && t > SHOW.AUTO_ENTER && !this.autoEntered) {
      this.autoEntered = true
      this.goTo(0)
    }

    // 尘埃 ↔ 形体
    let assemble = 0
    if (this.entered) {
      assemble = smooth((t - this.enterT) / SHOW.ENTER_ASSEMBLE)
    }

    // 状态间形变
    if (this.morphT >= 0) {
      this.morph = smooth((t - this.morphT) / SHOW.TRANS)
      if (this.morph >= 1) {
        this.morphT = -1
        this.src = this.dst
        // 切态落定：给一记余韵（镜头轻推 + 低通收紧），由 frame() 读时刻算包络
        this.cutT = t
      }
    }

    // 正文淡入淡出
    for (let k = 0; k < 3; k++) {
      const target = this.entered && !this.ending && this.state === k ? 1 : 0
      const rate = Math.min(1, dt / Math.max(SHOW.TXT_FADE, 0.05)) * (target > this.captionAlpha[k] ? 1 : 1.8)
      this.captionAlpha[k] += (target - this.captionAlpha[k]) * rate
    }

    // 角标提示
    {
      const target = this.entered && !this.ending ? 1 : 0
      this.hintAlpha += (target - this.hintAlpha) * Math.min(1, dt / 0.8)
    }

    // 遗址停留计时：只有「已进入 & 尚未结尾 & 处于遗址态 & 形变已落定」才保留计时，
    // 离开遗址、形变中或已进结尾立即清零（中途切走再回来必须重新计满 endWait）；
    // paused 时冻结（不累加也不清零），与 time 的暂停语义一致。
    const settled = this.morphT < 0
    if (!this.entered || this.ending || this.state !== 2 || !settled) {
      this.settleT = 0
    } else if (!this.paused) {
      this.settleT += dt
    }

    // 结尾：三态都看过、形变落定，且在遗址上停留满 endWait 秒
    if (!this.ending && !this.ended && this.seen.size >= 3 && settled && this.settleT >= this.endWait) {
      this.ending = true
      this.endingT = t
    }
    if (this.ending) {
      const et = t - this.endingT
      this.dissolve = smooth(et / 1.2)
      assemble *= 1 - this.dissolve
      for (let i = 0; i < 3; i++) {
        this.endingAlpha[i] = smooth((et - SHOW.END_AT[i]) / SHOW.END_FADE)
      }
      const holdEnd = SHOW.END_HOLD + SHOW.END_RETURN
      const out = smooth((et - (holdEnd - SHOW.END_OUT)) / SHOW.END_OUT)
      this.blackout = out
      if (out >= 1 && !this.ended) {
        this.ended = true
      }
      if (this.ended) this.phase_outro(dt)
    }

    return this.frame(assemble)
  }

  private phase_outro(dt: number): void {
    // 结尾淡出后停留 END_RETURN 秒，再自动回到序幕
    if (this.ended && this.time - this.endingT > SHOW.END_HOLD + SHOW.END_RETURN) {
      this.reset()
    }
    void dt
  }

  private frame(assemble: number): ShowFrame {
    const w = [0, 0, 0]
    if (this.entered) {
      const m = this.morph
      const hasA = this.src >= 0
      const hasB = this.dst >= 0
      if (this.morphT >= 0 && hasA && hasB && this.src !== this.dst) {
        w[this.src] = 1 - m
        w[this.dst] = m
      } else {
        // 首次从尘埃态进入时 src 仍是 -1，只能取 dst；两者都无效才算"无权重"
        const k = hasB ? this.dst : this.src
        if (k >= 0) w[k] = 1
      }
    }

    const dustPresence = this.entered ? 0.25 + 0.75 * Math.min(1, assemble * 2.5) : 0.16

    const phase: Phase = this.ended
      ? 'outro'
      : this.ending
        ? 'ending'
        : this.entered
          ? 'show'
          : 'intro'

    return {
      time: this.time,
      phase,
      entered: this.entered,
      state: this.state,
      src: this.src,
      dst: this.dst,
      morph: this.morphT >= 0 ? this.morph : 1,
      assemble,
      dustPresence,
      intro: this.introAlpha.slice(),
      prompt: this.promptAlpha,
      caption: this.captionAlpha.slice(),
      ending: this.endingAlpha.slice(),
      hint: this.hintAlpha,
      blackout: this.ended ? 1 : this.blackout,
      weight: w,
      dissolve: this.dissolve,
      settle: this.settleT,
      cutPulse: cutPulseAt(this.time - this.cutT, SHOW.cut.rise, SHOW.cut.fall),
    }
  }
}

export { smooth, clamp01 }
