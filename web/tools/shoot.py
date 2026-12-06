"""无头 Edge 取图 / dump-dom（我读不了图，只能靠数值与 DOM）。

用法:
  python tools/shoot.py "<url>" --shot shots/x.png [--dom shots/x.dom.txt] [--budget 12000]
  python tools/shoot.py "<url>" --shot shots/x.png --report     # 顺带打印数值体检

说明:
  - 每次都用一个独立的 workspace 内 profile（Edge 需要写 profile；%TEMP% 在受限沙箱里会被拒）。
  - 截图必须等进程真正退出再读文件，所以用 subprocess.run 且 stdout/stderr 落盘（不走管道）。
  - --headless=new + --virtual-time-budget 把 requestAnimationFrame 快进，方便截固定时刻。
"""
from __future__ import annotations

import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"


def _profile(url: str) -> Path:
    prof = ROOT / ".edgeprofile" / hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]
    prof.mkdir(parents=True, exist_ok=True)
    return prof


def run(url: str, shot: Path | None = None, dom: Path | None = None, budget: int = 12000, size: str = "1920,1080") -> int:
    args = [
        EDGE,
        "--headless=new",
        f"--user-data-dir={_profile(url)}",
        "--no-first-run",
        "--no-default-browser-check",
        "--hide-scrollbars",
        "--autoplay-policy=no-user-gesture-required",
        f"--window-size={size}",
        f"--virtual-time-budget={budget}",
    ]
    if shot is not None:
        shot.parent.mkdir(parents=True, exist_ok=True)
        shot.unlink(missing_ok=True)
        args.append(f"--screenshot={shot}")
    if dom is not None:
        dom.parent.mkdir(parents=True, exist_ok=True)
        args.append("--dump-dom")
    args.append(url)

    log = ROOT / "shots" / "_edge.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("w", encoding="utf-8", errors="replace") as fe:
        p = subprocess.run(args, stdout=subprocess.DEVNULL if dom is None else open(dom, "w", encoding="utf-8", errors="replace"), stderr=fe, timeout=300)
    return p.returncode


def main() -> int:
    argv = sys.argv[1:]
    if not argv:
        print(__doc__)
        return 2
    url = argv[0]
    shot = dom = None
    budget = 12000
    size = "1920,1080"
    report = "--report" in argv
    i = 1
    while i < len(argv):
        a = argv[i]
        if a == "--shot":
            shot = (ROOT / argv[i + 1]).resolve(); i += 2
        elif a == "--dom":
            dom = (ROOT / argv[i + 1]).resolve(); i += 2
        elif a == "--budget":
            budget = int(argv[i + 1]); i += 2
        elif a == "--size":
            size = argv[i + 1]; i += 2
        else:
            i += 1
    if shot is None and dom is None:
        dom = ROOT / "shots" / "_dom.txt"
    rc = run(url, shot=shot, dom=dom, budget=budget, size=size)
    print(f"rc={rc} shot={shot if shot is None else (str(shot) + ' ' + str(shot.stat().st_size if shot.exists() else 'MISSING'))} dom={dom}")
    if report and shot is not None and shot.exists():
        sys.path.insert(0, str(ROOT / "tools"))
        from check_shot import report as shot_report
        r = shot_report(str(shot), show_ascii=False)
        for k in ("mean", "p99", "coverage_6pct", "coverage_25pct", "quadrants", "hist8"):
            if k in r:
                print(f"  {k}: {r[k]}")
    return 0 if rc == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
