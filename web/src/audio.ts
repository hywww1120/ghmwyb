/**
 * 声音：全部用 WebAudio 合成，不依赖外部音频文件（离线单文件也不增加体积）。
 * 低频 drone 铺底 + 聚合时的 whoosh + 落定时的 chime。
 */
import { AUDIO } from './config'

export class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private droneGain: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private started = false
  muted = false

  /** 必须由用户手势触发（浏览器自动播放策略） */
  async start(): Promise<void> {
    if (this.started) return
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    this.ctx = ctx
    const master = ctx.createGain()
    master.gain.value = AUDIO.master
    master.connect(ctx.destination)
    this.master = master

    // 噪声缓冲（whoosh 用）
    const len = Math.floor(ctx.sampleRate * 1.4)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    this.noiseBuf = buf

    // 铺底 drone：两个略微失谐的低频振荡 + 一个五度泛音
    const droneGain = ctx.createGain()
    droneGain.gain.value = 0
    const droneFilter = ctx.createBiquadFilter()
    droneFilter.type = 'lowpass'
    droneFilter.frequency.value = 320
    droneFilter.Q.value = 0.7
    droneGain.connect(droneFilter)
    droneFilter.connect(master)
    this.droneGain = droneGain

    const freqs = [55, 55.35, 82.5]
    const gains = [0.5, 0.42, 0.18]
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator()
      osc.type = i === 2 ? 'triangle' : 'sine'
      osc.frequency.value = f
      const g = ctx.createGain()
      g.gain.value = gains[i]
      osc.connect(g)
      g.connect(droneGain)
      osc.start()
    })

    // 缓慢的呼吸式起伏
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.055
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = 0.28
    lfo.connect(lfoGain)
    lfoGain.connect(droneGain.gain)
    lfo.start()

    droneGain.gain.setTargetAtTime(AUDIO.drone, ctx.currentTime, 3.0)
    this.started = true
  }

  setMuted(m: boolean): void {
    this.muted = m
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : AUDIO.master, this.ctx.currentTime, 0.2)
    }
  }

  /** 粒子聚合 / 切换时的气流声 */
  whoosh(strength = 1): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !this.noiseBuf || !master) return
    const now = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 0.9
    bp.frequency.setValueAtTime(240, now)
    bp.frequency.exponentialRampToValueAtTime(2600, now + 1.1)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(AUDIO.whoosh * strength, now + 0.12)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35)
    src.connect(bp)
    bp.connect(g)
    g.connect(master)
    src.start(now)
    src.stop(now + 1.45)
  }

  /** 状态落定的清音 */
  chime(idx = 0): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    const now = ctx.currentTime
    const base = [392, 349.23, 293.66][idx % 3]
    ;[1, 2.01, 2.99].forEach((mul, i) => {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = base * mul
      const g = ctx.createGain()
      const peak = AUDIO.chime * [1, 0.36, 0.16][i]
      g.gain.setValueAtTime(0.0001, now)
      g.gain.exponentialRampToValueAtTime(peak, now + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.6 + i * 0.4)
      osc.connect(g)
      g.connect(master)
      osc.start(now)
      osc.stop(now + 3.2)
    })
  }

  /** 进入 / 重播时的低频涌起 */
  swell(): void {
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(110, now)
    osc.frequency.exponentialRampToValueAtTime(44, now + 2.4)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.35)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 3.0)
    osc.connect(g)
    g.connect(master)
    this.whoosh(0.9)
    osc.start(now)
    osc.stop(now + 3.1)
  }
}
