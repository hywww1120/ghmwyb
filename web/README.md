# 光华门 · 粒子记忆（网页版）

把 TouchDesigner 版《光华门·粒子记忆》重做为浏览器装置：**满屏尘埃浮游 → 手势聚合 → 点云成形**，
保留原来的叙事节奏（序幕四行 / 三态正文 / 结尾三行），并加入镜头穿行、景深、体积雾、光晕、合成音效与背景音乐。

- 开发地址：`http://127.0.0.1:5273/`
- 交付产物有两种：
  - **网站版**（部署用）：`npm run build` → `dist/` 多文件站点（`index.html` 约 0.4 KB，资源按文件分开，最大文件 `mediapipe/vision_wasm_internal.wasm` 14.2 MB < 25 MiB）。适合 Cloudflare Pages / Workers、任意静态托管。
  - **单文件版**（离线用）：`python tools/export.py` → `dist-single/index.html`，资源全内联、约 28.2 MB、双击即可播放；**不能用于 Cloudflare**（单文件超过 25 MiB 上限）。

## 一、跑起来

```bash
cd D:\光华门\web
npm install          # 首次
npm run dev          # 开发（127.0.0.1:5273，热更新）
npm run build        # 常规构建（会从 public/ 取资源，dist 里带独立文件）
npm run build:single # 单文件构建（把资源 base64 内联进 index.html）
```

改了点云（`assets/pointclouds/*.ply`）之后重新烘焙：

```bash
python tools/pipeline.py --stage all      # 对齐 + 预览图 + 打包 public/data/cloud.bin
```

生成带内联资源的单文件（每次改完代码/资源都要重跑，否则 `dist/index.html` 是旧的）：

```bash
python tools/export.py                    # → dist-single/index.html（单文件离线版）
```

## 二、怎么演示

打开页面后自动播放序幕（黑底白字四行逐行淡入，7.4 秒后出现「伸手，进入」）。

| 操作 | 效果 |
|---|---|
| **握拳**（Closed_Fist）保持约 1 秒 | 粒子聚合成 **原貌**（1937 完整城楼） |
| **双手张开**（两只手掌同时张开，保持约 1 秒） | 聚合成 **破损**（战后塌毁） |
| **单手张开**（Open_Palm，画面里只露一只手） | 聚合成 **遗址**（今天的残墙） |
| 30 秒无操作 | 自动进入「原貌」 |
| 三态都看过，**且在遗址停留满 30 秒** | 进入结尾序列（三行字）→ 淡出 → 70 秒后自动回到序幕 |
| `1` / `2` / `3` | 手动切三态（没有摄像头也能演） |
| `0` / `Esc` | 交回手势控制 |
| `R` / `空格` | 从头重播 |
| `F` | 全屏 · `M` 静音 · `G` 开关手势 · `P` 暂停 · `H` 隐藏文字 · `D` 调试信息 |
| **手掌横向移动 / 手腕朝中指根方向倾斜** | 镜头小幅偏航（±26°）/ 小幅滚转（±7°），跟着手走，松手回中 |
| **手掌靠近 / 远离摄像头** | 镜头推近 / 拉远最多 ±10%：手往前伸像贴近城墙，收手退开 |
| **切到任意一态（形变刚收完那一刻）** | 「余韵」：镜头轻轻推近约 4.5%（0.42 s 起、2.6 s 落），环境低鸣同时低通收紧到约 120 Hz 再放开 |
| `←` / `→` | 手动推下一态 |

> 手势需要**摄像头权限**：`localhost` 或 `https` 才能拿到 getUserMedia。没有摄像头时按 `1/2/3` 全流程照样可演。
> 浏览器要求**先点一下页面**（或按任意键）才允许出声，所以声音从第一次交互开始。原有合成音效与背景音乐（`public/audio/bgm.m4a`）同时从这个时刻开始，背景音乐约 9 秒淡入后循环；`M` 静音对两者一起生效。

## 二·五、部署到 Cloudflare

Cloudflare 对**单个静态资源文件限制 25 MiB**（[Pages limits](https://developers.cloudflare.com/pages/platform/limits/)），所以**不要**上传单文件版 `dist-single/index.html`（28.2 MB，会报 `Asset too large`）。用多文件站点 `dist/`：

```bash
cd web
npm ci && npm run build        # → dist/：index.html 0.4 KB + assets/ + data/ + mediapipe/ + audio/
```

**方案 A：Workers（仓库根有 `wrangler.jsonc`，assets 指向 `web/dist`）**

Workers & Pages → 项目 → 设置 → 构建：

| 设置项 | 值 |
|---|---|
| Root directory / 根目录 | 留空（仓库根） |
| Build command / 构建命令 | `cd web && npm ci && npm run build` |
| Deploy command / 部署命令 | `npx wrangler deploy` |

**方案 B：Pages（Git 集成）**

| 设置项 | 值 |
|---|---|
| Root directory | `web` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |

**方案 C：直接上传**：`cd web && npx vite build --outDir dist-web`，把 `web/dist-web/`（9 个文件，最大 14.2 MB）整个拖进 Pages 的 Upload assets。

## 三、代码地图

```
web/
├─ src/
│  ├─ config.ts          所有可调参数（演出时长、取景、粒子、后期、文案与版面）
│  ├─ cloud.ts           cloud.bin 解析（三模型 × 40 万点的归一化坐标/颜色/明暗）
│  ├─ particles.ts       主粒子系统：morph / 爆散 / 尘埃球 / 景深 / 雾 / 闪烁
│  ├─ nearDust.ts        近景尘埃层：永远包住镜头并按 mod 循环，制造穿行视差
│  ├─ post.ts            自建后期链（亮部提取 + 两级高斯 + ACES/sRGB 一次编码）
│  ├─ scene.ts           渲染器 / 相机 / 帧循环外壳
│  ├─ cameraRig.ts       按三态权重取景 + 环绕/呼吸/手持噪声 + 尘埃阶段穿行
│  ├─ show.ts            演出状态机（序幕 / 三态 / 结尾 / 循环），对应原 ctrl/state
│  ├─ cutPulse.ts        切态余韵包络（形变落定后的轻推 + 低通收紧，纯函数可单测）
│  ├─ overlay.ts         DOM 文字层（1920×1080 舞台等比缩放）
│  ├─ gesture.ts         MediaPipe 手势（GPU 优先，失败回落 CPU）+ 手部瞄准平滑
│  ├─ gestureRules.ts    手势→状态映射 / 手腕+中指根 → 瞄准量（纯函数，可单测）
│  ├─ audio.ts           合成音效（drone / whoosh / chime）+ 背景音乐（淡入、循环）+ 余韵低通
│  ├─ input.ts           键鼠输入
│  └─ main.ts            装配 + 每帧驱动 + 调试参数
├─ public/data/cloud.bin 400k×3 模型，12 MB（uint16 归一化位置 + uint8 颜色/明暗）
├─ public/mediapipe/     手势 wasm + gesture_recognizer.task（离线用）
├─ public/audio/bgm.m4a  背景音乐（单文件导出时一并内联）
├─ tools/
│  ├─ pipeline.py        PLY → 对齐/重采样/Morton 排序 → cloud.bin
│  ├─ export.py          base64+gzip 内联 → dist-single/index.html（离线单文件版）
│  ├─ check_shot.py      截图数值体检 + ASCII 密度图
│  ├─ dust_halo.py       尘埃光晕均匀度体检（24 扇区环形，CV/左右/上下）
│  ├─ grid.py            任意截图 → 40×20 网格 ASCII 亮度图（看均匀雾还是亮斑）
│  ├─ sweep_dust.py      批量 URL 参数扫描截图（改尘埃半径/点径/亮度）
│  ├─ verify_m3.py       综合核验（序幕/结尾光晕 + 手势瞄准像素差 + HUD 读数）
│  ├─ shoot.py           无头 Edge 取图 / dump-dom 封装
│  ├─ test_handrules.mts / test_handaim.mts / test_show_endwait.mts  node 直跑的单测
│  ├─ test_cutpulse.mts / test_handdepth.mts  切态余韵包络 / 手掌深度映射的单测
│  └─ contact_sheet.py   多张截图拼联系表
└─ shots/                自检截图（不是交付物，本地产物不入库）
```

## 四、调参入口（都在 `src/config.ts`）

| 组 | 关键字段 | 说明 |
|---|---|---|
| `SHOW` | `PROMPT_AT` `AUTO_ENTER` `HOLD` `TRANS` `END_*` `cut` | 演出节奏，与原 TD 版一一对应；`cut.rise/fall` 是切态余韵的起/落秒数 |
| `CAMERA` | `fitMul` `liftMul` `baseAzDeg` `targetLift` `travelAmp/Period` `aimYawDeg/aimRollDeg` `aimDepth` `cutPush` | 三态取景（`liftMul` 单独压低破损态的抬起量）、尘埃穿行幅度、手势瞄准幅度、手掌深度推拉幅度（`aimDepth`）、切态轻推幅度（`cutPush`） |
| `PARTICLES` | `sizePx` `dustPx` `dustRadius` `dustRadialPow` `dustBright` `burst` `aperture` `fogDensity` `nearDust` | 点径（屏幕像素）、尘埃球、爆散半径、景深与雾、近景尘埃密度 |
| `POST` | `bloomStrength/Threshold` `exposure` | 光晕与曝光 |
| `OVERLAY` / `TEXTS` | 字号、坐标、文案 | 文案改这里；版面按 1920×1080 设计稿坐标。序幕行数由 `TEXTS.intro` 长度决定（`SHOW.INTRO_LINES` 同步给每行的出现时间） |
| `GESTURE` | `dwell` `minScore` `map` `aim` `depth` | 手势停留时长、置信度阈值、手势→状态映射、瞄准映射/死区/平滑、手掌远近映射（`depth.range` 满幅所需相对变化、`adaptTau` 常态自校准） |
| `AUDIO` | `master` `drone` `whoosh` `chime` `swell` `music` `musicFadeIn` `cutDip` | 总音量、环境低鸣、三种合成音效峰值、背景音乐音量与淡入秒数、切态余韵的低通下沉幅度 |

**改点径**：`PARTICLES.sizePx`（屏幕像素，与距离无关，所以远景不会糊成一团白）。
**改尘埃浓淡**：`dustPx`（主尘埃点径）+ `nearDust.count/brightness`（近景层，程序生成、不增文件体积）。
**尘埃球为什么以相机为球心**：老版本尘埃球以模型中心为球心（半径 34 m），而序幕相机贴在球壳内侧，朝球心方向的光线路很长（亮），朝外方向几乎穿不出球壳（空），于是出现「一侧亮一侧空」。现在球心跟随相机（`particles.ts` 的 `uDustOrigin`），任意方向的光路都等于半径 → 360° 数学上均匀；代价是整团尘埃跟着镜头走、失去穿行视差（只剩 world 空间的 flow 漂移）。半径因此从 34 m 收到 **22 m**（直接决定路长→亮度，实测序幕/结尾环形亮度 ≈0.015–0.019，CV 从 0.74/0.82 降到 0.12）。
**手势瞄准**：`CAMERA.aimYawDeg`（±26°）`aimRollDeg`（±7°）控制幅度，`GESTURE.aim.spanX/rollSpanDeg/deadzone/smoothTau` 控制「手移多远=满幅 / 倾多少度=满幅 / 中央死区 / 平滑迟钝」。
**破损态取景**：`CAMERA.fitMul.damaged`（1.10）+ `CAMERA.liftMul.damaged`（0.45）。破损模型的横向 43.8 m、进深 27.5 m，相机眼高又只有约 2.4 m；旧参数（0.86 / 1.0）下最近的地面/碎石被画面底边切掉，宽屏（用户常见 2.0 左右）更明显。单独压低这个态的抬起量并略微退远后，真实窗口（≈1.92 宽高比）下贴底边的点从 14.9% 降到约 0.4%、右下角从 99.9% 亮像素降到 0；其余两态 `liftMul` 仍为 1，构图不变。
**切态余韵**：`SHOW.cut { rise: 0.42, fall: 2.6 }` 是包络的起落秒数，`CAMERA.cutPush`（0.045）是镜头轻推幅度，`AUDIO.cutDip`（0.62）决定环境低鸣从 320 Hz 收紧到约 121.6 Hz 再放开。想更克制就把 `cutPush` 调到 0.02~0.03。
**手掌深度**：手掌张开时，手腕到中指根的距离（span）相对「你这只手伸到画面的常态距离」变化 ±26% 即满幅（`GESTURE.depth.range`，常态值在保持手势时自动校准，`adaptTau` 5 s），满幅映射到 `CAMERA.aimDepth`（0.1）的推近/拉远 ±10%。
**改聚合力度**：`SHOW.TRANS`（过渡时长，现 2.2s）+ `PARTICLES.burst`（爆散半径，现 16/14/11 米）。
**文字版面**：序幕四行与「伸手，进入」居中（`TEXTS.layout.intro.x = 0` + `width = 1920` + `align = 'center'`）；三态正文按设计稿放在**左下角**（`layout.caption.x = 99, y = 62`）。原貌/破损态左下角正好是亮部点云，正文加了较重的暗色描边（`overlay.ts` 里 caption 的 `textShadow`）保证可读；行数不同的三段共用同一个底边，切态时底边对齐、顶边自然参差。

## 五、调试参数（URL 上拼）

| 参数 | 作用 |
|---|---|
| `?nogesture` | 不启动摄像头（无摄像头环境） |
| `?freeze=9` | 冻结演出到第 9 秒（截固定画面用） |
| `?still=1` | 冻结相机漂移 |
| `?state=0/1/2` | 直接强制某态 |
| `?rigt=30` | 把相机漂移冻结在演出第 30 秒（复现任意时刻的取景，配合 `?still`） |
| `?from=0&to=1&mprog=0.45` | 冻结在「0→1 过渡的 45%」，核验爆散/收束过程 |
| `?ending&endinget=6` | 直接跳到结尾序列第 6 秒 |
| `?debug` | 显示 fps/点数/相位/权重/取景距离 |
| `?noparticles` `?nofx` | 逐层排查（不画粒子 / 不走后期） |
| `?seek=12` `?paused` | 定位时间点 / 暂停 |
| `?notext` | 隐藏文字层与 HUD（取纯净截图做像素统计用；HUD 文本仍在 DOM 里可 dump-dom 读） |
| `?endwait=2` | 改写「遗址停留满多久进结尾」（秒），短时序核验 |
| `?waitruins` | 直接落到「遗址 + 三态都看过」，配合 `?endwait=` 核验结尾等待 |
| `?aim=0.8,-0.3` | 注入手势瞄准值（跳过平滑，截可复现画面） |
| `?aimdepth=1` | 注入手掌远近（+1 最近 / −1 最远），核验镜头推拉 |
| `?cut=0.42` | 注入「切态落定后第几秒」的余韵包络（0.42 是峰值），核验轻推与低通收紧 |
| `?hide=field` / `?hide=near` | 分别隐藏主粒子 / 近景尘埃层，逐层排查亮度 |
| `?dustr=22` `?dustpx=8` `?dustbright=0.55` `?dustpow=0.333` `?nearbright=0.4` | 不改代码直接调尘埃半径/点径/亮度/径向指数/近景亮度 |
| `?pauseafter` | 配合 `?ending`：跳到结尾后保持暂停，方便取定格图 |

## 六、已知限制与排查

- **单文件版 28.2 MB，超过 Cloudflare 单文件 25 MiB 上限**：Cloudflare Pages / Workers 静态资源要求单个文件 ≤ 25 MiB，`dist-single/index.html` 会被拒绝（`Asset too large`）。部署请用 `npm run build` 的多文件产物 `dist/`（每文件都远小于 25 MiB），见「部署到 Cloudflare」。单文件版的体积构成：16.8 万粒点云只用 12 MB（压缩后 8.7 MB），大头是手势 wasm（14.9 MB 压到 4.2 MB）与手势模型（8.4 MB），背景音乐 1.3 MB（内联后 +1.66 MB）。如果不需要手势，可以删掉 mediapipe 相关资源把文件降到 ~14 MB。
- **背景音乐**：`public/audio/bgm.m4a`（3 分 29 秒，AAC）。浏览器策略要求先有一次交互才出声，所以音乐从第一次点击/按键开始，9 秒线性淡入到 `AUDIO.music`（0.42）后循环；`M` 静音与音效一起关。合成音效整体调低（drone 0.12 / whoosh 0.20 / chime 0.17 / swell 0.13），让背景音乐更突出；解码失败会在 console 里 `背景音乐加载失败` 并静默降级（音效照常）。
- **手势不可用**：页面右下角会给出提示；通常是没摄像头 / 未授权 / 非 localhost。按 `1/2/3` 手动演。
- **声音不响**：浏览器策略要求先点一下页面。
- **字体**：默认走系统衬线（`Songti SC / SimSun / 微软雅黑` 回退链），跨机器字形会有差异；要绝对一致需内嵌字体（+5~8 MB）。
- **比例**：内容是 1920×1080 舞台，超出部分等比留黑边（16:9 屏正好铺满）。
- 本机无 Chrome，验证用 Edge（Chromium 内核，WebGL2 正常）。无头验证见 `tools/shoot.py`（需有权限启动浏览器；在受限沙箱里 Edge 会因命名管道被拒而启动失败）。
- **结尾触发**：必须「三态都看过」并且「在遗址态停留满 30 秒」（`SHOW.END_WAIT`）；切换离开遗址会重新计时。

## 七、与原 TD 版的对应关系

| TD | 网页 |
|---|---|
| `piece/ctrl/state` 状态机 | `src/show.ts`（同一套常量与时间轴） |
| `geo` + `geo_form` 两套 blendPOP | `src/particles.ts` 单 Points 的 morph（Morton 序保证点与点对应） |
| `psmat` 点材质 + glow 链 | `particles.ts` 片元软圆 + `post.ts` 光晕 |
| 文字 TOP（L_i*/L_s*/L_k*/L_hint） | `src/overlay.ts` + `TEXTS`（坐标沿用设计稿） |
| keyboardinDAT 的 R / 1 / 2 / 3 | `src/input.ts` |
| MediaPipe 手势（h1:Closed_Fist / Victory / Open_Palm） | `src/gesture.ts`（同一套三手势） |
