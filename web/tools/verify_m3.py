"""里程碑 ③②① 的无头核验：截图数值 + HUD 文本 + 瞄准注入的像素差。

用法: python tools/verify_m3.py
输出：每张图的 dust_halo 指标、dump-dom 里的 HUD 文本、两张瞄准图的像素差。
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BASE = "http://127.0.0.1:5273/?"

CASES: list[tuple[str, str, int]] = [
    # (名字, query, 虚拟时间预算 ms)
    ("intro", "nogesture&freeze=9&still=1&notext&debug", 12000),
    ("ending", "nogesture&ending&endinget=6&freeze=12&still=1&notext&debug&pauseafter", 12000),
    ("aim_l", "nogesture&state=2&freeze=5&still=1&notext&debug&aim=-1,0", 12000),
    ("aim_l2", "nogesture&state=2&freeze=5&still=1&notext&debug&aim=-1,0", 12000),
    ("aim_r", "nogesture&state=2&freeze=5&still=1&notext&debug&aim=1,0", 12000),
    ("aim_up", "nogesture&state=2&freeze=5&still=1&notext&debug&aim=0,1", 12000),
    ("wait2", "nogesture&waitruins&endwait=2&debug&notext", 12000),
    ("wait30", "nogesture&waitruins&endwait=30&debug&notext", 12000),
]


def luma(path: Path) -> np.ndarray:
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64) / 255.0
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def hud(dom: Path) -> str:
    txt = dom.read_text(encoding="utf-8", errors="replace")
    m = re.search(r'<div class="debug"[^>]*>(.*?)</div>', txt, re.S)
    if not m:
        m = re.search(r'class="debug"[^>]*>(.*?)</div>', txt, re.S)
    return re.sub(r"\s+", " ", m.group(1)).strip() if m else "(未找到 debug 文本)"


def main() -> int:
    sys.path.insert(0, str(ROOT / "tools"))
    from dust_halo import analyze
    from shoot import run

    hud_text: dict[str, str] = {}
    for name, q, budget in CASES:
        shot = ROOT / "shots" / f"v_{name}.png"
        dom = ROOT / "shots" / f"v_{name}.dom.txt"
        rc = run(BASE + q, shot=shot, dom=dom, budget=budget)
        if not shot.exists():
            print(f"[{name}] rc={rc} 截图缺失")
            continue
        hud_text[name] = hud(dom)
        if name in ("intro", "ending"):
            r = analyze(str(shot))
            print(f"[{name}] mean {r['mean']:.5f} CV {r['cv']:.3f} max/min {r['max_min']:.2f} "
                  f"lr {r['lr']:.2f} ud {r['ud']:.2f} lit {r['lit_frac'] * 100:.1f}%")
        print(f"[{name}] HUD: {hud_text[name]}")

    # 瞄准：同参数两次的基线噪声 vs 左右瞄准差异
    try:
        a = luma(ROOT / "shots" / "v_aim_l.png")
        b = luma(ROOT / "shots" / "v_aim_l2.png")
        c = luma(ROOT / "shots" / "v_aim_r.png")
        print(f"\n基线噪声 mean|Δ| {np.abs(a - b).mean():.5f} (同参数两次)")
        print(f"左右瞄准 mean|Δ| {np.abs(a - c).mean():.5f} (aim=-1 → aim=+1，应显著更大)")
        print(f"相异像素占比 (|Δ|>0.01): 基线 {(np.abs(a - b) > 0.01).mean() * 100:.1f}% · "
              f"左右 {(np.abs(a - c) > 0.01).mean() * 100:.1f}%")
    except FileNotFoundError as e:
        print("瞄准对比缺图:", e)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
