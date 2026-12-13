/**
 * 二、让手成为主角 里的纯函数单测：手掌张开度 → 远近量、标量平滑。
 * 直接跑：node tools/test_handdepth.mts（Node 原生 type stripping，不依赖 wasm）
 */
import {
  palmDepthFromSpan,
  palmSpanFromLandmarks,
  smoothScalar,
} from '../src/gestureRules.ts'

let pass = 0
let fail = 0
function ok(cond: boolean, name: string): void {
  if (cond) {
    pass++
    console.log(`PASS ${name}`)
  } else {
    fail++
    console.log(`FAIL ${name}`)
  }
}
function close(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps
}

const pt = (x: number, y: number) => ({ x, y })
/** 造 21 个点：只在 0（手腕）和 9（中指根）放真值，其余留 0 */
function hand(wrist: { x: number; y: number }, mcp: { x: number; y: number }) {
  const lm = Array.from({ length: 21 }, () => pt(0, 0))
  lm[0] = wrist
  lm[9] = mcp
  return lm
}

// ── palmSpanFromLandmarks ──
ok(close(palmSpanFromLandmarks(hand(pt(0.5, 0.8), pt(0.5, 0.6))) ?? -1, 0.2), '竖直手：span = 0.2')
ok(close(palmSpanFromLandmarks(hand(pt(0.5, 0.6), pt(0.5, 0.8))) ?? -1, 0.2), '反过来量也等于 0.2（长度无量纲）')
// 镜像只翻 x，长度不变
const a = palmSpanFromLandmarks(hand(pt(0.4, 0.7), pt(0.5, 0.6))) ?? -1
const b = palmSpanFromLandmarks(hand(pt(0.6, 0.7), pt(0.5, 0.6))) ?? -1
ok(close(a, b), '左右对称的两只手 span 相同')
ok(close(a, Math.hypot(0.1, 0.1), 1e-9), 'span = hypot(dx, dy)')
ok(palmSpanFromLandmarks([]) === null, '空数组 → null')
ok(palmSpanFromLandmarks(hand(pt(0.5, 0.5), pt(0.5, 0.5))) === null, '张开度为 0 → null（避免除零）')

// ── palmDepthFromSpan ──
const opts = { range: 0.26, deadzone: 0.07 }
ok(close(palmDepthFromSpan(0.2, 0.2, opts), 0), '和参考一样 → 0（正中）')
ok(close(palmDepthFromSpan(0.26, 0.2, opts), 1), '推近 30% → 满幅 +1')
ok(close(palmDepthFromSpan(0.14, 0.2, opts), -1), '拉远 30% → 满幅 -1')
ok(close(palmDepthFromSpan(0.35, 0.2, opts), 1), '超幅夹 +1')
ok(close(palmDepthFromSpan(0.05, 0.2, opts), -1), '超幅夹 -1')
// 死区：±7%
const dzUp = palmDepthFromSpan(0.2 * 1.05, 0.2, opts) // ratio 0.05/0.26 = 0.192... 不，这里 range 归一化后 0.192
ok(palmDepthFromSpan(0.2 * 1.017, 0.2, opts) === 0, '死区（+1.7% 张开度）→ 0')
ok(palmDepthFromSpan(0.2 * 0.983, 0.2, opts) === 0, '死区（-1.7%）→ 0')
ok(dzUp > 0, '死区外保号（正）')
ok(palmDepthFromSpan(0.2 * 0.95, 0.2, opts) < 0, '死区外保号（负）')
// 死区外重映射：ratio 0.13 / range 0.26 = 0.5 → (0.5-0.07)/(1-0.07)
const mapped = palmDepthFromSpan(0.2 * 1.13, 0.2, opts)
ok(close(mapped, (0.5 - 0.07) / (1 - 0.07), 2e-3), '死区外线性重映射')
ok(close(palmDepthFromSpan(0.2, 0, opts), 0), '参考为 0 → 0（不炸）')
ok(close(palmDepthFromSpan(0, 0.2, opts), 0), '无张开度 → 0')
ok(close(palmDepthFromSpan(0.2, 0.2, { range: 0, deadzone: 0 }), 0, 1e-6), 'range=0 → 等价于 range 极小 → 夹到 0')

// ── smoothScalar ──
ok(smoothScalar(0, 1, 0, 0.2) === 0, 'dt=0 不动')
const s1 = smoothScalar(0, 1, 1 / 60, 0.18)
const s2 = smoothScalar(s1, 1, 1 / 60, 0.18)
ok(s1 > 0 && s1 < 1 && s2 > s1, '逐帧单调趋近、不越过')
ok(close(s1, 1 - Math.exp(-1 / 60 / 0.18), 1e-9), '单步 = k*目标（k=1-exp(-dt/tau)）')
ok(close(smoothScalar(0, 1, 10, 0.1), 1, 1e-6), '很久之后 ≈ 目标')
ok(smoothScalar(2, 2, 1, 0.1) === 1, '超出 ±1 的输入被夹住')
ok(smoothScalar(-1, -1, 1, 0.1) === -1, '负方向同样夹住')
ok(close(smoothScalar(0.5, 0, 0.5, 0.2), 0.5 * Math.exp(-0.5 / 0.2), 1e-9), '回中同样是指数衰减')

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail === 0 ? 0 : 1)
