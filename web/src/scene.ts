import * as THREE from 'three'
import { CAMERA } from './config'
import { PostChain } from './post'

/**
 * 渲染器 + 相机 + 自建后期链。
 *
 * 不再使用 EffectComposer：本版本 three 的 RenderPass 写入 target 时会做一次 sRGB 编码，
 * 末级 pass 再编码一次，黑底被抬成 #101826 的灰雾（实测 nofx 是 [4 6 10]、composer 是 [16 24 38]）。
 * 现在全程线性：场景渲染进 HalfFloat RT，最后的合成 pass 里只做一次 ACES + sRGB。
 */
export class SceneApp {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly post: PostChain
  private canvas: HTMLCanvasElement
  width = 1
  height = 1
  dpr = 1

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0x04060a, 1)
    // RawShaderMaterial 不会被自动编码，色彩管理全部在 PostChain 的合成 pass 里完成
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace
    this.renderer.toneMapping = THREE.NoToneMapping

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 0.1, 1200)
    this.camera.position.set(0, 2.2, 42)

    this.post = new PostChain(this.renderer)
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.width = cssW
    this.height = cssH
    this.dpr = Math.min(dpr, 2)
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(cssW, cssH, false)
    this.post.setSize(cssW, cssH, this.dpr)
    this.camera.aspect = cssW / cssH
    this.camera.updateProjectionMatrix()
  }

  /** gl_PointSize 换算：0.5 * 物理像素高 / tan(fov/2) */
  projScale(): number {
    const h = this.canvas.height || this.height * this.dpr
    return (0.5 * h) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
  }

  render(time: number): void {
    this.post.render(this.scene, this.camera, time)
  }
}
