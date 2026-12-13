# 光华门 · 粒子记忆（网页版）

同一座城门在三个时间断面上的「显影」：1937 年的完整城楼、战火中的破损墙体、今天不及人高的残墙与堡垒遗迹。
40 万点云 × 3 个形态 + 62 万近景尘埃，自建后期链，手势（MediaPipe）或键盘切换，三态在「消散—重组」中过渡；
三态都看过、且在遗址停留满 30 秒后进入结尾序列。

**网页工程与全部说明都在 [web/](web/)：**

- 源码：[web/src/](web/src/)（Vite + three.js r187，无框架）
- 网站版（部署用）：`cd web && npm install && npm run build` → `web/dist/`（多文件、每文件 < 25 MiB，可部署 Cloudflare）
- 单文件版（离线用）：`cd web && python tools/export.py` → `web/dist-single/index.html`（约 28.2 MB，双击即可离线演示；摄像头手势需 localhost/https；不要上传 Cloudflare，超 25 MiB 上限）
- 完整文档（演示流程 / 代码地图 / 调参入口 / 调试参数 / 已知限制）：[web/README.md](web/README.md)

## 快速开始

```bash
cd web
npm install
npm run dev            # http://127.0.0.1:5273 开发预览
python tools/export.py # 重新生成 dist-single/index.html 单文件（离线用）
npm run build          # 重新生成 dist/ 网站版（部署用）
```

## 仓库内容

- `web/` 网页版工程（源码、点云与手势资源、构建与自检工具）
- 不含：TouchDesigner 工程（`NewProject/`）、源 PLY 点云（`assets/`）、自检截图（`web/shots/`）等本地大文件，均已在 `.gitignore` 中排除。
