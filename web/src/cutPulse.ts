/**
 * 切态余韵包络：形变落定那一刻起，先快速起、再缓慢落回 0。
 * 抽成纯函数，方便 node 直接单测（不依赖 three.js）。
 */
const smooth = (x: number): number => {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

/** t = 距离切态落定的秒数；rise 起步时间，fall 回落时间。返回 0..1 */
export function cutPulseAt(t: number, rise: number, fall: number): number {
  if (!(t > 0)) return 0
  const up = smooth(t / Math.max(rise, 0.01))
  const down = smooth((t - rise) / Math.max(fall, 0.01))
  return up * (1 - down)
}
