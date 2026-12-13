import * as THREE from 'three'
import { SceneApp } from './scene'
import { ParticleField } from './particles'
import { NearDust } from './nearDust'
import { CameraRig } from './cameraRig'
import { Overlay } from './overlay'
import { Show, type ShowFrame } from './show'
import { Input } from './input'
import { GestureInput } from './gesture'
import { AudioEngine } from './audio'
import { loadCloudBuffer } from './assets'
import { parseCloud } from './cloud'
import { GESTURE, PARTICLES } from './config'

const params = new URLSearchParams(location.search)
const NO_GESTURE = params.has('nogesture')
const NO_FX = params.has('nofx')
const SEEK = params.has('seek') ? Number(params.get('seek')) : null
const FREEZE = params.has('freeze') ? Number(params.get('freeze')) : null
const DWELL = params.has('dwell') ? Number(params.get('dwell')) : null
const STILL = params.has('still')
/** 无头调试：改写「遗址停留满多久才进结尾」（秒），便于短时序核验 END_WAIT */
const END_WAIT = params.has('endwait') ? Number(params.get('endwait')) : null
/** 无头调试：直接注入手势瞄准值，如 ?aim=0.8,-0.3（跳过平滑，取图可复现） */
const AIM = ((): { x: number; y: number } | null => {
  const v = params.get('aim')
  if (v === null) return null
  const parts = v.split(',').map(Number)
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null
  return { x: Math.max(-1, Math.min(1, parts[0])), y: Math.max(-1, Math.min(1, parts[1])) }
})()
const FORCE_STATE = params.has('state') ? Number(params.get('state')) : null
/** 无头调试：注入手在画面里的位置（镜像后 0..1），如 ?hand=0.5,0.5 */
const HAND = ((): { x: number; y: number } | null => {
  const v = params.get('hand')
  if (v === null) return null
  const p = v.split(',').map(Number)
  if (p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null
  return { x: Math.max(0, Math.min(1, p[0])), y: Math.max(0, Math.min(1, p[1])) }
})()
/** 无头调试：注入手速（米/秒），如 ?handvel=14,0 —— 用于核验拖尾 */
const HANDVEL = ((): { x: number; y: number } | null => {
  const v = params.get('handvel')
  if (v === null) return null
  const p = v.split(',').map(Number)
  if (p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null
  return { x: p[0], y: p[1] }
})()
/** 无头取图用：隐藏文字层与 HUD（HUD 文本仍可通过 dump-dom 读到内容） */
const NO_TEXT = params.has('notext')

const TINT_KEYS = ['intact', 'damaged', 'ruins'] as const

// 调参用 URL 覆盖（只影响本次加载，便于无头取图时做参数扫描）
const setNum = (obj: object, key: string, param: string): void => {
  const v = params.get(param)
  if (v !== null && Number.isFinite(Number(v))) (obj as Record<string, unknown>)[key] = Number(v)
}
setNum(PARTICLES, 'dustRadius', 'dustr')
setNum(PARTICLES, 'dustPx', 'dustpx')
setNum(PARTICLES, 'dustBright', 'dustbright')
setNum(PARTICLES, 'dustFlow', 'dustflow')
setNum(PARTICLES, 'dustRadialPow', 'dustpow')
setNum(PARTICLES.nearDust, 'brightness', 'nearbright')
setNum(PARTICLES.hand, 'radius', 'handr')
setNum(PARTICLES.hand, 'push', 'handpush')
setNum(PARTICLES.hand, 'trail', 'handtrail')
setNum(PARTICLES.hand, 'glow', 'handglow')
/** 分层排查：?hide=field 隐藏 40 万主尘埃；?hide=near 隐藏 62 万近景尘埃 */
const HIDE = new Set((params.get('hide') ?? '').split(',').filter(Boolean))

async function boot(): Promise<void> {
  const host = document.getElementById('app') as HTMLDivElement
  const canvas = document.createElement('canvas')
  canvas.id = 'gl'
  host.appendChild(canvas)

  const loading = document.createElement('div')
  loading.className = 'loading'
  loading.textContent = '正在载入点云…'
  host.appendChild(loading)

  const app = new SceneApp(canvas)
  const overlay = new Overlay(host)
  if (NO_TEXT) overlay.root.style.display = 'none'
  const show = new Show(END_WAIT !== null && Number.isFinite(END_WAIT) ? END_WAIT : undefined)
  const audio = new AudioEngine()

  const data = parseCloud(await loadCloudBuffer())
  const field = new ParticleField(data)
  const nearDust = new NearDust()
  if (!params.has('noparticles')) {
    if (!HIDE.has('field')) app.scene.add(field.points)
    if (!HIDE.has('near')) app.scene.add(nearDust.points)
  }
  const rig = new CameraRig(app.camera, data.models, data.boundsMin, data.boundsSize)

  loading.textContent = '准备画面…'
  const gesture = new GestureInput(
    (idx) => {
      const wasEntered = show.entered
      void audio.start()
      show.goTo(idx)
      if (wasEntered) audio.whoosh(1)
      else audio.swell()
    },
    DWELL !== null && Number.isFinite(DWELL) && DWELL > 0 ? DWELL : undefined,
  )
  // 手势在后台唤醒：绝不阻塞开场（没有摄像头或用户未授权也要能跑）
  if (!NO_GESTURE) {
    void gesture
      .init()
      .then(() => gesture.startCamera())
      .catch(() => {
        gesture.state.error = '手势不可用，按 1/2/3 切换'
      })
  }

  // ---- 键盘 ----
  let hideText = false
  let paused = false
  const debug = document.createElement('div')
  debug.className = 'debug'
  host.appendChild(debug)
  let showDebug = params.has('debug')
  if (NO_TEXT) debug.style.display = 'none'
  // 音频状态兜底写进 data-audio：无头截图里 rAF 只跑几帧，改用 250ms 定时器落盘
  if (showDebug) {
    setInterval(() => {
      document.documentElement.dataset.audio = JSON.stringify({
        ctx: audio.contextState,
        ready: audio.musicReady,
        playing: audio.musicPlaying,
        dur: Number(audio.musicDuration.toFixed(2)),
        level: Number(audio.musicLevel.toFixed(4)),
        err: audio.musicError,
      })
    }, 250)
  }

  new Input({
    onAnyInput: () => {
      void audio.start()
    },
    onState: (idx) => {
      const wasEntered = show.entered
      show.goTo(idx)
      if (wasEntered) audio.whoosh(0.8)
      else audio.swell()
    },
    onRelease: () => {
      /* 保留键位：松开强制，交回手势 */
    },
    onReplay: () => {
      show.reset()
      audio.swell()
    },
    onFullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen()
      else void host.requestFullscreen()
    },
    onMute: () => audio.setMuted(!audio.muted),
    onGesture: () => {
      if (gesture.state.running) gesture.stop()
      else void gesture.startCamera()
    },
    onPause: () => {
      paused = !paused
      show.paused = paused
    },
    onHideText: () => {
      hideText = !hideText
      overlay.root.style.opacity = hideText ? '0' : '1'
    },
    onDebug: () => {
      showDebug = !showDebug
      debug.style.display = showDebug ? 'block' : 'none'
    },
    onStep: (d) => {
      const cur = show.state < 0 ? -1 : show.state
      const next = Math.max(0, Math.min(2, cur + d))
      show.goTo(next)
    },
  })

  // 自动播放：进入即跑序幕，点击/按键再解锁声音
  const setShowTime = (v: number): void => {
    ;(show as unknown as { time: number }).time = v
  }
  if (SEEK !== null) setShowTime(SEEK)
  if (FREEZE !== null) {
    setShowTime(FREEZE)
    show.paused = true
  }
  if (FORCE_STATE !== null) {
    show.goTo(FORCE_STATE)
    ;(show as unknown as { enterT: number }).enterT = show.time - 10
  }
  // 调试：直接跳到结尾序列（三态都已看过）用于核验
  if (params.has('ending')) {
    const raw = show as unknown as {
      entered: boolean
      enterT: number
      state: number
      seen: Set<number>
      morphT: number
      morph: number
    }
    raw.entered = true
    raw.enterT = show.time - 20
    raw.state = 0
    raw.seen = new Set([0, 1, 2])
    raw.morphT = -1
    raw.morph = 1
    show.paused = false
    // 直接落在结尾时间轴的某一秒（配 freeze 使用可得到稳定画面）
    const et = Number(params.get('endinget'))
    if (Number.isFinite(et) && et > 0) {
      const er = show as unknown as { ending: boolean; endingT: number }
      er.ending = true
      er.endingT = show.time - et
    }
    // 无头取图用：结尾调试后重新冻结时间，保证截图可复现
    if (params.has('pauseafter')) show.paused = true
  }
  // 调试：直接落到「遗址 + 三态都看过」，配合 ?endwait= 可短时序核验结尾等待
  if (params.has('waitruins')) {
    const raw = show as unknown as {
      entered: boolean
      enterT: number
      state: number
      seen: Set<number>
      morphT: number
      morph: number
    }
    raw.entered = true
    raw.enterT = show.time - 20
    raw.state = 2
    raw.seen = new Set([0, 1, 2])
    raw.morphT = -1
    raw.morph = 1
  }
  // 调试：冻结在两次状态切换之间的某一进度（核验爆散/收束过程）
  {
    const from = Number(params.get('from'))
    const to = Number(params.get('to'))
    const prog = Number(params.get('mprog'))
    if (
      params.has('from') &&
      params.has('to') &&
      params.has('mprog') &&
      Number.isInteger(from) &&
      Number.isInteger(to) &&
      Number.isFinite(prog)
    ) {
      const raw = show as unknown as {
        entered: boolean
        enterT: number
        state: number
        src: number
        dst: number
        morph: number
        morphT: number
        assemble: number
        seen: Set<number>
      }
      raw.entered = true
      raw.enterT = show.time - 10
      raw.state = from
      raw.src = from
      raw.dst = to
      raw.morph = Math.min(1, Math.max(0, prog))
      raw.morphT = show.time - raw.morph * 2.2
      raw.assemble = 1
      raw.seen = new Set([from])
    }
  }

  rig.frozen = STILL
  // 调试：把相机漂移冻结在某一时刻（?still&rigt=47.5），用于复现特定取景
  if (params.has('rigt')) {
    const rt = Number(params.get('rigt'))
    if (Number.isFinite(rt)) {
      rig.setTime(rt)
      rig.frozen = true
    }
  }

  const clock = new THREE.Clock()
  let fpsAcc = 0
  let fpsN = 0
  let fps = 0
  let wasMorphing = false

  const tint = new THREE.Color()
  const dustColor = new THREE.Color(...PARTICLES.dustColor)

  // 手在场：世界空间里的扰动圆心（平滑/速度由识别帧差分得到）
  const handSmooth = new THREE.Vector3()
  const handGoal = new THREE.Vector3()
  const handPrev = new THREE.Vector3()
  const handVel = new THREE.Vector3()
  const ndcTmp = new THREE.Vector3()
  let handPresence = 0
  let handInited = false

  const resize = (): void => {
    const dpr = window.devicePixelRatio || 1
    app.resize(window.innerWidth, window.innerHeight, dpr)
    overlay.resize(window.innerWidth, window.innerHeight)
  }
  window.addEventListener('resize', resize)
  resize()

  const applyFrame = (f: ShowFrame): void => {
    // 色调按三态权重混合
    let r = 0
    let g = 0
    let b = 0
    let wsum = 0
    for (let i = 0; i < 3; i++) {
      const w = f.weight[i]
      if (w <= 0) continue
      const t = PARTICLES.tint[TINT_KEYS[i]]
      r += t[0] * w
      g += t[1] * w
      b += t[2] * w
      wsum += w
    }
    if (wsum > 0) tint.setRGB(r / wsum, g / wsum, b / wsum)
    else tint.setRGB(1, 1, 1)

    const dstIdx = f.dst >= 0 ? f.dst : f.src >= 0 ? f.src : 0

    field.update({
      time: f.time,
      morph: f.morph,
      assemble: f.assemble,
      src: f.src < 0 ? 0 : f.src,
      dst: f.src < 0 && f.dst < 0 ? 0 : dstIdx,
      tint,
      dustColor,
      // 尘埃球球心贴住相机 → 序幕/结尾的尘埃光晕 360° 均匀
      dustOrigin: app.camera.position,
      focusDist: rig.focusDist,
      projScale: app.projScale(),
      intensity: PARTICLES.intensity * (0.55 + 0.45 * Math.min(1, f.assemble + 0.3)),
      sizeMul: PARTICLES.sizeMul,
      handPos: handSmooth,
      handVel,
      handPresence,
    })

    // 近景尘埃：跟着相机走，成形后留一层薄雾
    app.camera.updateMatrixWorld()
    const view = app.camera.matrixWorldInverse.copy(app.camera.matrixWorld).invert()
    nearDust.update({
      time: f.time,
      camPos: app.camera.position,
      view,
      proj: app.camera.projectionMatrix,
      intensity: PARTICLES.intensity,
      focusDist: rig.focusDist,
      ambient: f.assemble,
    })

    // 尘埃态整体压暗（序幕以文字为主，粒子只做氛围）
    if (!f.entered) {
      field.uniforms.uIntensity.value = PARTICLES.intensity * 0.9
      field.uniforms.uDustBright.value = PARTICLES.dustBright * (0.55 + 0.45 * f.dustPresence)
    } else {
      field.uniforms.uDustBright.value = PARTICLES.dustBright * (0.7 + 0.3 * f.dustPresence)
    }
  }

  let nFrames = 0

  const loop = (): void => {
    nFrames++
    const dtRaw = clock.getDelta()
    const dt = Math.min(dtRaw, 0.05)

    if (params.has('fakehand')) gesture.debugHand = params.get('fakehand')
    if (HAND !== null) gesture.debugHandPos = { cx: HAND.x, cy: HAND.y, span: 0.17 }
    if (!NO_GESTURE || gesture.debugHand !== null || HAND !== null) gesture.poll(dt)

    const f = show.update(dt)
    // 手势瞄准 → 相机（?aim 注入优先，无手势时恒为 0）
    rig.aim.set(AIM !== null ? AIM.x : gesture.state.aim.x, AIM !== null ? AIM.y : gesture.state.aim.y)
    rig.update(dt, f, app.camera.aspect)

    // ---- 手 → 世界坐标：把手中心投到「相机→主体」的距离平面上 ----
    const hand = gesture.state.hand
    let presenceGoal = 0
    if (hand) {
      app.camera.updateMatrixWorld()
      ndcTmp.set(hand.cx * 2 - 1, -(hand.cy * 2 - 1), 0.5)
      ndcTmp.unproject(app.camera).sub(app.camera.position).normalize()
      handGoal.copy(app.camera.position).addScaledVector(ndcTmp, Math.max(rig.focusDist, 1))
      presenceGoal = 1
      if (!handInited) {
        handSmooth.copy(handGoal)
        handPrev.copy(handGoal)
        handInited = true
      }
    }
    handPresence += (presenceGoal - handPresence) * (1 - Math.exp(-dt / PARTICLES.hand.smoothTau))
    if (presenceGoal > 0) {
      handSmooth.lerp(handGoal, 1 - Math.exp(-dt / PARTICLES.hand.smoothTau))
    }
    handVel.copy(handSmooth).sub(handPrev).divideScalar(Math.max(dt, 1e-3))
    const velLen = handVel.length()
    if (velLen > PARTICLES.hand.velMax) handVel.multiplyScalar(PARTICLES.hand.velMax / velLen)
    handPrev.copy(handSmooth)
    if (HANDVEL !== null) handVel.set(HANDVEL.x, HANDVEL.y, 0)

    applyFrame(f)
    overlay.setGesture(
      gesture.state.progress,
      gesture.state.name !== null,
      GESTURE.labels[gesture.state.name ?? ''] ?? '',
    )
    overlay.update(f)
    if (NO_FX) {
      app.renderer.render(app.scene, app.camera)
    } else {
      app.render(f.time)
    }

    // 形变结束的清音
    const morphing = f.src !== f.dst
    if (wasMorphing && !morphing) audio.chime(f.dst)
    wasMorphing = morphing

    fpsAcc += dtRaw
    fpsN++
    if (fpsAcc > 0.5) {
      fps = Math.round(fpsN / fpsAcc)
      fpsAcc = 0
      fpsN = 0
    }
    if (showDebug) {
      const g = gesture.state
      debug.textContent =
        `t ${f.time.toFixed(2)}s · frames ${nFrames} · fps ${fps} · points ${data.count.toLocaleString()} · phase ${f.phase}` +
        ` · state ${f.state} (src ${f.src} → dst ${f.dst}) · morph ${f.morph.toFixed(2)}` +
        ` · assemble ${f.assemble.toFixed(2)} · dist ${rig.focusDist.toFixed(1)}m` +
        ` · settle ${f.phase === 'ending' ? '—' : f.settle.toFixed(1)}s/${show.endWait.toFixed(0)}s` +
        ` · aim ${g.aim.x.toFixed(2)},${g.aim.y.toFixed(2)}` +
        ` yaw ${((rig.appliedAimYaw * 180) / Math.PI).toFixed(1)}°` +
        ` roll ${((rig.appliedAimRoll * 180) / Math.PI).toFixed(1)}°` +
        ` · gesture ${g.name ?? '—'} ${(g.progress * 100).toFixed(0)}%` +
        (g.error ? ` · ${g.error}` : '') +
        ` · vp ${app.width.toFixed(0)}x${app.height.toFixed(0)} ar ${app.camera.aspect.toFixed(3)}` +
        ` · w ${f.weight.map((v) => v.toFixed(2)).join('/')}`
      // 无头核验：同一份读数再落一份机器可读的 JSON（dump-dom 里 grep data-hud 即可）
      document.documentElement.dataset.hud = JSON.stringify({
        t: Number(f.time.toFixed(3)),
        frames: nFrames,
        phase: f.phase,
        state: f.state,
        entered: f.entered,
        assemble: Number(f.assemble.toFixed(3)),
        settle: Number(f.settle.toFixed(3)),
        endWait: show.endWait,
        aim: [Number(g.aim.x.toFixed(3)), Number(g.aim.y.toFixed(3))],
        injectedAim: AIM,
        yawDeg: Number(((rig.appliedAimYaw * 180) / Math.PI).toFixed(2)),
        rollDeg: Number(((rig.appliedAimRoll * 180) / Math.PI).toFixed(2)),
        hand: {
          p: Number(handPresence.toFixed(3)),
          x: Number(handSmooth.x.toFixed(2)),
          y: Number(handSmooth.y.toFixed(2)),
          z: Number(handSmooth.z.toFixed(2)),
          v: Number(handVel.length().toFixed(2)),
        },
      })
    }

    requestAnimationFrame(loop)
  }

  loading.remove()
  requestAnimationFrame(loop)

  // 预热点云编译，避免第一帧卡顿
  if (NO_FX) app.renderer.render(app.scene, app.camera)
  else app.render(show.time)

  if (params.has('autostart')) void audio.start()
}

boot().catch((err) => {
  const el = document.createElement('pre')
  el.className = 'fatal'
  el.textContent = `启动失败：${(err as Error).message}\n${(err as Error).stack ?? ''}`
  document.body.appendChild(el)
  console.error(err)
})
