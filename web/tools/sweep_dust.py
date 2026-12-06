"""尘埃光晕参数扫描：同一时刻（intro freeze=9）换参数各拍一张，输出均匀度体检。

用法: python tools/sweep_dust.py [变体名...]   # 不带参数=全部
每个变体: (名字, URL 附加 query)。图片写到 shots/sweep_<名字>.png。
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = "http://127.0.0.1:5273/?nogesture&freeze=9&still=1&notext&debug"

VARIANTS: list[tuple[str, str]] = [
    ("h_r34", ""),                                   # 修哈希后：默认 R34 现状
    ("h_r16", "&dustr=16"),
    ("h_r16_b09", "&dustr=16&dustbright=0.9"),
    ("h_r16_p10_b09", "&dustr=16&dustpx=10&dustbright=0.9"),
    ("h_r12_p10_b08", "&dustr=12&dustpx=10&dustbright=0.8"),
    ("h_r20_p12_b10", "&dustr=20&dustpx=12&dustbright=1.0"),
]


def main() -> int:
    sys.path.insert(0, str(ROOT / "tools"))
    from dust_halo import analyze, ascii_polar
    from shoot import ROOT as _R, run  # noqa: F401

    want = set(sys.argv[1:])
    for name, q in VARIANTS:
        if want and name not in want:
            continue
        shot = ROOT / "shots" / f"sweep_{name}.png"
        url = BASE + q
        rc = run(url, shot=shot, dom=None, budget=12000)
        if not shot.exists():
            print(f"[{name}] rc={rc} 截图缺失")
            continue
        r = analyze(str(shot))
        print(f"[{name}] mean {r['mean']:.5f} p95s {r['p95_sector']:.5f} CV {r['cv']:.3f} "
              f"max/min {r['max_min']:.2f} lr {r['lr']:.2f} ud {r['ud']:.2f} lit {r['lit_frac'] * 100:.1f}%")
        print(ascii_polar(r["sectors"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
