/**
 * 相机：每帧按"当前状态权重"拟合取景，再叠加缓慢环绕、呼吸、手持噪声。
 * 单位 = 米；眼高压到 1.2–2.4 m，让观众以人的尺度仰望城墙（沉浸感来源之一）。
 */
import * as THREE from 'three'
import { CAMERA } from './config'
import type { ModelMeta } from './cloud'
import type { ShowFrame } from './show'

const noise1 = (seed: number, t: number): number => {
  const a = Math.sin(t * 0.73 + seed * 12.3) * 0.5
  const b = Math.sin(t * 1.91 + seed * 4.7) * 0.3
  const c = Math.sin(t * 0.31 + seed * 2.1) * 0.2
  return a + b + c
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  /** 冻结漂移（截图/对拍用） */
  frozen = false
  private t = 0
  private models: ModelMeta[]
  private dustCenter = new THREE.Vector3()
  private dustDist = 30
  private target = new THREE.Vector3()
  private current: THREE.Vector3
  private lookAtPoint: THREE.Vector3
  private tmpA = new THREE.Vector3()
  private tmpB = new THREE.Vector3()
  focusDist = 40
  /**
   * 手势瞄准量（-1..1，已由 gesture.ts 平滑）：
   * x = 手在画面里的横向位置（右正）→ 相机绕目标偏航；y = 手腕→中指根的滚转 → 相机滚转。
   */
  readonly aim = new THREE.Vector2()
  /** 手掌远近（-1..1，已由 gesture.ts 平滑）：正 = 手更靠近镜头 → 相机推近 */
  aimDepth = 0
  /** 上一帧实际生效的手势偏航 / 滚转 / 深度（已乘 assemble 增益），HUD 用 */
  appliedAimYaw = 0
  appliedAimRoll = 0
  appliedAimDepth = 0

  constructor(camera: THREE.PerspectiveCamera, models: ModelMeta[], boundsMin: number[], boundsSize: number[]) {
    this.camera = camera
    this.models = models
    this.dustCenter.set(
      boundsMin[0] + boundsSize[0] / 2,
      boundsMin[1] + boundsSize[1] / 2,
      boundsMin[2] + boundsSize[2] / 2,
    )
    this.current = new THREE.Vector3()
    this.lookAtPoint = new THREE.Vector3()

    const aspect = 16 / 9
    const tanV = Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2))
    const tanH = tanV * aspect
    // 尘埃态：待在整个粒子云内部靠中心处
    this.dustDist = Math.min(boundsSize[0], boundsSize[1] * 3) * 0.42 + 12
    this.tanV = tanV
    this.tanH = tanH
  }

  private tanV = 0.4245
  private tanH = 0.7546

  /** 调试：冻结到某一时刻的取景（配 ?rigt= 与 ?still 使用，保证截图可复现） */
  setTime(t: number): void {
    this.t = t
  }

  /** 某模型"刚好装进画面"的距离 */
  private fitDistance(m: ModelMeta, fitMul: number, aspect: number): number {
    const tanV = Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2))
    const tanH = tanV * aspect
    const dh = (Math.max(m.bboxSize[0], m.bboxSize[2]) / 2) / tanH
    const dv = (m.bboxSize[1] * 0.95) / (2 * tanV)
    return Math.max(dh, dv) * fitMul
  }

  private eyeHeight(m: ModelMeta): number {
    return Math.min(Math.max(m.bboxSize[1] * 0.32, 1.15), 2.4)
  }

  update(dt: number, f: ShowFrame, aspect: number): void {
    if (!this.frozen) this.t += dt
    const t = this.t

    // --- 权重混合出目标中心 / 距离 / 眼高 ---
    let wsum = 0
    const center = this.tmpA.set(0, 0, 0)
    let dist = 0
    let eye = 0
    const fits = ['intact', 'damaged', 'ruins'] as const
    let baseAz = 0
    let lift = 0
    for (let i = 0; i < 3; i++) {
      const w = f.weight[i]
      if (w <= 0.0001) continue
      const m = this.models[i]
      const d = this.fitDistance(m, CAMERA.fitMul[fits[i]], aspect)
      const c = this.tmpB.set(m.center[0], m.center[1], m.center[2])
      center.addScaledVector(c, w)
      dist += d * w
      eye += this.eyeHeight(m) * w
      baseAz += THREE.MathUtils.degToRad(CAMERA.baseAzDeg[fits[i]]) * w
      lift += m.bboxSize[1] * CAMERA.targetLift * CAMERA.liftMul[fits[i]] * w
      wsum += w
    }

    const dustDist = this.fitDistance(this.models[0], CAMERA.fitMul.dust, aspect) * 0.85

    if (wsum > 0.0001) {
      center.multiplyScalar(1 / wsum)
      dist /= wsum
      eye /= wsum
      baseAz /= wsum
      lift /= wsum
      // 尘埃态与形体态按 assemble 混合
      const a = f.assemble
      center.lerp(this.dustCenter, 1 - a)
      center.y += lift * a
      dist = dustDist * (1 - a) + dist * a
      eye = eye * a + this.dustCenter.y * 0.55 * (1 - a)
      baseAz *= a
    } else {
      center.copy(this.dustCenter)
      dist = dustDist
      eye = this.dustCenter.y * 0.55
      baseAz = 0
    }

    // --- 过渡时后退一点，让"扑面—收束"更有空间 ---
    const m = Math.abs(f.morph)
    const morphActive = f.src !== f.dst
    if (morphActive) dist *= 1 + CAMERA.pullBack * Math.sin(Math.PI * m)

    // --- 手势：横向→偏航、滚转→镜头滚转、手掌远近→推拉 ---
    // 增益跟 assemble 走：尘埃态（序幕）和结尾淡出时不生效，避免镜头凭空晃。
    // 方向约定：手在画面右侧（aim.x>0）→ 相机朝 +az 侧移（镜头向右滑）；
    //           手向右倾（aim.y>0）→ 画面顺时针倾（相机逆时针滚，rotateZ 正）；
    //           手掌靠近镜头（aimDepth>0）→ 相机推近（距离变小）。
    const aimGain = THREE.MathUtils.clamp(f.assemble, 0, 1)
    const aimYaw =
      THREE.MathUtils.degToRad(CAMERA.aimYawDeg) * THREE.MathUtils.clamp(this.aim.x, -1, 1) * aimGain
    const aimRoll =
      THREE.MathUtils.degToRad(CAMERA.aimRollDeg) * THREE.MathUtils.clamp(this.aim.y, -1, 1) * aimGain
    const aimDepth = THREE.MathUtils.clamp(this.aimDepth, -1, 1) * aimGain
    this.appliedAimYaw = aimYaw
    this.appliedAimRoll = aimRoll
    this.appliedAimDepth = aimDepth
    dist *= 1 - CAMERA.aimDepth * aimDepth
    // 切态余韵：形变落定后镜头轻推一下再退回（默认 4.5%）
    dist *= 1 - CAMERA.cutPush * THREE.MathUtils.clamp(f.cutPulse, 0, 1)

    // --- 缓慢环绕 / 呼吸 / 手持 ---
    const az =
      baseAz +
      aimYaw +
      THREE.MathUtils.degToRad(CAMERA.orbitDeg) *
        Math.sin((t / CAMERA.orbitPeriod) * Math.PI * 2) +
      noise1(1.7, t) * CAMERA.handheld * 0.35
    const el =
      0.055 * Math.sin((t / (CAMERA.breathePeriod * 1.37)) * Math.PI * 2 + 0.9) +
      noise1(9.3, t) * CAMERA.handheld * 0.22
    dist *= 1 + (Math.sin((t / CAMERA.breathePeriod) * Math.PI * 2) * CAMERA.breatheAmp +
      noise1(4.1, t) * CAMERA.handheld * 0.09)

    // 尘埃阶段更慢更飘
    const drift = THREE.MathUtils.lerp(1.0, 1.35, 1 - f.assemble)

    const target = this.target.set(
      center.x,
      center.y + Math.sin((t / 23.0) * Math.PI * 2) * 0.35,
      center.z,
    )

    const camPos = this.current.set(
      target.x + Math.sin(az) * Math.cos(el) * dist * drift,
      eye + Math.sin(el) * dist * 0.15 + Math.sin((t / 7.3) * Math.PI * 2) * 0.12,
      target.z + Math.cos(az) * Math.cos(el) * dist * drift,
    )

    // --- 尘埃阶段：镜头在粒子云内部缓慢穿行（闭环路径，不会跳点） ---
    const wander = 1 - f.assemble
    if (wander > 0.001) {
      const w = (Math.PI * 2) / CAMERA.travelPeriod
      camPos.x += Math.sin(t * w) * CAMERA.travelAmp * wander
      camPos.y += Math.sin(t * w * 1.7 + 1.1) * CAMERA.travelAmp * 0.16 * wander
      camPos.z += (Math.cos(t * w) - 1) * CAMERA.travelAmp * 0.55 * wander
    }

    this.camera.position.copy(camPos)
    this.lookAtPoint.copy(target)
    this.camera.lookAt(this.lookAtPoint)

    // 轻微镜头滚转（手持感）+ 手势滚转
    this.camera.rotateZ(noise1(13.1, t) * 0.0028 + aimRoll)

    this.focusDist = camPos.distanceTo(target)
  }
}
