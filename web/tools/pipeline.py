"""Build the web-ready particle binary from the three source PLY clouds.

Stages
------
1. load     : parse binary little-endian PLY (x,y,z,nx,ny,nz,r,g,b)
2. align    : per-model yaw + recentre in XZ + floor at y=0 (metres preserved)
3. resample : random subsample to a common point count N
4. match    : order the three clouds consistently by a Morton key of their
              *per-model normalised* coordinates, so vertex i has a meaningful
              counterpart in the other two clouds (coherent dissolve / reform)
5. bake     : global-frame uint16 positions, uint8 colours, uint8 baked shading
              (normal dot light) per model -> one binary blob + json meta
6. preview  : software-splat orthographic/perspective previews to PNG so the
              alignment can be checked without a GPU

Blob layout (little endian)
---------------------------
  magic   4s   b'GHP1'
  version u32
  count   u32
  bounds  f32x6  (minx,miny,minz, sizex,sizey,sizez) global, for dequantisation
  per model, in order [intact, damaged, ruins]:
      f32x6  (bbox min xyz, bbox size xyz) in the global frame
      u16 x (count*3)   positions  (normalised 0..65535 over global bounds)
      u8  x (count*3)   colours
      u8  x count       baked shade

Usage
-----
  python tools/pipeline.py                 # align diagnostics + previews + build
  python tools/pipeline.py --stage align   # diagnostics only
  python tools/pipeline.py --stage preview # preview PNGs only
  python tools/pipeline.py --stage build   # write cloud.bin only
"""
from __future__ import annotations

import argparse
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(r"D:\光华门")
ASSETS = ROOT / "assets" / "pointclouds"
OUT_DIR = ROOT / "web" / "public" / "data"
PREVIEW_DIR = ROOT / "web" / "previews"

COUNT = 400_000
RNG_SEED = 20251206

# Align each cloud into the common stage frame:
#   long axis -> X, wall thickness -> Z, floor at y = 0, centred on XZ.
MODELS = {
    "intact": dict(
        path=ASSETS / "GuanghuaGate_PointCloud_1000000.ply",
        yaw_deg=0.0, scale=1.0, shift=(0.0, 0.0),
    ),
    "damaged": dict(
        path=ASSETS / "Tripo_Visual_Rebuild_V04_1793461568726_r1n6_pc500k_color.ply",
        yaw_deg=0.0, scale=1.0, shift=(0.0, 0.0),
    ),
    "ruins": dict(
        path=ASSETS / "Guanghua_Gate_Bastion_Ruins_V07_Particles_500000_WithNormals.ply",
        yaw_deg=-90.0, scale=1.0, shift=(0.0, 0.0),
    ),
}

PLY_TYPES = {"float": "<f4", "float32": "<f4", "double": "<f8", "uchar": "u1", "uint8": "u1",
             "char": "i1", "int8": "i1", "short": "<i2", "ushort": "<u2", "int": "<i4", "uint": "<u4"}
LIGHT = np.array([0.35, 0.55, 0.76], dtype=np.float32)
LIGHT /= np.linalg.norm(LIGHT)


# --------------------------------------------------------------------------- io
def read_ply(path: Path) -> dict[str, np.ndarray]:
    with open(path, "rb") as f:
        header = []
        while True:
            line = f.readline()
            if not line:
                raise RuntimeError(f"{path}: no end_header")
            text = line.decode("ascii", "replace").strip()
            header.append(text)
            if text == "end_header":
                break
        raw = f.read()

    fmt = next(l.split()[1] for l in header if l.startswith("format"))
    if fmt != "binary_little_endian":
        raise RuntimeError(f"{path}: unsupported format {fmt}")

    count, props = 0, []
    for line in header:
        if line.startswith("element vertex"):
            count = int(line.split()[2])
        elif line.startswith("property"):
            parts = line.split()
            if parts[1] != "list":
                props.append((parts[2], PLY_TYPES[parts[1]]))

    arr = np.frombuffer(raw, dtype=np.dtype(props), count=count)
    names = arr.dtype.names or ()
    xyz = np.stack([arr["x"], arr["y"], arr["z"]], axis=1).astype(np.float32)
    nrm = (np.stack([arr["nx"], arr["ny"], arr["nz"]], axis=1).astype(np.float32)
           if "nx" in names else np.zeros_like(xyz))
    rgb = np.stack([arr["red"], arr["green"], arr["blue"]], axis=1).astype(np.uint8)
    return dict(xyz=xyz, nrm=nrm, rgb=rgb)


# ---------------------------------------------------------------------- transform
def transform(cloud: dict[str, np.ndarray], spec: dict) -> dict[str, np.ndarray]:
    xyz = cloud["xyz"].astype(np.float32).copy()
    nrm = cloud["nrm"].astype(np.float32).copy()

    lo, hi = xyz.min(0), xyz.max(0)
    xyz[:, 0] -= (lo[0] + hi[0]) / 2.0
    xyz[:, 2] -= (lo[2] + hi[2]) / 2.0

    a = math.radians(spec["yaw_deg"])
    ca, sa = math.cos(a), math.sin(a)
    x0, z0 = xyz[:, 0].copy(), xyz[:, 2].copy()
    xyz[:, 0] = x0 * ca + z0 * sa
    xyz[:, 2] = -x0 * sa + z0 * ca
    if np.any(nrm):
        n0, n2 = nrm[:, 0].copy(), nrm[:, 2].copy()
        nrm[:, 0] = n0 * ca + n2 * sa
        nrm[:, 2] = -n0 * sa + n2 * ca
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-6)

    xyz *= float(spec["scale"])
    xyz[:, 0] += spec["shift"][0]
    xyz[:, 2] += spec["shift"][1]
    xyz[:, 1] -= xyz[:, 1].min()                      # floor at y = 0

    shade = np.clip(nrm @ LIGHT * 0.5 + 0.5, 0.0, 1.0)
    shade = (shade ** 0.8).astype(np.float32) if np.any(nrm) else np.full(len(xyz), 0.78, np.float32)
    return dict(xyz=xyz, rgb=cloud["rgb"], shade=shade)


def resample(cloud: dict[str, np.ndarray], n: int, rng: np.random.Generator) -> dict[str, np.ndarray]:
    have = cloud["xyz"].shape[0]
    idx = rng.choice(have, size=n, replace=False) if have > n else np.arange(have)
    return {k: v[idx] for k, v in cloud.items()}


def morton_order(xyz: np.ndarray, bits: int = 10) -> np.ndarray:
    lo, hi = xyz.min(0), xyz.max(0)
    span = np.maximum(hi - lo, 1e-6)
    q = np.clip(((xyz - lo) / span * ((1 << bits) - 1)).astype(np.uint32), 0, (1 << bits) - 1)
    key = np.zeros(q.shape[0], dtype=np.uint64)
    for axis in range(3):
        v = q[:, axis].astype(np.uint64)
        for b in range(bits):
            key |= ((v >> np.uint64(b)) & np.uint64(1)) << np.uint64(axis * bits + b)
    return np.argsort(key, kind="stable")


# ------------------------------------------------------------------------- bake
def bake(clouds: dict[str, dict[str, np.ndarray]]) -> tuple[bytes, dict]:
    names = list(clouds.keys())
    count = clouds[names[0]]["xyz"].shape[0]
    allxyz = np.concatenate([clouds[n]["xyz"] for n in names], axis=0)
    lo = allxyz.min(0).astype(np.float32)
    size = np.maximum(allxyz.max(0) - lo, 1e-6).astype(np.float32)

    buf = bytearray()
    buf += b"GHP1"
    buf += struct.pack("<II", 1, count)
    buf += struct.pack("<6f", lo[0], lo[1], lo[2], size[0], size[1], size[2])

    meta = dict(count=count, bounds=dict(min=lo.tolist(), size=size.tolist()), models={})

    for name in names:
        c = clouds[name]["xyz"]
        mlo, mhi = c.min(0), c.max(0)
        msize = np.maximum(mhi - mlo, 1e-6)
        buf += struct.pack("<6f", *mlo.astype(np.float32), *msize.astype(np.float32))
        meta["models"][name] = dict(
            bbox_min=[round(float(v), 3) for v in mlo],
            bbox_max=[round(float(v), 3) for v in mhi],
            bbox_size=[round(float(v), 3) for v in msize],
            center=[round(float((a + b) / 2), 3) for a, b in zip(mlo, mhi)],
        )

    for name in names:
        q = np.round((clouds[name]["xyz"] - lo) / size * 65535.0).astype(np.uint16)
        buf += q.tobytes()

    for name in names:
        buf += clouds[name]["rgb"].tobytes()

    for name in names:
        buf += np.round(clouds[name]["shade"] * 255.0).astype(np.uint8).tobytes()

    return bytes(buf), meta


# ---------------------------------------------------------------------- preview
def render_preview(xyz: np.ndarray, rgb: np.ndarray, name: str,
                   azimuth_deg: float = 0.0, elev_deg: float = 10.0,
                   W: int = 1280, H: int = 720, fov_deg: float = 50.0,
                   target: np.ndarray | None = None, dist_mul: float = 1.0) -> Path:
    lo, hi = xyz.min(0), xyz.max(0)
    center = (lo + hi) / 2.0 if target is None else target
    radius = float(np.linalg.norm(hi - lo) / 2.0)

    az, el = math.radians(azimuth_deg), math.radians(elev_deg)
    dist = radius / math.tan(math.radians(fov_deg) / 2.0) * dist_mul
    eye = center + np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)]) * dist

    fwd = center - eye
    fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0]))
    right /= max(np.linalg.norm(right), 1e-6)
    up = np.cross(right, fwd)

    d = xyz - eye
    xc, yc, zc = d @ right, d @ up, d @ fwd
    fpx = (H / 2.0) / math.tan(math.radians(fov_deg) / 2.0)
    u = (xc / np.maximum(zc, 1e-6) * fpx + W / 2.0).astype(np.int32)
    v = (-yc / np.maximum(zc, 1e-6) * fpx + H / 2.0).astype(np.int32)
    ok = (zc > 0.1) & (u >= 0) & (u < W) & (v >= 0) & (v < H)

    img = np.zeros((H, W, 3), np.float32)
    uu, vv = u[ok], v[ok]
    col = rgb[ok].astype(np.float32) / 255.0
    depth = zc[ok]
    atten = np.clip((dist * 0.6) / np.maximum(depth, 1e-3), 0.25, 2.5)
    for dy in (0, 1):
        for dx in (0, 1):
            np.add.at(img, (vv + dy, uu + dx), col * (atten / 4.0)[:, None])

    img = 1.0 - np.exp(-img * 3.2)
    img = np.power(np.clip(img, 0, 1), 1 / 2.2)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    out = PREVIEW_DIR / f"{name}.png"
    Image.fromarray((img * 255).astype(np.uint8)).save(out)
    print(f"  preview -> {out}")
    return out


# -------------------------------------------------------------------- diagnostics
def ascii_view(xyz: np.ndarray, axes: tuple[int, int], w: int = 72, h: int = 26, label: str = "") -> None:
    a, b = axes
    p = xyz[:, [a, b]]
    lo, hi = p.min(0), p.max(0)
    span = np.maximum(hi - lo, 1e-6)
    nx = np.clip(((p[:, 0] - lo[0]) / span[0] * (w - 1)).astype(np.int32), 0, w - 1)
    ny = np.clip(((p[:, 1] - lo[1]) / span[1] * (h - 1)).astype(np.int32), 0, h - 1)
    grid = np.zeros((h, w), np.int32)
    np.add.at(grid, (h - 1 - ny, nx), 1)
    mx = max(int(grid.max()), 1)
    chars = " .:-=+*#%@"
    print(f"    {label} span=({span[0]:.2f} x {span[1]:.2f})")
    for row in grid:
        print("    |" + "".join(chars[min(len(chars) - 1, int((v / mx) ** 0.45 * (len(chars) - 1)))] for v in row) + "|")


def height_profile(xyz: np.ndarray, bins: int = 32) -> None:
    lo, hi = xyz.min(0), xyz.max(0)
    e = np.linspace(lo[0], hi[0], bins + 1)
    idx = np.clip(np.digitize(xyz[:, 0], e) - 1, 0, bins - 1)
    vals = [f"{xyz[idx == i, 1].max():4.1f}" if (idx == i).any() else "  - " for i in range(bins)]
    print("    height(x): " + " ".join(vals))


# --------------------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", default="all", choices=["all", "align", "preview", "build"])
    args = ap.parse_args()

    rng = np.random.default_rng(RNG_SEED)
    aligned = {}
    for name, spec in MODELS.items():
        aligned[name] = transform(read_ply(spec["path"]), spec)
        xyz = aligned[name]["xyz"]
        print(f"\n=== {name}: {xyz.shape[0]:,} pts  bbox {np.round(xyz.min(0), 2)} .. {np.round(xyz.max(0), 2)}")
        height_profile(xyz)
        if args.stage in ("all", "align", "preview"):
            ascii_view(xyz, (0, 1), label="front XY (X long, Y up)")
            ascii_view(xyz, (0, 2), label="top   XZ")

    if args.stage == "align":
        return

    if args.stage in ("all", "preview"):
        for name, c in aligned.items():
            render_preview(c["xyz"], c["rgb"], f"align_{name}_front", azimuth_deg=0.0)
            render_preview(c["xyz"], c["rgb"], f"align_{name}_34", azimuth_deg=38.0, elev_deg=16.0)

    if args.stage == "preview":
        return

    print("\n########## BUILD ##########")
    sampled = {}
    for name in MODELS:
        c = resample(aligned[name], COUNT, rng)
        order = morton_order(c["xyz"])
        sampled[name] = {k: v[order] for k, v in c.items()}
        print(f"  {name}: {c['xyz'].shape[0]:,} pts morton-sorted")

    blob, meta = bake(sampled)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / "cloud.bin"
    out.write_bytes(blob)
    (OUT_DIR / "cloud.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"\nwrote {out} ({len(blob):,} bytes = {len(blob) / 1e6:.2f} MB) for {COUNT:,} points")
    for name, m in meta["models"].items():
        print(f"  {name}: size={m['bbox_size']} center={m['center']}")

    if args.stage in ("all",):
        for name, c in sampled.items():
            render_preview(c["xyz"], c["rgb"], f"final_{name}", azimuth_deg=0.0)
            render_preview(c["xyz"], c["rgb"], f"final_{name}_34", azimuth_deg=38.0, elev_deg=16.0)


if __name__ == "__main__":
    main()
