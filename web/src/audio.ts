/**
 * 声音：全部用 WebAudio 合成，不依赖外部音频文件（离线单文件也不增加体积）。
 * 低频 drone 铺底 + 聚合时的 whoosh + 落定时的 chime。
 */
import { AUDIO } from './config'
import { loadMusicBuffer } from './assets'

export class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private droneGain: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private started = false
  muted = false
  /** 背景音乐状态（?debug 时写进 data-audio，方便无头校验） */
  musicReady = false
  musicPlaying = false
  musicDuration = 0
  musicError: string | null = null
  private musicGain: GainNode | null = null
  private droneFilter: BiquadFilterNode | null = null
  private cutPulse = 0
  private droneHz = 320

  /** 必须由用户手势触发（浏览器自动播放策略） */
  async start(): Promise<void> {
    if (this.started) {
      // 浏览器可能把 ctx 挂起（自动播放策略）：已启动过也要再 resume 一次
      if (this.ctx?.state === 'suspended') void this.ctx.resume()
      return
    }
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
    this.droneFilter = droneFilter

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

    // 背景音乐：解码 public/audio/bgm.m4a -> 循环 -> 淡入（走 master，静音键一起生效）
    const musicGain = ctx.createGain()
    musicGain.gain.value = 0
    musicGain.connect(master)
    this.musicGain = musicGain
    void this.startMusic(ctx, musicGain)
    if (ctx.state === 'suspended') void ctx.resume()
    this.started = true
  }

  /** 背景音乐当前增益（淡入过程可读，调试用） */
  get musicLevel(): number {
    return this.musicGain ? this.musicGain.gain.value : 0
  }

  get contextState(): string {
    return this.ctx?.state ?? 'none'
  }

  /** 切态余韵：drone 低通在形变落定后短暂收紧再放开 */
  setCutPulse(v: number): void {
    this.cutPulse = Math.max(0, Math.min(1, v))
    if (!this.ctx || !this.droneFilter) return
    const hz = 320 * (1 - AUDIO.cutDip * this.cutPulse)
    this.droneHz = hz
    this.droneFilter.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.12)
  }

  get cutPulseValue(): number {
    return this.cutPulse
  }

  get droneHzValue(): number {
    return this.droneHz
  }

  /** 背景音乐：解码后循环播放，AUDIO.musicFadeIn 秒内从 0 淡到 AUDIO.music */
  private async startMusic(ctx: AudioContext, gain: GainNode): Promise<void> {
    try {
      const bytes = await loadMusicBuffer()
      const buffer = await ctx.decodeAudioData(bytes)
      this.musicDuration = buffer.duration
      this.musicReady = true
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      src.connect(gain)
      const t0 = ctx.currentTime + 0.12
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.linearRampToValueAtTime(AUDIO.music, t0 + AUDIO.musicFadeIn)
      src.start(t0)
      this.musicPlaying = true
    } catch (err) {
      this.musicError = err instanceof Error ? err.message : String(err)
      console.warn('背景音乐加载失败', err)
    }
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
    g.gain.exponentialRampToValueAtTime(AUDIO.swell, now + 0.35)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 3.0)
    osc.connect(g)
    g.connect(master)
    this.whoosh(0.9)
    osc.start(now)
    osc.stop(now + 3.1)
  }
}
