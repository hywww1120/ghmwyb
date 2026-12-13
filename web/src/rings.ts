/**
 * 遗址「年轮」的纯数学（无依赖，方便 node 直接单测）。
 * 年轮 = 在遗址上停留的时间刻度：settle 到 RING_AT[i] 秒后第 i 条才开始浮现。
 */

const smooth01 = (x: number): number => {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

/** settle 秒超过 at 后，用 fade 秒从 0 淡入到 1；离开遗址（settle 回落）时自然回到 0。 */
export function ringAlphaAt(settle: number, at: number, fade: number): number {
  return smooth01((settle - at) / Math.max(fade, 0.05))
}
