/**
 * 遗址「年轮」时序数学的离线单测（node 直接跑 TS，无 DOM/three 依赖）。
 * 运行：node tools/test_rings.mts
 */
import { SHOW, TEXTS } from '../src/config.ts'
import { ringAlphaAt } from '../src/rings.ts'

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

// ---- 1. 基本形状：at 之前恒 0、at+fade 之后恒 1、中点半值 ----
near('at 之前 → 0', ringAlphaAt(1.9, 2, 1), 0)
near('正好 at → 0', ringAlphaAt(2, 2, 1), 0)
near('中点 → 0.5（smoothstep(0.5)）', ringAlphaAt(2.5, 2, 1), 0.5)
near('at+fade → 1', ringAlphaAt(3, 2, 1), 1)
near('远超 → 1', ringAlphaAt(30, 2, 1), 1)
near('settle 为负 → 0', ringAlphaAt(-5, 2, 1), 0)

// ---- 2. 单调不减（实跑时的方向） ----
{
  let ok = true
  let last = -1
  let detail = ''
  for (let s = 0; s <= 32; s += 0.1) {
    const v = ringAlphaAt(s, SHOW.RING_AT[2], SHOW.RING_FADE)
    if (v < last - 1e-12) {
      ok = false
      detail = `settle=${s.toFixed(1)} 掉到 ${v.toFixed(4)} < ${last.toFixed(4)}`
      break
    }
    last = v
  }
  check('settle 增大时单调不减', ok, ok ? '0..32s 无回落' : detail)
}

// ---- 3. fade 传 0/负数时的兜底（不能除 0） ----
near('fade=0 兜底 0.05：刚过 at 即 ~0.5', ringAlphaAt(2.025, 2, 0), 0.5, 1e-6)
check('fade=0 不返回 NaN', Number.isFinite(ringAlphaAt(2.025, 2, 0)), 'finite')
check('settle=at 且 fade=0 → 0', ringAlphaAt(2, 2, 0) === 0, 'still 0 at boundary')

// ---- 4. 配置自洽：年轮条数、时刻、版面、上限 ----
check('RING_AT 与 TEXTS.rings 条数一致', SHOW.RING_AT.length === TEXTS.rings.length, `${SHOW.RING_AT.length} vs ${TEXTS.rings.length}`)
check('layout.rings.y 与条数一致', TEXTS.layout.rings.y.length === TEXTS.rings.length, `${TEXTS.layout.rings.y.length} vs ${TEXTS.rings.length}`)
check('年轮条数 ≥ 3（30 秒里有足够层次）', TEXTS.rings.length >= 3, `${TEXTS.rings.length}`)
check(
  'RING_AT 严格递增',
  SHOW.RING_AT.every((t, i) => i === 0 || t > SHOW.RING_AT[i - 1]),
  SHOW.RING_AT.join(','),
)
check(
  'RING_AT 从 ≥0 开始、且都在 END_WAIT 之内',
  SHOW.RING_AT[0] >= 0 && SHOW.RING_AT[SHOW.RING_AT.length - 1] < SHOW.END_WAIT,
  `${SHOW.RING_AT[0]} .. ${SHOW.RING_AT[SHOW.RING_AT.length - 1]} < ${SHOW.END_WAIT}`,
)
check(
  '最后一条在 END_WAIT 前淡入完成',
  SHOW.RING_AT[SHOW.RING_AT.length - 1] + SHOW.RING_FADE <= SHOW.END_WAIT,
  `${(SHOW.RING_AT[SHOW.RING_AT.length - 1] + SHOW.RING_FADE).toFixed(1)} <= ${SHOW.END_WAIT}`,
)
check(
  '版面 y 自下而上递增（第一条最低）',
  TEXTS.layout.rings.y.every((y, i) => i === 0 || y > TEXTS.layout.rings.y[i - 1]),
  TEXTS.layout.rings.y.join(','),
)
check(
  '年轮上限不压到序幕/结尾文字区（y ≤ 800）',
  TEXTS.layout.rings.y[TEXTS.layout.rings.y.length - 1] <= 800,
  `${TEXTS.layout.rings.y[TEXTS.layout.rings.y.length - 1]}`,
)

// ---- 5. 第 i 条只在 settle 到 RING_AT[i] 后才开始 ----
{
  let ok = true
  for (let i = 0; i < SHOW.RING_AT.length; i += 1) {
    const before = ringAlphaAt(SHOW.RING_AT[i] - 0.001, SHOW.RING_AT[i], SHOW.RING_FADE)
    const after = ringAlphaAt(SHOW.RING_AT[i] + SHOW.RING_FADE, SHOW.RING_AT[i], SHOW.RING_FADE)
    if (before !== 0 || after !== 1) {
      ok = false
      console.log(`   第 ${i} 条：before=${before}, after=${after}`)
    }
  }
  check('每条年轮都在自己的时刻开始、fade 秒后满亮', ok, 'all 4')
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail > 0) process.exitCode = 1
