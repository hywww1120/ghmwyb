"""尘埃光晕 360° 均匀度体检：把画面按「中心 + 方位角」分箱，统计各扇区亮度。

问题背景：相机贴着尘埃球壳内侧时，朝外方向穿过粒子的路径短（暗/空），
朝内方向路径长（亮），表现为「一侧亮一侧空」。数值上会体现为
方位角 24 扇区亮度的变异系数 CV 偏大、max/min 比值远离 1。

用法:
  python tools/dust_halo.py shots/x.png
  python tools/dust_halo.py shots/a.png shots/b.png --json out.json
  python tools/dust_halo.py shots/x.png --ascii        # 附 24 扇区极坐标示意

指标口径:
  - 亮度 = 0.2126R+0.7152G+0.0722B（线性化前的 sRGB 近似，用于比较即可）
  - 环形区 rmin..rmax = 0.22..0.86 × min(w,h)/2（避开中心主体与四角）
  - 每个扇区按像素数归一化（各扇区 1px 差异忽略不计）
  - CV = std/mean；均匀时 CV→0；一侧空时 CV 会明显 > 0.15
"""
from __future__ import annotations

import json
import math
import sys

import numpy as np
from PIL import Image

SECTORS = 24


def _luma(path: str) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    a = np.asarray(im, dtype=np.float64) / 255.0
    # sRGB → 线性，再取亮度；用线性值比较更接近人眼对光斑强弱的感受
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def analyze(path: str, rmin: float = 0.22, rmax: float = 0.86) -> dict:
    y = _luma(path)
    h, w = y.shape
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    dx = xx - cx
    dy = yy - cy
    rr = np.hypot(dx, dy)
    rhalf = min(w, h) / 2.0
    ann = (rr >= rmin * rhalf) & (rr <= rmax * rhalf)
    ang = (np.degrees(np.arctan2(dy, dx)) + 360.0) % 360.0
    sec = np.floor(ang / (360.0 / SECTORS)).astype(int) % SECTORS

    vals = np.zeros(SECTORS)
    cnts = np.zeros(SECTORS)
    for i in range(SECTORS):
        m = ann & (sec == i)
        cnts[i] = m.sum()
        vals[i] = y[m].mean() if cnts[i] else 0.0
    # 像素数应基本相同（环形内扇形面积相等），差一点也无妨
    mean = float(vals.mean())
    std = float(vals.std())
    cv = std / mean if mean > 1e-9 else 0.0
    mx, mn = float(vals.max()), float(vals.min())

    # 关键方向对比：左右 / 上下 / 对角（0°=右，90°=下，180°=左，270°=上）
    def sec_of(deg: float) -> int:
        return int(math.floor((deg % 360) / (360 / SECTORS))) % SECTORS

    lr = vals[sec_of(0)] / max(vals[sec_of(180)], 1e-9)
    ud = vals[sec_of(90)] / max(vals[sec_of(270)], 1e-9)
    diag = vals[sec_of(45)] / max(vals[sec_of(225)], 1e-9)

    # 中央环形亮区占比（判断是不是"整片浮尘"而不是"稀疏星点"）
    lit = float((y[ann] > 0.02).mean())
    peak = float(np.percentile(vals, 95))
    return {
        "path": path,
        "size": [w, h],
        "mean": round(float(y[ann].mean()), 5),
        "p95_sector": round(peak, 5),
        "cv": round(cv, 4),
        "max_min": round(mx / max(mn, 1e-9), 4),
        "sectors": [round(v, 5) for v in vals],
        "counts": [int(c) for c in cnts],
        "lit_frac": round(lit, 4),
        "lr": round(lr, 3),
        "ud": round(ud, 3),
        "diag": round(diag, 3),
        "rmin": rmin,
        "rmax": rmax,
    }


def ascii_polar(vals: list[float], w: int = 26) -> str:
    """24 扇区 → 2 圈文字示意，亮=#，暗=.，便于我快速看方位分布。"""
    if not vals:
        return ""
    lo, hi = min(vals), max(vals)
    chars = " .:-=+*#%@"
    def ch(v: float) -> str:
        if hi - lo < 1e-9:
            return chars[0]
        return chars[int((v - lo) / (hi - lo) * (len(chars) - 1))]
    n = len(vals)
    lines = ["扇区亮度（0°=右 顺时针）:"]
    lines.append("  " + "".join(ch(v) for v in vals))
    lines.append("  " + "".join(f"{int(i * 360 / n):>3d}"[0] for i in range(n)))
    # 8 方位罗盘
    names = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"]
    pick = [vals[int(i * n / 8)] for i in range(8)]
    lo2, hi2 = min(pick), max(pick)
    lines.append("8 方位: " + " ".join(
        f"{nm}{int((p - lo2) / (hi2 - lo2 + 1e-9) * 9)}" for nm, p in zip(names, pick)))
    lines.append(f"峰值扇区 {int(np.argmax(vals) * 360 / n)}° 谷值扇区 {int(np.argmin(vals) * 360 / n)}°")
    return "\n".join(lines)


def main() -> int:
    args = [a for a in sys.argv[1:]]
    show_ascii = "--ascii" in args
    jout = None
    if "--json" in args:
        i = args.index("--json")
        jout = args[i + 1]
        del args[i : i + 2]
    paths = [a for a in args if not a.startswith("--")]
    if not paths:
        print(__doc__)
        return 2
    results = []
    for p in paths:
        r = analyze(p)
        results.append(r)
        print(f"[{p}] {r['size'][0]}x{r['size'][1]}  ring {r['rmin']}..{r['rmax']}")
        print(f"  mean {r['mean']:.5f} (p95扇区 {r['p95_sector']:.5f}) · lit {r['lit_frac'] * 100:.1f}%")
        print(f"  CV {r['cv']:.3f} · max/min {r['max_min']:.2f} · 左右 {r['lr']:.2f} 上下 {r['ud']:.2f} 对角 {r['diag']:.2f}")
        if show_ascii:
            print(ascii_polar(r["sectors"]))
    if len(results) == 2:
        a, b = results
        print(f"\nA/B 对比: mean {a['mean']:.5f} → {b['mean']:.5f} ({b['mean'] / max(a['mean'], 1e-9):.2f}x)"
              f" · CV {a['cv']:.3f} → {b['cv']:.3f} ({(b['cv'] - a['cv']) / max(a['cv'], 1e-9) * 100:+.0f}%)"
              f" · max/min {a['max_min']:.2f} → {b['max_min']:.2f}")
    if jout:
        with open(jout, "w", encoding="utf-8") as f:
            json.dump(results if len(results) > 1 else results[0], f, ensure_ascii=False, indent=1)
        print(f"json -> {jout}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
