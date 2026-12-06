"""粗网格亮度示意：把画面压成 cols x rows 的网格，逐格取均值后按 log 尺度画 ASCII。

用法: python tools/grid.py shots/a.png [shots/b.png ...] [--cols 40] [--rows 22]
目的：不用看图也能判断「均匀雾」「一团亮斑」「条带伪影」这些空间结构。
"""
from __future__ import annotations

import sys

import numpy as np
from PIL import Image

CH = " .:-=+*#%@"


def luma(path: str) -> np.ndarray:
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64) / 255.0
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def grid(y: np.ndarray, cols: int = 40, rows: int = 22) -> str:
    h, w = y.shape
    ys = np.linspace(0, h, rows + 1).astype(int)
    xs = np.linspace(0, w, cols + 1).astype(int)
    cells = np.zeros((rows, cols))
    for j in range(rows):
        for i in range(cols):
            blk = y[ys[j] : ys[j + 1], xs[i] : xs[i + 1]]
            cells[j, i] = blk.mean() if blk.size else 0.0
    v = np.sqrt(np.clip(cells, 0, None) / max(float(cells.max()), 1e-9)) if cells.max() > 0 else cells
    out = []
    for j in range(rows):
        out.append("".join(CH[min(len(CH) - 1, int(v[j, i] * len(CH)))] for i in range(cols)))
    hi = float(cells.max())
    mean = float(cells.mean())
    return "\n".join(out) + f"\n  grid max {hi:.5f} mean {mean:.5f} (sqrt 色阶)"


def main() -> int:
    args = [a for a in sys.argv[1:]]
    cols, rows = 40, 22
    if "--cols" in args:
        i = args.index("--cols")
        cols = int(args[i + 1])
        del args[i : i + 2]
    if "--rows" in args:
        i = args.index("--rows")
        rows = int(args[i + 1])
        del args[i : i + 2]
    for p in [a for a in args if not a.startswith("--")]:
        print(f"== {p} ==")
        print(grid(luma(p), cols, rows))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
