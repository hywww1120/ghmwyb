"""把若干截图拼成一张联系表（用于我无法目视时给用户看）。

用法：python tools/contact_sheet.py intro5 state0b morph45 state2 [--cols 2]
输出 shots/final/sheet.png
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
cols = 2
if "--cols" in sys.argv:
    i = sys.argv.index("--cols")
    cols = int(sys.argv[i + 1])
    del sys.argv[i : i + 2]
names = sys.argv[1:] or ["intro5", "state0b", "morph45", "state2"]
files = [ROOT / "shots/final" / f"{n}.png" for n in names]
files = [f for f in files if f.exists()]
if not files:
    raise SystemExit("no input images")

cell_w = 1280 if cols <= 2 else 960
imgs = []
for f in files:
    im = Image.open(f).convert("RGB")
    imgs.append(im.resize((cell_w, round(im.height * cell_w / im.width)), Image.LANCZOS))
ch = max(i.height for i in imgs)
rows = (len(imgs) + cols - 1) // cols
sheet = Image.new("RGB", (cell_w * cols, ch * rows), (8, 9, 12))
for i, im in enumerate(imgs):
    sheet.paste(im, ((i % cols) * cell_w, (i // cols) * ch))
out = ROOT / "shots/final/sheet.png"
sheet.save(out, optimize=True)
print(out, sheet.size, f"{out.stat().st_size/1e6:.2f} MB", [f.stem for f in files])
