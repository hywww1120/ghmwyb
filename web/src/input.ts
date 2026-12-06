/**
 * 键盘控制（保留 TD 版习惯，并补充现场演示要用的键）：
 *   1/2/3 强制三态   0 或 Esc 松开强制   R 或 空格 重播
 *   F 全屏   M 静音   G 手势开关   P 暂停   H 隐藏文字   D 调试信息
 *   → / ← 手动推三态（没有摄像头时的兜底演示）
 */
export interface InputHandlers {
  onState?: (idx: number) => void
  onRelease?: () => void
  onReplay?: () => void
  onFullscreen?: () => void
  onMute?: () => void
  onGesture?: () => void
  onPause?: () => void
  onHideText?: () => void
  onDebug?: () => void
  onStep?: (delta: number) => void
  onAnyInput?: () => void
}

export class Input {
  private handlers: InputHandlers
  constructor(handlers: InputHandlers) {
    this.handlers = handlers
    window.addEventListener('keydown', (e) => this.onKey(e))
  }

  private onKey(e: KeyboardEvent): void {
    const h = this.handlers
    h.onAnyInput?.()
    const k = e.key.toLowerCase()
    if (k === '1' || k === '2' || k === '3') {
      h.onState?.(Number(k) - 1)
      return
    }
    if (k === '0' || k === 'escape') {
      if (k === 'escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {})
      }
      h.onRelease?.()
      return
    }
    if (k === 'r' || k === ' ') {
      e.preventDefault()
      h.onReplay?.()
      return
    }
    if (k === 'f') h.onFullscreen?.()
    else if (k === 'm') h.onMute?.()
    else if (k === 'g') h.onGesture?.()
    else if (k === 'p') h.onPause?.()
    else if (k === 'h') h.onHideText?.()
    else if (k === 'd') h.onDebug?.()
    else if (k === 'arrowright') h.onStep?.(1)
    else if (k === 'arrowleft') h.onStep?.(-1)
  }
}
