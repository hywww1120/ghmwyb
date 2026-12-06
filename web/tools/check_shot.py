"""截图数值 + ASCII 检视（我读不了图，只能这样"看"）。"""
import sys
import numpy as np
from PIL import Image

RAMP = " .:-=+*#%@"


def ascii_map(gray: np.ndarray, w: int = 96, h: int = 34) -> str:
    img = Image.fromarray((np.clip(gray, 0, 1) * 255).astype(np.uint8))
    # 保留纵横比：字符高宽比约 2:1
    img = img.resize((w, h), Image.LANCZOS)
    a = np.asarray(img, dtype=np.float32) / 255.0
    a = a ** 0.55  # 提亮暗部，便于看清稀疏粒子
    lines = []
    for row in a:
        lines.append("".join(RAMP[min(len(RAMP) - 1, int(v * len(RAMP)))] for v in row))
    return "\n".join(lines)


def report(path: str, show_ascii: bool = True) -> dict:
    im = Image.open(path).convert("RGB")
    a = np.asarray(im, dtype=np.float32) / 255.0
    gray = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    h, w = gray.shape
    lit = gray > 0.06
    mid = gray > 0.25
    out = {
        "path": path,
        "size": f"{w}x{h}",
        "mean": round(float(gray.mean()), 4),
        "max": round(float(gray.max()), 4),
        "p99": round(float(np.percentile(gray, 99)), 4),
        "coverage_6pct": round(float(lit.mean()) * 100, 2),
        "coverage_25pct": round(float(mid.mean()) * 100, 2),
        "unique_tones": int(len(np.unique((gray * 255).astype(np.uint8)))),
    }
    if lit.any():
        ys, xs = np.where(lit)
        out["bbox_lit"] = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
        out["bbox_lit_norm"] = [
            round(float(xs.min() / w), 3),
            round(float(ys.min() / h), 3),
            round(float(xs.max() / w), 3),
            round(float(ys.max() / h), 3),
        ]
    # 四个象限的能量分布，判断构图是否偏
    q = {
        "tl": float(gray[: h // 2, : w // 2].mean()),
        "tr": float(gray[: h // 2, w // 2 :].mean()),
        "bl": float(gray[h // 2 :, : w // 2].mean()),
        "br": float(gray[h // 2 :, w // 2 :].mean()),
    }
    out["quadrants"] = {k: round(v, 4) for k, v in q.items()}
    # 亮度直方图（粗分 8 档）
    hist = np.histogram(gray, bins=8, range=(0, 1))[0]
    out["hist8"] = [int(x) for x in hist]
    if show_ascii:
        out["ascii"] = ascii_map(gray)
    return out


if __name__ == "__main__":
    for p in sys.argv[1:]:
        r = report(p)
        print(f"=== {r['path']}  {r['size']}")
        for k in ("mean", "max", "p99", "coverage_6pct", "coverage_25pct", "unique_tones", "bbox_lit", "bbox_lit_norm", "quadrants", "hist8"):
            if k in r:
                print(f"  {k}: {r[k]}")
        if "ascii" in r:
            print(r["ascii"])
        print()
