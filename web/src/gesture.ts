/**
 * 摄像头手势：MediaPipe GestureRecognizer（离线 wasm + 模型，全部本地加载）。
 * 稳定识别 = 同一手势持续 dwell 秒；触发后需先"离手"才允许下一次，避免连击。
 */
import { FilesetResolver, GestureRecognizer, type GestureRecognizerResult } from '@mediapipe/tasks-vision'
import { GESTURE } from './config'
import { aimFromHands, classifyHands, handPoseFromHands, smoothAim } from './gestureRules'
import type { Aim, HandPose, HandTop } from './gestureRules'
import { loadGestureAssets } from './assets'

export interface GestureState {
  ready: boolean
  running: boolean
  /** 当前稳定识别到的手势名 */
  name: string | null
  /** 0..1 保持进度 */
  progress: number
  error: string | null
  /** 手部瞄准（已平滑）：x 横向 -1..1，y 滚转 -1..1 */
  aim: Aim
  /** 手在画面里的位置（未平滑，原始帧；null = 这一帧没看到手） */
  hand: HandPose | null
}

export class GestureInput {
  readonly video: HTMLVideoElement
  state: GestureState = {
    ready: false,
    running: false,
    name: null,
    progress: 0,
    error: null,
    aim: { x: 0, y: 0 },
    hand: null,
  }

  private recognizer: GestureRecognizer | null = null
  private stream: MediaStream | null = null
  private lastTs = -1
  private dwellIdx = -1
  private dwellTime = 0
  private armed = true
  private lastSeen = ''
  private releaseTimer = 0
  private onTrigger: (idx: number) => void
  /** 保持多久触发（默认 GESTURE.dwell，可用 ?dwell= 覆盖） */
  readonly dwell: number

  constructor(onTrigger: (idx: number) => void, dwell: number = GESTURE.dwell) {
    this.onTrigger = onTrigger
    this.dwell = Math.max(0.02, dwell)
    this.video = document.createElement('video')
    this.video.playsInline = true
    this.video.muted = true
    this.video.autoplay = true
    this.video.className = 'cam'
  }

  async init(): Promise<void> {
    try {
      const assets = await loadGestureAssets()
      const fileset = {
        wasmLoaderPath: assets.wasmLoaderUrl,
        wasmBinaryPath: assets.wasmBinaryUrl,
      } as unknown as Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>

      const recognizer = await GestureRecognizer.createFromOptions(fileset, {
        baseOptions: {
          modelAssetBuffer: assets.modelBuffer,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      })
      this.recognizer = recognizer
      this.state.ready = true
    } catch (err) {
      this.state.error = `手势模型加载失败：${(err as Error).message}`
      // GPU delegate 失败时退回 CPU 再试
      try {
        const assets = await loadGestureAssets()
        const fileset = {
          wasmLoaderPath: assets.wasmLoaderUrl,
          wasmBinaryPath: assets.wasmBinaryUrl,
        } as unknown as Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
        this.recognizer = await GestureRecognizer.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: assets.modelBuffer, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
        })
        this.state.ready = true
        this.state.error = null
      } catch (err2) {
        this.state.error = `手势不可用：${(err2 as Error).message}`
      }
    }
  }

  async startCamera(): Promise<void> {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      })
      this.video.srcObject = this.stream
      await this.video.play()
      this.state.running = true
    } catch (err) {
      this.state.error = `摄像头不可用：${(err as Error).message}`
    }
  }

  /** 调试/无摄像头演示：直接注入"看到的手"（'Closed_Fist' / 'Open_Palm' / 'BOTH_OPEN'） */
  debugHand: string | null = null

  /** 调试/无摄像头演示：注入的瞄准量（null = 没有手，平滑回中） */
  debugAim: Aim | null = null

  /** 调试/无摄像头演示：注入手在画面里的位置（镜像后 0..1 坐标） */
  debugHandPos: HandPose | null = null

  /** 用最新一帧的目标平滑更新 state.aim；target=null 表示没看到手，平滑回中 */
  private updateAim(target: Aim | null, dt: number): void {
    const next = smoothAim(this.state.aim, target, dt, GESTURE.aim.smoothTau)
    // 原地写回，保持 state.aim 引用稳定
    this.state.aim.x = next.x
    this.state.aim.y = next.y
  }

  /** 每帧调用；返回本次是否触发了手势 */
  poll(dt: number): number {
    let tops: HandTop[]
    let aimTarget: Aim | null = null
    let handTarget: HandPose | null = null

    if (this.debugHand !== null || this.debugHandPos !== null) {
      // 注入模式：不碰摄像头，直接构造"看到的手"
      const h = this.debugHand
      tops =
        h === null
          ? []
          : h === 'BOTH_OPEN'
            ? [
                { name: 'Open_Palm', score: 1 },
                { name: 'Open_Palm', score: 1 },
              ]
            : [{ name: h, score: 1 }]
      aimTarget = this.debugAim
      handTarget = this.debugHandPos
      // 用瞄准值合成一个画面位置，方便 ?fakehand + ?aim 时也能看到手在场效果
      if (!handTarget && this.debugAim) {
        handTarget = {
          cx: 0.5 + this.debugAim.x * GESTURE.aim.spanX,
          cy: 0.5 - this.debugAim.y * 0.2,
          span: 0.17,
        }
      }
    } else {
      const rec = this.recognizer
      if (!rec || !this.state.running || this.video.readyState < 2) {
        this.updateAim(null, dt)
        this.state.hand = null
        return -1
      }

      const ts = performance.now()
      if (ts <= this.lastTs) {
        this.updateAim(null, dt)
        this.state.hand = null
        return -1
      }
      this.lastTs = ts

      let result: GestureRecognizerResult
      try {
        result = rec.recognizeForVideo(this.video, ts)
      } catch {
        this.updateAim(null, dt)
        this.state.hand = null
        return -1
      }

      // 每只手取置信度最高的手势，只保留过阈值的
      tops = []
      for (const perHand of result.gestures ?? []) {
        const top = perHand?.[0]
        if (top && top.score >= GESTURE.minScore) tops.push({ name: top.categoryName, score: top.score })
      }

      // 瞄准只用本次识别的最新 landmarks；没手 → null（平滑回中，不复用旧帧）
      aimTarget = aimFromHands(result.landmarks ?? [], GESTURE.aim)
      handTarget = handPoseFromHands(result.landmarks ?? [])
    }

    this.updateAim(aimTarget, dt)
    this.state.hand = handTarget

    // 规则：双手都张开 = 破损；单手 = 按单手势映射（握拳=原貌 / 张开=遗址）
    const rule = classifyHands(tops, GESTURE.map, GESTURE.twoHandOpen)
    const name = rule?.name ?? null
    const idx = rule?.idx ?? -1

    if (name && idx >= 0) {
      if (idx === this.dwellIdx) this.dwellTime += dt
      else {
        this.dwellIdx = idx
        this.dwellTime = 0
      }
      this.state.name = name
      this.state.progress = Math.min(1, this.dwellTime / this.dwell)

      if (name !== this.lastSeen) {
        this.lastSeen = name
        this.releaseTimer = 0
      }

      if (this.armed && this.dwellTime >= this.dwell) {
        this.armed = false
        this.dwellTime = 0
        this.state.progress = 0
        this.onTrigger(idx)
        return idx
      }
      return -1
    }

    // 离手：累计一段时间后允许下一次触发
    this.state.name = null
    this.state.progress = 0
    this.dwellIdx = -1
    this.dwellTime = 0
    this.releaseTimer += dt
    if (!this.armed && this.releaseTimer > GESTURE.releaseGap) this.armed = true
    this.lastSeen = ''
    return -1
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.state.running = false
  }
}
