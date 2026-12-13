/**
 * 全局可调参数。所有"观感"旋钮集中在这里，改动不必进着色器。
 */

export const MODEL_IDS = ['intact', 'damaged', 'ruins'] as const
export type ModelId = (typeof MODEL_IDS)[number]

export const SHOW = {
  /** 叙事时间常量，与 TouchDesigner 版 state_code 一一对应（秒） */
  HOLD: 1.0,
  TRANS: 2.2,
  PROMPT_AT: 7.4,
  AUTO_ENTER: 32.0,
  INTRO_LINES: [
    [0.9, 1.4],
    [2.5, 1.4],
    [4.1, 1.4],
    [5.7, 1.4],
  ] as const,
  TXT_FADE: 1.0,
  END_AT: [1.6, 3.0, 4.4] as const,
  END_FADE: 1.2,
  END_HOLD: 10.0,
  END_OUT: 1.6,
  END_RETURN: 60.0,
  /**
   * 遗址态合体稳定后，在遗址上停留多久才进入结尾（秒）。
   * 计时用 Show.settleT：只在「已进入 & 状态=遗址 & 不在形变中」时累加，离开遗址清零。
   */
  END_WAIT: 30.0,
  /**
   * 遗址「年轮」：在遗址上停留（Show.settleT）到这些秒数时，TEXTS.rings 的第 i 条依次浮现。
   * 数组与 TEXTS.rings 一一对应；最后一条应在 END_WAIT 之前完成淡入，留一点静默。
   */
  RING_AT: [0.8, 8.4, 16.0, 24.0] as const,
  /** 每条年轮的淡入时长（秒） */
  RING_FADE: 1.4,
  /** 手势/按键后进入合体态需要的时间 */
  ENTER_ASSEMBLE: 2.6,
  /** 合体完成到可以再次切换的额外等待 */
  ENTER_SETTLE: 0.4,
  HINT_ALPHA: 0.38,
  CAPTION_ALPHA: 0.72,
} as const

export const CAMERA = {
  /** 视线目标抬高量（占模型高度的比例） */
  targetLift: 0.18,
  /** 每个状态的基准方位角（度），0 = 正对城门；3/4 侧看更有纵深 */
  baseAzDeg: { intact: 30, damaged: 34, ruins: 18 },
  fov: 46,
  /** 各状态取景距离系数（相对 bbox 拟合距离） */
  fitMul: { dust: 0.4, intact: 0.92, damaged: 1.10, ruins: 0.78 },
  /**
   * 各状态取景目标点的抬起量系数（乘在 targetLift 上）。damaged 的 bbox 深 27.5 m，
   * 34° 机位下最近的地面离相机只有约 11 m；抬起量给满时近处地面会被画面下沿切掉
   * （宽屏 1890x985 尤其明显），降到 0.45 后下沿回到「内容完整在画内」的观感，
   * 同时仍保留一部分仰视感（视线抬角约 12 度）。
   */
  liftMul: { intact: 1, damaged: 0.45, ruins: 1 },
  /** 视角仰角（度） */
  pitch: 6,
  /** 绕 Y 轴缓慢往返幅度（度）与周期（秒） */
  orbitDeg: 11,
  orbitPeriod: 46,
  /** 呼吸推拉幅度与周期 */
  breatheAmp: 0.055,
  breathePeriod: 17,
  /** 手持感噪声幅度（米）与频率 */
  handheld: 0.5,
  /** 切换状态时相机先退再进的量 */
  pullBack: 0.12,
  /** 尘埃阶段镜头在云里缓慢穿行的幅度（米）与周期（秒）：闭环路径，不会有跳点 */
  travelAmp: 17,
  travelPeriod: 52,
  /** 手势瞄准：手横向偏移 → 绕目标的偏航（度，满幅 ±） */
  aimYawDeg: 26,
  /** 手势瞄准：手腕→中指根的滚转 → 镜头滚转（度，满幅 ±） */
  aimRollDeg: 7,
} as const

export const PARTICLES = {
  sizePx: { intact: 2.6, damaged: 2.4, ruins: 2.8 },
  /** 尘埃态放大倍数 */
  dustSizeMul: 0.8,
  /** 尘埃态点径（像素） */
  dustPx: 8.0,
  /**
   * 尘埃云半径（米）：球心贴住相机（见 particles.ts 的 uDustOrigin），
   * 所以这个半径直接决定「视线穿过的浮尘路长」→ 整体亮度。22 m 时序幕/结尾
   * 的环形亮度 ≈ 0.015–0.019（线性），与老版本（一侧亮一侧空）的观感亮度相当。
   */
  dustRadius: 22,
  dustFlow: 2.2,
  /**
   * 尘埃球径向分布指数。球心贴住相机（见 particles.ts 的 uDustOrigin）时，
   * 指数只影响"近处大颗粒 vs 远处小颗粒"的观感；1/3 = 体积均匀（推荐），
   * 调大会把粒子往近处压（更密更糊），调小往远处推（更像星尘）。
   */
  dustRadialPow: 1 / 3,
  /** 聚合时的爆散半径（米），随状态缩放 */
  burst: { intact: 16, damaged: 14, ruins: 11 },
  /** 景深：对焦距离相对相机到目标的距离，以及虚化强度 */
  focusMul: 1.0,
  aperture: 1.5,
  /** 体积雾密度（1/米） */
  fogDensity: 0.0045,
  /** 整体亮度 / 尘埃亮度 */
  intensity: 1.0,
  dustBright: 0.55,
  /** 粒子颜色微调（乘） */
  tint: { intact: [1.0, 1.02, 1.12], damaged: [1.14, 1.0, 0.82], ruins: [1.02, 1.06, 1.05] },
  /** 尘埃颜色 */
  dustColor: [0.62, 0.72, 0.92],
  /** 全局点径倍率（校准用） */
  sizeMul: 1.0,
  /** 近景尘埃层：永远包住镜头、按 mod 循环，制造穿行视差 */
  nearDust: {
    count: 620_000,
    /** 相机周围盒子的尺寸（米） */
    box: [64, 34, 64] as [number, number, number],
    /** 基准点径（像素，会按深度缩放） */
    size: 1.9,
    /** 亮度 */
    brightness: 0.4,
    /** 色调：偏冷的月光尘 */
    color: [0.66, 0.76, 0.95] as [number, number, number],
  },
} as const

export const POST = {
  bloomStrength: 0.5,
  bloomRadius: 0.7,
  bloomThreshold: 0.55,
  exposure: 1.0,
} as const

export const GESTURE = {
  /** 手势保持多久触发（秒） */
  dwell: 0.9,
  minScore: 0.55,
  /** 从识别到触发允许的抖动间隔 */
  releaseGap: 0.25,
  // MediaPipe GestureRecognizer 的类别名 → 状态索引
  /** 单手势映射：握拳=原貌 / 单手张开=遗址（双手都张开单独判定为破损） */
  map: { Closed_Fist: 0, Open_Palm: 2 } as Record<string, number>,
  /** 两只手同时张开 → 破损 */
  twoHandOpen: 1,
  /**
   * 手部瞄准（landmarks: 0=手腕 9=中指根）。手在画面里横向移动 → 镜头小幅偏航；
   * 手腕↔中指根连线的滚转 → 镜头小幅滚转。幅度见 CAMERA.aimYawDeg / aimRollDeg。
   */
  aim: {
    /** 手横向偏移达到画面宽度的多少比例算满幅（0.38 ≈ 手移到画面 88% 处） */
    spanX: 0.38,
    /** 手腕→中指根相对竖直倾斜多少度算满幅 */
    rollSpanDeg: 40,
    /** 死区（归一化后，手在画面中央 ±5% 内不转） */
    deadzone: 0.05,
    /** 平滑时间常数（秒），越大越稳越迟钝 */
    smoothTau: 0.18,
  },
  /** 进度条上显示的中文名 */
  labels: {
    Closed_Fist: '原貌',
    BOTH_OPEN: '破损',
    Open_Palm: '遗址',
  } as Record<string, string>,
} as const

export const AUDIO = {
  master: 0.55,
  /** 环境低鸣（铺底 drone）音量 */
  drone: 0.12,
  /** 聚合气流声峰值 */
  whoosh: 0.2,
  /** 落定清音峰值 */
  chime: 0.17,
  /** 进入 / 重播时的低频涌起峰值 */
  swell: 0.13,
  /** 背景音乐音量（public/audio/bgm.m4a，循环播放；与音效共用 master，静音键一起生效） */
  music: 0.42,
  /** 背景音乐淡入时长（秒） */
  musicFadeIn: 9,
} as const

/** 文字层排版（1920×1080 设计稿；缩放由 overlay 统一处理） */
export const OVERLAY = {
  stageW: 1920,
  stageH: 1080,
  font: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, "Microsoft YaHei", serif',
  color: '#f3f0e8',
  letterSpacing: '0.08em',
  lineHeight: 1.62,
  /** 标题行（序幕/结尾）字重 */
  weightTitle: 300,
  weightBody: 300,
  glow: '0 0 18px rgba(226,232,255,0.30), 0 0 42px rgba(180,200,255,0.16)',
} as const

export const TEXTS = {
  intro: [
    '光华门。',
    '1937年12月，南京。',
    '城墙高13米，护城河宽130米。',
    '城楼、箭楼、瓮城俱在。',
  ],
  prompt: '伸手，进入。',
  caption: [
    '1937年12月前。\n城楼三层，箭楼四座。\n瓮城环抱，门洞两重。\n墙体以城砖垒砌，石灰糯米浆勾缝。',
    '十二月，城门数度被炸开。\n守军数度填堵。\n沙袋、木料、石块。\n墙在，人在。\n直至命令撤退。',
    '1958年，城门拆除。\n此后几十年，这里是一段矮墙。\n路人经过，不知墙下曾是城门。\n2006年，两处堡垒从土里露出半截。\n人们才想起，这里叫光华门。',
  ],
  hint: '握拳 —— 原貌     双手张开 —— 破损     单手张开 —— 遗址',
  /**
   * 遗址停留期的年轮（年份 + 短句，随 settle 依次浮现）。顺序 = 时间顺序，
   * 版面上自下而上叠（第一条最靠近墙脚），像年轮一圈圈往外长。
   */
  rings: [
    { year: '1958', line: '城门拆除' },
    { year: '此后几十年', line: '一段矮墙' },
    { year: '2006', line: '堡垒露出半截' },
    { year: '今天', line: '这里叫光华门' },
  ],
  ending: ['1937 — 1958 — 今天。', '一座城门的三种时间。', '记忆让它在粒子中重建。'],
  /** 设计稿坐标（1920×1080），left/bottom 像素 */
  layout: {
    intro: { x: 0, y: [630, 555, 480, 405], width: 1920, align: 'center', size: 39 },
    prompt: { x: 0, y: 288, width: 1920, align: 'center', size: 33 },
    caption: { x: 99, y: 62, size: 30, line: 45 },
    /** 年轮：y 是第 i 条的 bottom（第一条最低，往后往上叠），水平居中 */
    rings: { x: 0, y: [580, 640, 700, 760], width: 1920, size: 34, lineSize: 27 },
    hint: { x: 1821, y: 74, size: 26 },
    ending: { x: 693, y: [630, 555, 480], size: 39 },
  },
} as const
