/**
 * 「遗址态停留满 endWait 秒才进结尾」时序仿真测试（task-2 验收）。
 *
 * 用 endWait=2 覆盖做加速仿真，逐帧断言：
 *   (a) 进入遗址后不足 2s 不触发结尾
 *   (b) ≥2s 后当帧触发 phase==='ending'（±1 帧）
 *   (c) 离开遗址 settle 归 0；重回遗址重新计时；reset() 清零
 *   (d) 默认 endWait === 30（SHOW.END_WAIT），默认阈值下停留 29s 不触发、30s 触发
 *   (e) seen.size < 3 时久留遗址也不触发
 *   (f) paused 时 settle 冻结，恢复后继续累计
 *   (g) 形变未落定时 settle 不累加（endWait=0.5 也不误触发）
 *
 * 跑法（Node 26 原生 type-stripping）：
 *   node.exe tools/test_show_endwait.mts
 *
 * 注意：src/show.ts 用 `import { SHOW } from './config'`（无扩展名），node 直跑会
 * ERR_MODULE_NOT_FOUND；这里读原文、把相对 import 补成 .ts 后写到 tools/.tmp/endwait/ 再
 * import，不改源码的 import 风格。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const TMP = join(HERE, '.tmp', 'endwait')
const DT = 1 / 60

const patchImports = (src: string): string =>
  src.replace(/from\s+'(\.[^']+)'/g, (whole: string, spec: string) =>
    /\.(?:[cm]?[jt]s)$/.test(spec) ? whole : `from '${spec}.ts'`,
  )

mkdirSync(TMP, { recursive: true })
for (const name of ['config', 'show', 'cutPulse']) {
  const code = readFileSync(join(ROOT, 'src', `${name}.ts`), 'utf8')
  writeFileSync(join(TMP, `${name}.ts`), patchImports(code))
}

const { Show } = await import(pathToFileURL(join(TMP, 'show.ts')).href)
const { SHOW } = await import(pathToFileURL(join(TMP, 'config.ts')).href)

type Frame = {
  time: number
  phase: 'intro' | 'show' | 'ending' | 'outro'
  state: number
  morph: number
  settle: number
}
type ShowInst = InstanceType<typeof Show>

let passed = 0
let total = 0
function check(name: string, ok: boolean, detail = ''): void {
  total += 1
  if (ok) passed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `  [${detail}]` : ''}`)
}

const f3 = (x: number): string => x.toFixed(3)
const row = (f: Frame): string =>
  `t=${f3(f.time).padStart(8)}  state=${String(f.state).padStart(2)}  settle=${f3(f.settle).padStart(6)}  phase=${f.phase}`

/** 推进 n 帧；最后一帧返回 */
function advance(show: ShowInst, seconds: number, onFrame?: (f: Frame) => void): Frame {
  const n = Math.max(1, Math.round(seconds / DT))
  let f = show.update(DT) as Frame
  if (onFrame) onFrame(f)
  for (let i = 1; i < n; i++) {
    f = show.update(DT) as Frame
    if (onFrame) onFrame(f)
  }
  return f
}

/** 逐帧推进直到 pred 命中或超时 */
function advanceUntil(
  show: ShowInst,
  pred: (f: Frame) => boolean,
  maxSeconds: number,
  onFrame?: (f: Frame) => void,
): { frame: Frame; frames: number; hit: boolean } {
  const maxN = Math.max(1, Math.round(maxSeconds / DT))
  let f = show.update(DT) as Frame
  if (onFrame) onFrame(f)
  let n = 1
  while (!pred(f) && n < maxN) {
    f = show.update(DT) as Frame
    if (onFrame) onFrame(f)
    n += 1
  }
  return { frame: f, frames: n, hit: pred(f) }
}

/**
 * seed：先看原貌(0)，再看破损(1)，最后切到遗址(2)，等 1→2 形变落定。
 * 返回值 = 形变落定后的第一帧（此帧 settle 刚累加了一帧 dt）。
 */
function seedRuins(show: ShowInst): Frame {
  show.goTo(0)
  show.update(DT)
  show.goTo(1)
  const a = advanceUntil(show, (f) => f.morph >= 1, 6)
  if (!a.hit) throw new Error('seed: 0→1 形变未落定')
  show.goTo(2)
  const b = advanceUntil(show, (f) => f.morph >= 1, 6)
  if (!b.hit) throw new Error('seed: 1→2 形变未落定')
  return b.frame
}

// ─────────────────────────────────────────────────────────────
// 主场景：endWait=2s，三态看过，在遗址上停留 → 2s 后进结尾
// ─────────────────────────────────────────────────────────────
console.log('=== 场景：endWait=2s，三态都看过 → 在遗址停留 ===')
const sim = new Show(2) as ShowInst
const start = seedRuins(sim)
check(
  '(seed) 进入遗址形变落定后 settle 从一帧 dt 开始累计',
  Math.abs(start.settle - DT) < 1e-9 && start.state === 2,
  `state=${start.state} settle=${f3(start.settle)}`,
)

const seq: Frame[] = []
const trig = advanceUntil(sim, (f) => f.phase === 'ending', 3, (f) => seq.push(f))
const trigger = trig.frame
const pre = seq.slice(0, -1)

const dTrigger = trigger.time - start.time
check(
  '(b1) ≥2s 后当帧触发 phase="ending"',
  trig.hit && trigger.phase === 'ending',
  `phase=${trigger.phase}`,
)
check(
  '(b2) 触发时刻 = 遗址停留 2s（±1 帧）',
  Math.abs(dTrigger - 2) <= 2 * DT,
  `Δ=${f3(dTrigger)}s，理论最早 ${f3(2 - DT)}s`,
)
check('(a1) 触发前从未出现过 ending', pre.length > 0 && pre.every((f) => f.phase !== 'ending'), `${pre.length} 帧`)
check(
  '(a2) 触发前一帧 settle < endWait',
  pre.every((f) => f.settle < 2),
  `max settle=${f3(pre.reduce((m, f) => Math.max(m, f.settle), 0))}`,
)
check('(a3) 触发帧 settle ≥ endWait', trigger.settle >= 2, `settle=${f3(trigger.settle)}`)

// ─────────────────────────────────────────────────────────────
// (c) 离开遗址清零 / 重回重新计时 / reset 清零
// ─────────────────────────────────────────────────────────────
console.log('\n=== (c) 离开遗址 settle 归零，重回重新计时 ===')
const back = new Show(2) as ShowInst
seedRuins(back)
const mid = advance(back, 0.5)
check('(c0) 停留 0.5s 时 settle≈0.5', Math.abs(mid.settle - (0.5 + DT)) < 0.02, `settle=${f3(mid.settle)}`)
back.goTo(0)
const lf = back.update(DT) as Frame
check('(c1) 离开遗址当帧 settle=0', lf.settle === 0 && back.state === 0, `state=${lf.state} settle=${f3(lf.settle)}`)
const later = advance(back, 1.0)
check('(c2) 离开后在原貌停留 1s，settle 仍为 0', later.settle === 0, `settle=${f3(later.settle)}`)
back.goTo(2)
const restarted = advanceUntil(back, (f) => f.settle > 0, 6).frame
check(
  '(c3) 重回遗址从 0 重新计时',
  Math.abs(restarted.settle - DT) < 1e-9,
  `settle=${f3(restarted.settle)}`,
)
back.reset()
const afterReset = back.update(DT) as Frame
check('(c4) reset() 清零 settleT', afterReset.settle === 0, `settle=${f3(afterReset.settle)}`)

// ─────────────────────────────────────────────────────────────
// (d) 默认阈值 30 秒
// ─────────────────────────────────────────────────────────────
console.log('\n=== (d) 默认阈值 30 秒 ===')
const dft = new Show() as ShowInst
check('(d1) 默认 endWait === 30', dft.endWait === 30, `endWait=${dft.endWait}`)
check('(d2) config SHOW.END_WAIT === 30', SHOW.END_WAIT === 30, `END_WAIT=${SHOW.END_WAIT}`)
check('(d3) ctor 传参覆盖默认值', new Show(2).endWait === 2 && new Show(7.5).endWait === 7.5, '')
const dStart = seedRuins(dft)
const d29 = advance(dft, 29)
check(
  '(d4) 默认阈值下遗址停留 29s 仍未触发',
  d29.phase === 'show' && d29.settle < 30,
  `settle=${f3(d29.settle)} phase=${d29.phase}`,
)
const dTrig = advanceUntil(dft, (f) => f.phase === 'ending', 2.5)
const dDelta = dTrig.frame.time - dStart.time
check(
  '(d5) 默认阈值下停留满 30s 触发',
  dTrig.hit && Math.abs(dDelta - 30) <= 2 * DT,
  `Δ=${f3(dDelta)}s，settle=${f3(dTrig.frame.settle)}`,
)

// ─────────────────────────────────────────────────────────────
// (e) seen < 3 时不触发
// ─────────────────────────────────────────────────────────────
console.log('\n=== (e) 只看过遗址（seen.size=1） ===')
const lonely = new Show(2) as ShowInst
lonely.goTo(2)
const linger = advance(lonely, 5)
check(
  '(e1) seen=1 时遗址久留 5s 仍在 show',
  linger.phase === 'show' && linger.state === 2,
  `phase=${linger.phase} settle=${f3(linger.settle)}`,
)
check('(e2) settle 已远超 endWait 也不触发', linger.settle >= 4, `settle=${f3(linger.settle)}`)

// ─────────────────────────────────────────────────────────────
// (f) paused 冻结
// ─────────────────────────────────────────────────────────────
console.log('\n=== (f) paused 时 settle 冻结，恢复后继续 ===')
const pz = new Show(2) as ShowInst
seedRuins(pz)
const beforePause = advance(pz, 1.0)
const sPause = beforePause.settle
const tPause = beforePause.time
pz.paused = true
const pausedFrames: Frame[] = []
advance(pz, 1.0, (f) => pausedFrames.push(f))
check(
  '(f1) 暂停 1s：settle 与 time 都冻结',
  pausedFrames.length > 0 && pausedFrames.every((f) => f.settle === sPause && f.time === tPause),
  `settle 冻结在 ${f3(sPause)}，共 ${pausedFrames.length} 帧`,
)
pz.paused = false
const resumed = advance(pz, 0.2)
check(
  '(f2) 恢复后 settle 继续累加',
  resumed.settle > sPause + 0.15,
  `settle ${f3(sPause)} → ${f3(resumed.settle)}`,
)
const trigP = advanceUntil(pz, (f) => f.phase === 'ending', 1.5)
check('(f3) 恢复后剩余阈值内仍能触发', trigP.hit, `phase=${trigP.frame.phase}`)

// ─────────────────────────────────────────────────────────────
// (g) 形变未落定时不累加
// ─────────────────────────────────────────────────────────────
console.log('\n=== (g) 形变未落定：settle 不累加（endWait=0.5 也不误触发） ===')
const mg = new Show(0.5) as ShowInst
mg.goTo(0)
mg.update(DT)
mg.goTo(1)
const ms = advanceUntil(mg, (f) => f.morph >= 1, 6)
if (!ms.hit) throw new Error('(g) 0→1 形变未落定')
mg.goTo(2)
const morphFrames: Frame[] = []
const firstSettle = advanceUntil(mg, (f) => f.settle > 0, 6, (f) => morphFrames.push(f)).frame
const during = morphFrames.filter((f) => f.morph < 1)
check('(g1) 形变期约 2.2s（≈132 帧）', during.length >= 130, `${during.length} 帧`)
check(
  '(g2) 形变期 settle 恒为 0',
  during.length > 0 && during.every((f) => f.settle === 0),
  `max settle=${f3(during.reduce((m, f) => Math.max(m, f.settle), 0))}`,
)
check('(g3) 形变期即使 endWait=0.5 也不进结尾', morphFrames.every((f) => f.phase === 'show'), '')
check(
  '(g4) 形变落定后的首帧才开始计时',
  Math.abs(firstSettle.settle - DT) < 1e-9,
  `settle=${f3(firstSettle.settle)}`,
)

// ─────────────────────────────────────────────────────────────
// 时序表（t, state, settle, phase）
// ─────────────────────────────────────────────────────────────
console.log('\n=== 时序表（endWait=2s；每 0.25s 采样 + 触发点前后） ===')
console.log('        t(s)  state  settle(s)  phase')
const table: (Frame | undefined)[] = [start]
for (let i = 0; i < seq.length; i += 15) table.push(seq[i])
table.push(seq[seq.length - 2], trigger)
const printed = new Set<number>()
for (const f of table) {
  if (!f || printed.has(f.time)) continue
  printed.add(f.time)
  console.log(`  ${row(f)}${f === trigger ? '  <== 触发结尾' : ''}`)
}

console.log(`\n${passed}/${total} passed`)
process.exit(passed === total ? 0 : 1)
