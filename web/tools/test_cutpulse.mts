/**
 * 第 3 项「切态余韵」的纯函数单测。
 * 直接跑：node tools/test_cutpulse.mts
 */
import { cutPulseAt } from '../src/cutPulse.ts'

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
const close = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps

const RISE = 0.42
const FALL = 2.6

ok(cutPulseAt(0, RISE, FALL) === 0, 't=0 → 0')
ok(cutPulseAt(-1, RISE, FALL) === 0, 't<0 → 0')
ok(cutPulseAt(0.01, RISE, FALL) > 0, '刚触发就 > 0（不是延迟起）')
ok(close(cutPulseAt(RISE / 2, RISE, FALL), 0.5), '半程 = 0.5（smoothstep 对称）')
ok(close(cutPulseAt(RISE, RISE, FALL), 1), '峰值 t=rise 时 = 1')
ok(cutPulseAt(RISE * 3, RISE, FALL) < 0.9 && cutPulseAt(RISE * 3, RISE, FALL) > 0.5, 'rise 后已开始回落（t=3·rise 落在 0.5..0.9）')
ok(cutPulseAt(RISE + FALL, RISE, FALL) === 0, 't=rise+fall → 0')
ok(cutPulseAt(10, RISE, FALL) === 0, '之后一直 0')
ok(cutPulseAt(RISE / 2, RISE, FALL) <= cutPulseAt(RISE * 0.9, RISE, FALL), '起段单调不减')
ok(cutPulseAt(RISE + FALL * 0.5, RISE, FALL) <= cutPulseAt(RISE + 0.01, RISE, FALL), '落段单调不增')
const zeroEdge = cutPulseAt(0.005, 0, 0)
ok(Number.isFinite(zeroEdge) && zeroEdge >= 0 && zeroEdge <= 1, 'rise=fall=0 不 NaN、仍在 0..1')

let mono = true
let prev = 0
for (let i = 1; i <= 200; i++) {
  const v = cutPulseAt(i / 200, RISE, FALL)
  if (v < 0 || v > 1) mono = false
  if (i <= 84 && v < prev) mono = false
  prev = v
}
ok(mono, '全程落在 0..1，且起段（0..rise 内）单调不减')

console.log(`\n${pass}/${pass + fail} passed`)
process.exit(fail === 0 ? 0 : 1)
