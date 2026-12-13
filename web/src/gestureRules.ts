/** 手势判定规则（纯函数，便于 node 直接单测，不依赖 MediaPipe/wasm）。 */

export interface HandTop {
  name: string
  score: number
}

export interface HandRule {
  /** 传给状态机的目标状态索引：0 原貌 / 1 破损 / 2 遗址 */
  idx: number
  /** 调试与标签用的名字 */
  name: string
}

/* ───────────────────────── 手部瞄准（landmarks → 小幅度镜头偏移） ───────────────────────── */

/** 归一化 landmark 的最小子集：x/y 均为 0..1，y 向下（原始图像坐标）。 */
export interface LandmarkPt {
  x: number
  y: number
}

/** 归一化瞄准量：x 左右（-1..1），y 滚转（-1..1）。 */
export interface Aim {
  x: number
  y: number
}

/** 瞄准参数：相对画面宽度的满幅跨度、滚转满幅角度、死区。 */
export interface AimOpts {
  spanX: number
  rollSpanDeg: number
  deadzone: number
}

const DEG2RAD = Math.PI / 180

/** 手掌远近（-1..1）：0 手在常态距离，正 = 更靠近镜头，负 = 更远。 */
export interface DepthOpts {
  /** 张开度相对参考值变化多少算满幅（0.26 = ±26%） */
  range: number
  deadzone: number
}

function clamp1(v: number): number {
  return v < -1 ? -1 : v > 1 ? 1 : v
}

/** 死区：|v|<=dz 归零；否则把 [dz,1] 保号线性重映射到 [0,1]。 */
function applyDeadzone(v: number, dz: number): number {
  const d = dz > 0 ? dz : 0
  const a = Math.abs(v)
  if (a <= d || d >= 1) return 0
  return (v < 0 ? -1 : 1) * Math.min(1, (a - d) / (1 - d))
}

/**
 * 单手 landmarks → 瞄准量（纯函数）。
 * - 索引 0 = 手腕，9 = 中指根（MediaPipe hand 约定），只用这两点；
 * - 自拍画面是镜像的：mx = 1 - x 才是用户看到的左右（y 不变）；
 * - x：手腕↔中指根中点的镜像 x 相对画面中心的偏移，spanX 为满幅；
 * - y：指向向量（镜像后 vx 取反、vy 不变）相对竖直的夹角，
 *   tilt = atan2(vx, -vy)（手竖直向上 = 0，向用户右侧倾 = 正），满幅 rollSpanDeg 度；
 * - 先夹到 ±1，再套死区（保号重映射）。
 */
export function handAimFromLandmarks(lm: readonly LandmarkPt[], opts: AimOpts): Aim {
  const wrist = lm[0]
  const mcp = lm[9]
  if (!wrist || !mcp) return { x: 0, y: 0 }

  // 只看镜像后的 x；y 向下不变
  const mx0 = 1 - wrist.x
  const mx9 = 1 - mcp.x
  const centerX = (mx0 + mx9) * 0.5

  const spanX = opts.spanX > 1e-6 ? opts.spanX : 1e-6
  let x = (centerX - 0.5) / spanX
  x = clamp1(x)

  // 镜像指向向量：vx = mx9 - mx0（= x0 - x9），vy = y9 - y0
  const vx = mx9 - mx0
  const vy = mcp.y - wrist.y
  const spanRad = opts.rollSpanDeg * DEG2RAD
  let y = spanRad > 1e-6 ? Math.atan2(vx, -vy) / spanRad : 0
  y = clamp1(y)

  return { x: applyDeadzone(x, opts.deadzone), y: applyDeadzone(y, opts.deadzone) }
}

/** 多只手各自算瞄准量后取算术平均；空数组（或没有可用 landmarks）→ null。 */
export function aimFromHands(hands: readonly (readonly LandmarkPt[])[], opts: AimOpts): Aim | null {
  let n = 0
  let sx = 0
  let sy = 0
  for (const lm of hands) {
    if (!lm || lm.length <= 9) continue
    const a = handAimFromLandmarks(lm, opts)
    sx += a.x
    sy += a.y
    n += 1
  }
  if (n === 0) return null
  return { x: sx / n, y: sy / n }
}

/**
 * 指数平滑：k = 1 - exp(-dt/tau)，target=null 视作回中 (0,0)。
 * 返回新对象、不修改 cur；结果夹在 ±1 内。
 */
export function smoothAim(cur: Aim, target: Aim | null, dt: number, tau: number): Aim {
  const tx = target ? target.x : 0
  const ty = target ? target.y : 0
  const step = dt > 0 ? dt : 0
  const tc = tau > 1e-6 ? tau : 1e-6
  const k = 1 - Math.exp(-step / tc)
  return {
    x: clamp1(cur.x + (tx - cur.x) * k),
    y: clamp1(cur.y + (ty - cur.y) * k),
  }
}

/** 手腕↔中指根在归一化画面里的张开度（手离镜头越近越大）。没有可用点 → null。 */
export function palmSpanFromLandmarks(lm: readonly LandmarkPt[]): number | null {
  const wrist = lm[0]
  const mcp = lm[9]
  if (!wrist || !mcp) return null
  // 自拍镜像只翻 x，长度不变
  const mx0 = 1 - wrist.x
  const mx9 = 1 - mcp.x
  const span = Math.hypot(mx9 - mx0, mcp.y - wrist.y)
  return span > 0 ? span : null
}

/** 张开度 → 远近量：spanRef 是自动校准出的常态张开度。 */
export function palmDepthFromSpan(span: number, spanRef: number, opts: DepthOpts): number {
  if (!(span > 0) || !(spanRef > 0)) return 0
  const range = opts.range > 1e-6 ? opts.range : 1e-6
  const v = clamp1((span / spanRef - 1) / range)
  return applyDeadzone(v, opts.deadzone)
}

/** 标量指数平滑（与 smoothAim 同一套时间常数语义），结果夹在 ±1。 */
export function smoothScalar(cur: number, target: number, dt: number, tau: number): number {
  const step = dt > 0 ? dt : 0
  const tc = tau > 1e-6 ? tau : 1e-6
  const k = 1 - Math.exp(-step / tc)
  return clamp1(cur + (target - cur) * k)
}

/**
 * 按"画面里看到的手"判定要切到哪个状态：
 * - 两只手都张开 → 破损（BOTH_OPEN，twoHandOpen）
 * - 只有一只手且是握拳 / 张开 → 原貌 / 遗址
 * - 两只手但不是都张开、或没有手 → 不动（null）
 */
export function classifyHands(
  tops: HandTop[],
  map: Record<string, number>,
  twoHandOpen: number,
): HandRule | null {
  if (tops.length >= 2) {
    let open = 0
    for (const t of tops) if (t.name === 'Open_Palm') open += 1
    if (open >= 2) return { idx: twoHandOpen, name: 'BOTH_OPEN' }
    return null
  }
  if (tops.length === 1) {
    const single = tops[0].name
    if (single in map) return { idx: map[single], name: single }
  }
  return null
}
