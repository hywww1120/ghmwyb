/**
 * 手「在场」位置数学的离线单测（node 直接跑 TS，无 MediaPipe 依赖）。
 * 运行：node tools/test_handpose.mts
 */
import { handPoseFromHands, handPoseFromLandmarks } from '../src/gestureRules.ts'
import type { HandPose, LandmarkPt } from '../src/gestureRules.ts'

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

function poseNear(name: string, got: HandPose | null, want: HandPose | null, tol = 1e-9): void {
  if (want === null) {
    check(name, got === null, `got ${got === null ? 'null' : JSON.stringify(got)}, want null`)
    return
  }
  check(
    name,
    got !== null && Math.abs(got.cx - want.cx) <= tol && Math.abs(got.cy - want.cy) <= tol && Math.abs(got.span - want.span) <= tol,
    `got ${got ? JSON.stringify({ cx: +got.cx.toFixed(6), cy: +got.cy.toFixed(6), span: +got.span.toFixed(6) }) : 'null'}, ` +
      `want ${JSON.stringify({ cx: +want.cx.toFixed(6), cy: +want.cy.toFixed(6), span: +want.span.toFixed(6) })}`,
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

// ---- 1. 居中竖手 ----
poseNear('居中竖手 → 画面中心、span=0.2', handPoseFromLandmarks(mk(0.5, 0.7, 0.5, 0.5)), {
  cx: 0.5,
  cy: 0.6,
  span: 0.2,
})

// ---- 2. 镜像：原始 x 小（摄像头左侧=用户右手）→ 镜像后 cx 大 ----
poseNear('镜像后右手侧 → cx>0.5', handPoseFromLandmarks(mk(0.12, 0.6, 0.12, 0.4)), {
  cx: 0.88,
  cy: 0.5,
  span: 0.2,
})
poseNear('镜像后左手侧 → cx<0.5', handPoseFromLandmarks(mk(0.88, 0.6, 0.88, 0.4)), {
  cx: 0.12,
  cy: 0.5,
  span: 0.2,
})

// ---- 3. cy 向下为正（landmark 的 y 也是向下） ----
poseNear('手在上半 → cy<0.5', handPoseFromLandmarks(mk(0.5, 0.3, 0.5, 0.1)), {
  cx: 0.5,
  cy: 0.2,
  span: 0.2,
})

// ---- 4. span 跟手指方向无关（镜像不改变长度） ----
{
  const a = handPoseFromLandmarks(mk(0.4, 0.7, 0.5, 0.5))!
  const b = handPoseFromLandmarks(mk(0.6, 0.7, 0.5, 0.5))!
  near('镜像两侧 span 相同', a.span, b.span)
  near('span = hypot(0.1, 0.2)', a.span, Math.hypot(0.1, 0.2))
}

// ---- 5. 只用 0/9 两点：改动其它点不影响结果 ----
{
  const lm = mk(0.5, 0.7, 0.5, 0.5)
  const before = handPoseFromLandmarks(lm)!
  for (let i = 1; i < 21; i += 1) if (i !== 9) lm[i] = { x: 0.01 * i, y: 0.99 - 0.01 * i }
  poseNear('只用 0/9 两点', handPoseFromLandmarks(lm), before)
}

// ---- 6. 坏输入 ----
check('空数组 → null', handPoseFromLandmarks([]) === null, `got ${JSON.stringify(handPoseFromLandmarks([]))}`)
check('只有 9 个点（无索引 9）→ null', handPoseFromLandmarks(mk(0.5, 0.6, 0.5, 0.4).slice(0, 9)) === null, 'expect null')

// ---- 7. 多只手：取画面里显得最近（span 最大）的那只 ----
{
  const far = mk(0.2, 0.5, 0.2, 0.35) // span 0.15
  const nearHand = mk(0.75, 0.6, 0.75, 0.5) // span 0.1
  const big = mk(0.6, 0.7, 0.6, 0.4) // span 0.3
  poseNear('多手取 span 最大', handPoseFromHands([far, big, nearHand]), {
    cx: 0.4,
    cy: 0.55,
    span: 0.3,
  })
  poseNear('空手列表 → null', handPoseFromHands([]), null)
  poseNear('全是坏数组 → null', handPoseFromHands([[], mk(0.5, 0.7, 0.5, 0.5).slice(0, 3)]), null)
}

// ---- 8. 边界 0/1 ----
poseNear('画面最右边界 cx=1', handPoseFromLandmarks(mk(0, 0.5, 0, 0.5)), {
  cx: 1,
  cy: 0.5,
  span: 0,
})
poseNear('画面最左边界 cx=0', handPoseFromLandmarks(mk(1, 0.5, 1, 0.5)), {
  cx: 0,
  cy: 0.5,
  span: 0,
})

// ---- 9. 不修改入参 ----
{
  const lm = mk(0.3, 0.6, 0.35, 0.45)
  const snapshot = lm.map((p) => ({ ...p }))
  handPoseFromLandmarks(lm)
  let same = true
  for (let i = 0; i < lm.length; i += 1) {
    if (lm[i].x !== snapshot[i].x || lm[i].y !== snapshot[i].y) same = false
  }
  check('不修改入参', same, 'landmarks unchanged')
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail > 0) process.exitCode = 1
