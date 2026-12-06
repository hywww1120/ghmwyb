/**
 * 手部瞄准数学的离线单测（node 直接跑 TS，无 MediaPipe 依赖）。
 * 运行：node tools/test_handaim.mts
 */
import { aimFromHands, handAimFromLandmarks, smoothAim } from '../src/gestureRules.ts'
import type { Aim, AimOpts, LandmarkPt } from '../src/gestureRules.ts'

/** 纯映射（无死区），用来验证比例/夹取公式本身 */
const RAW: AimOpts = { spanX: 0.38, rollSpanDeg: 40, deadzone: 0 }
/** 与 config.ts 的 GESTURE.aim 一致 */
const DZ: AimOpts = { spanX: 0.38, rollSpanDeg: 40, deadzone: 0.05 }

let pass = 0
let fail = 0

function check(name: string, cond: boolean, detail: string): void {
  if (cond) pass += 1
  else fail += 1
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name} :: ${detail}`)
}

function near(name: string, got: number, want: number, tol = 1e-9): void {
  check(name, Math.abs(got - want) <= tol, `got ${got.toFixed(7)}, want ${want.toFixed(7)} ±${tol}`)
}

function aimNear(name: string, got: Aim, want: Aim, tol = 1e-9): void {
  check(
    name,
    Math.abs(got.x - want.x) <= tol && Math.abs(got.y - want.y) <= tol,
    `got (${got.x.toFixed(6)}, ${got.y.toFixed(6)}), want (${want.x.toFixed(6)}, ${want.y.toFixed(6)})`,
  )
}

/** 构造 21 点数组：默认全填在 0/9 中点，仅 0=手腕、9=中指根由参数指定。 */
function mk(x0: number, y0: number, x9: number, y9: number): LandmarkPt[] {
  const cx = (x0 + x9) / 2
  const cy = (y0 + y9) / 2
  const lm: LandmarkPt[] = []
  for (let i = 0; i < 21; i += 1) lm.push({ x: cx, y: cy })
  lm[0] = { x: x0, y: y0 }
  lm[9] = { x: x9, y: y9 }
  return lm
}

/**
 * 用户看到（镜像后）的手：手中心在 mcx，相对竖直倾斜 tiltDeg（向用户右侧为正）。
 * 原始图像里 x 反向，y 不变。
 */
function hand(mcx: number, tiltDeg = 0, len = 0.24): LandmarkPt[] {
  const c = 1 - mcx // 原始图像里的手中心 x
  const t = (tiltDeg * Math.PI) / 180
  const dx = (len * Math.sin(t)) / 2
  const dy = (len * Math.cos(t)) / 2
  return mk(c + dx, 0.72 + dy, c - dx, 0.72 - dy)
}

console.log('—— 1. 居中竖直手 → (0,0) ——')
aimNear('center/RAW', handAimFromLandmarks(hand(0.5, 0), RAW), { x: 0, y: 0 })
aimNear('center/DZ', handAimFromLandmarks(hand(0.5, 0), DZ), { x: 0, y: 0 })

console.log('\n—— 2. 镜像 x 映射 → ±1 ——')
// 镜像后手中心 0.88 → (0.88-0.5)/0.38 = +1（用户右侧为正）
aimNear('mirror 0.88 → +1', handAimFromLandmarks(hand(0.88, 0), RAW), { x: 1, y: 0 })
// 镜像后 0.12 → -1（用户左侧）
aimNear('mirror 0.12 → -1', handAimFromLandmarks(hand(0.12, 0), RAW), { x: -1, y: 0 })
// 镜像后 0.69 → (0.69-0.5)/0.38 = +0.5
aimNear('mirror 0.69 → +0.5', handAimFromLandmarks(hand(0.69, 0), RAW), { x: 0.5, y: 0 })
// 镜像后 0.31 → (0.31-0.5)/0.38 = -0.5（用户左侧）
aimNear('mirror 0.31 → -0.5', handAimFromLandmarks(hand(0.31, 0), RAW), { x: -0.5, y: 0 })

console.log('\n—— 3. 滚转 tilt → y ——')
// 手向用户右侧倾 20° → y = 20/40 = +0.5
aimNear('tilt +20° → y=+0.5', handAimFromLandmarks(hand(0.5, 20), RAW), { x: 0, y: 0.5 })
// 向用户左侧倾 20° → -0.5
aimNear('tilt -20° → y=-0.5', handAimFromLandmarks(hand(0.5, -20), RAW), { x: 0, y: -0.5 })
// 手竖直向上（y 变小）→ 0
aimNear('tilt 0° → y=0', handAimFromLandmarks(hand(0.5, 0), RAW), { x: 0, y: 0 })

console.log('\n—— 4. 超幅夹 ±1 ——')
aimNear('mirror 0.99 → clamp +1', handAimFromLandmarks(hand(0.99, 0), RAW), { x: 1, y: 0 })
aimNear('mirror 0.01 → clamp -1', handAimFromLandmarks(hand(0.01, 0), RAW), { x: -1, y: 0 })
aimNear('tilt +80° → clamp +1', handAimFromLandmarks(hand(0.5, 80), RAW), { x: 0, y: 1 })
aimNear('tilt -80° → clamp -1', handAimFromLandmarks(hand(0.5, -80), RAW), { x: 0, y: -1 })

console.log('\n—— 5. 死区（dz=0.05）——')
// 横向偏移 0.01/0.38 ≈ 0.026 < 0.05 → 0
aimNear('x 0.026 in deadzone → 0', handAimFromLandmarks(hand(0.51, 0), DZ), { x: 0, y: 0 })
// 滚转 1° → 0.025 < 0.05 → 0
aimNear('tilt 1° in deadzone → 0', handAimFromLandmarks(hand(0.5, 1), DZ), { x: 0, y: 0 })
aimNear('tilt -1° in deadzone → 0', handAimFromLandmarks(hand(0.5, -1), DZ), { x: 0, y: 0 })
// 死区外保号重映射：(|v|-dz)/(1-dz)
const X_REMAP = (1 - 0.05) / (1 - 0.05) // 满幅 1 → 1
near('x 0.88 remap stays 1', handAimFromLandmarks(hand(0.88, 0), DZ).x, X_REMAP)
near('x 0.69 remap 0.5', handAimFromLandmarks(hand(0.69, 0), DZ).x, (0.5 - 0.05) / 0.95)
near('tilt 20° remap 0.5', handAimFromLandmarks(hand(0.5, 20), DZ).y, (0.5 - 0.05) / 0.95)
// 死区边界：恰在 dz 以内 → 0
near('x 0.04 in deadzone → 0', handAimFromLandmarks(hand(0.5 + 0.38 * 0.04, 0), DZ).x, 0)

console.log('\n—— 6. 无手 → null ——')
check('empty hands → null', aimFromHands([], RAW) === null, 'aimFromHands([], RAW)')
check('invalid landmarks hand → null', aimFromHands([[]], RAW) === null, 'aimFromHands([[]], RAW)')
check('few-point hand skipped → null', aimFromHands([[{ x: 0.5, y: 0.7 }]], RAW) === null, 'hands=[[1pt]]')

console.log('\n—— 7. 双手取平均 ——')
aimNear(
  'two symmetric hands → (0,0)',
  aimFromHands([hand(0.88, 0), hand(0.12, 0)], RAW) as Aim,
  { x: 0, y: 0 },
)
aimNear(
  'hands 0.88 + 0.5 → x=0.5',
  aimFromHands([hand(0.88, 0), hand(0.5, 0)], RAW) as Aim,
  { x: 0.5, y: 0 },
)
aimNear(
  'hands tilt +20 + -20 → y=0',
  aimFromHands([hand(0.5, 20), hand(0.5, -20)], RAW) as Aim,
  { x: 0, y: 0 },
)

console.log('\n—— 8. 平滑：单调趋近、不越界、不修改入参 ——')
const target: Aim = { x: 0.8, y: -0.6 }
let cur: Aim = { x: 0, y: 0 }
let mono = true
let bounded = true
let prevX = -Infinity
let prevY = Infinity
for (let i = 0; i < 180; i += 1) {
  cur = smoothAim(cur, target, 1 / 60, 0.18)
  if (cur.x < prevX - 1e-12 || cur.y > prevY + 1e-12) mono = false
  if (cur.x > target.x + 1e-12 || cur.y < target.y - 1e-12) bounded = false
  prevX = cur.x
  prevY = cur.y
}
check('monotone approach', mono, 'x 单调增、y 单调减')
check('never overshoots target', bounded, '曲线不越过目标')
near('after 3s ≈ target.x', cur.x, 0.8, 1e-4)
near('after 3s ≈ target.y', cur.y, -0.6, 1e-4)

// 单步严格符合 k = 1 - exp(-dt/tau)
const step = smoothAim({ x: 0, y: 0 }, target, 1 / 60, 0.18)
const k = 1 - Math.exp(-1 / 60 / 0.18)
near('single step x = k*0.8', step.x, 0.8 * k)
near('single step y = k*-0.6', step.y, -0.6 * k)

// dt=0 不动；dt 很大 ≈ 目标
aimNear('dt=0 unchanged', smoothAim({ x: 0.3, y: -0.2 }, target, 0, 0.18), { x: 0.3, y: -0.2 })
aimNear('dt=10s ≈ target', smoothAim({ x: 0, y: 0 }, target, 10, 0.18), target, 1e-4)

// 不修改入参
const input: Aim = { x: 0.25, y: -0.75 }
const copy = { ...input }
smoothAim(input, target, 1 / 60, 0.18)
aimNear('smoothAim does not mutate cur', input, copy)

// target=null → 平滑回中
let decay: Aim = { x: 0.8, y: -0.6 }
let decayMono = true
let decayInside = true
let lastX = decay.x
let lastY = decay.y
for (let i = 0; i < 180; i += 1) {
  decay = smoothAim(decay, null, 1 / 60, 0.18)
  if (decay.x > lastX + 1e-12 || decay.y < lastY - 1e-12) decayMono = false
  if (decay.x < -1e-12 || decay.y > 1e-12) decayInside = false
  lastX = decay.x
  lastY = decay.y
}
check('target=null decays monotonically', decayMono, 'x 单调减、y 单调增')
check('target=null never crosses zero', decayInside, 'x>=0、y<=0')
near('target=null after 3s x≈0', decay.x, 0, 1e-4)
near('target=null after 3s y≈0', decay.y, 0, 1e-4)

console.log('\n—— 9. 21 点数组只依赖索引 0/9 ——')
const base = hand(0.62, 12)
const ref = handAimFromLandmarks(base, DZ)
const other = base.map((p, i) =>
  i === 0 || i === 9 ? { x: p.x, y: p.y } : { x: ((i * 7) % 21) / 21, y: ((i * 13) % 19) / 19 },
)
const otherAim = handAimFromLandmarks(other, DZ)
aimNear('indices 1..8,10..20 irrelevant', otherAim, ref, 1e-12)

console.log(`\n${pass}/${pass + fail} passed${fail ? `, ${fail} FAILED` : ', all PASS'}`)
process.exit(fail === 0 ? 0 : 1)
