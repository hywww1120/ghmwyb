"""把 web 工程打包成单文件 HTML（内联点云 / MediaPipe wasm / 手势模型）。

用法：python tools/export.py
流程：gzip 四个大资源 -> base64 -> 覆写 src/generated/inline.ts -> vite build --mode single
      -> 把 inline.ts 还原成空桩 -> 打印 dist 大小。
"""
from __future__ import annotations

import base64
import gzip
import io
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STUB = """/**
 * 单文件模式内联资源（由 tools/export.py 在导出时覆写）。
 * 开发模式下留空，走 public/ 里的真实文件。
 */
export interface InlineAssets {
  cloudGz?: string
  wasmLoaderGz?: string
  wasmBinaryGz?: string
  gestureModelGz?: string
  musicGz?: string
}

export const INLINE: InlineAssets = {}
"""

SOURCES = {
    "cloudGz": ROOT / "public/data/cloud.bin",
    "wasmLoaderGz": ROOT / "public/mediapipe/vision_wasm_internal.js",
    "wasmBinaryGz": ROOT / "public/mediapipe/vision_wasm_internal.wasm",
    "gestureModelGz": ROOT / "public/mediapipe/gesture_recognizer.task",
    "musicGz": ROOT / "public/audio/bgm.m4a",
}


def gz_b64(path: Path) -> str:
    raw = path.read_bytes()
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", compresslevel=9, mtime=0) as gz:
        gz.write(raw)
    packed = buf.getvalue()
    b64 = base64.b64encode(packed).decode("ascii")
    print(f"  {path.name:32s} {len(raw)/1e6:8.2f} MB -> gz {len(packed)/1e6:6.2f} MB -> b64 {len(b64)/1e6:6.2f} MB")
    return b64


def main() -> int:
    inline_ts = ROOT / "src/generated/inline.ts"
    backup = inline_ts.with_suffix(".ts.bak")
    shutil.copyfile(inline_ts, backup)

    try:
        print("[1/3] 压缩资源")
        parts = {key: gz_b64(path) for key, path in SOURCES.items()}

        print("[2/3] 生成 src/generated/inline.ts")
        chunks = [STUB.replace("export const INLINE: InlineAssets = {}", "export const INLINE: InlineAssets = {")]
        for key in SOURCES:
            chunks.append(f"  {key}:\n    '{parts[key]}',")
        chunks.append("}\n")
        inline_ts.write_text("\n".join(chunks), encoding="utf-8")
        print(f"  {inline_ts.relative_to(ROOT)} {inline_ts.stat().st_size/1e6:.2f} MB")

        print("[3/3] vite build --mode single --outDir dist-single")
        t0 = time.time()
        proc = subprocess.run(
            ["npx", "vite", "build", "--mode", "single", "--outDir", "dist-single"],
            cwd=ROOT,
            shell=True,
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
        )
        if proc.returncode != 0:
            sys.stderr.write(proc.stdout[-4000:])
            sys.stderr.write(proc.stderr[-4000:])
            return proc.returncode
        print(f"  用时 {time.time()-t0:.1f}s")

        dist = ROOT / "dist-single"
        html = sorted(dist.glob("*.html"))
        if not html:
            print("  找不到 dist-single/*.html", file=sys.stderr)
            return 1
        for f in html:
            print(f"  产物 {f.name} {f.stat().st_size/1e6:.2f} MB")
        return 0
    finally:
        shutil.copyfile(backup, inline_ts)
        backup.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
