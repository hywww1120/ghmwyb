/**
 * 自建后期链（不用 EffectComposer）：
 *   scene → rtScene(linear, HalfFloat) → 亮部提取 → 两级高斯模糊 → 合成 + ACES + sRGB + 暗角 + 抖动
 * 自己写 OETF 的原因：three 的 EffectComposer/OutputPass 组合在本版本会把 sRGB 编码做两遍，
 * 黑底会被抬成 #101826 的灰雾，暗部全糊。这里全程线性，只在合成 pass 里编码一次。
 */
import * as THREE from 'three'
import { POST } from './config'

const QUAD_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const BRIGHT_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D tSrc;
uniform float uThreshold;
uniform float uSoft;
out vec4 fragColor;
void main() {
  vec3 c = texture(tSrc, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float k = smoothstep(uThreshold, uThreshold + uSoft, l);
  fragColor = vec4(c * k, 1.0);
}
`

const BLUR_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uDir;
out vec4 fragColor;
void main() {
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  for (int i = -5; i <= 5; i++) {
    float fi = float(i);
    float w = exp(-(fi * fi) / 14.0);
    sum += texture(tSrc, vUv + uDir * fi).rgb * w;
    wsum += w;
  }
  fragColor = vec4(sum / wsum, 1.0);
}
`

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tWide;
uniform float uStrength;
uniform float uWide;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;
out vec4 fragColor;

vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 toSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 scene = texture(tScene, vUv).rgb;
  vec3 bloom = texture(tBloom, vUv).rgb * uStrength + texture(tWide, vUv).rgb * uStrength * uWide;
  vec3 c = (scene + bloom) * uExposure;
  c = aces(c);
  c = toSrgb(c);

  // 暗角：把注意力收到中心
  vec2 d = vUv - 0.5;
  float vig = 1.0 - uVignette * smoothstep(0.25, 0.85, length(d) * 1.35);
  c *= vig;

  // 极轻的胶片颗粒，消除大面积渐变的色带
  float g = (hash(vUv * vec2(1920.0, 1080.0) + uTime) - 0.5) * uGrain;
  c += g;

  fragColor = vec4(c, 1.0);
}
`

function makeQuad(material: THREE.RawShaderMaterial): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(2, 2)
  const mesh = new THREE.Mesh(geo, material)
  mesh.frustumCulled = false
  return mesh
}

function fullscreenMaterial(frag: string, uniforms: Record<string, THREE.IUniform>): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: QUAD_VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
  })
}

export class PostChain {
  private renderer: THREE.WebGLRenderer
  private rtScene: THREE.WebGLRenderTarget
  private rtBright: THREE.WebGLRenderTarget
  private rtBlurA: THREE.WebGLRenderTarget
  private rtBlurB: THREE.WebGLRenderTarget
  private rtWideA: THREE.WebGLRenderTarget
  private rtWideB: THREE.WebGLRenderTarget

  private brightMat: THREE.RawShaderMaterial
  private blurMat: THREE.RawShaderMaterial
  private compositeMat: THREE.RawShaderMaterial

  private quadScene = new THREE.Scene()
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private quad: THREE.Mesh

  private width = 1
  private height = 1
  exposure = POST.exposure
  bloomStrength = POST.bloomStrength
  bloomThreshold = POST.bloomThreshold
  vignette = 0.42
  grain = 0.012

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer
    const opts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
      depthBuffer: true,
      stencilBuffer: false,
    }
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: true })
    this.rtBright = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false })
    this.rtBlurA = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false })
    this.rtBlurB = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false })
    this.rtWideA = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false })
    this.rtWideB = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false })

    this.brightMat = fullscreenMaterial(BRIGHT_FRAG, {
      tSrc: { value: null },
      uThreshold: { value: POST.bloomThreshold },
      uSoft: { value: 0.35 },
    })
    this.blurMat = fullscreenMaterial(BLUR_FRAG, {
      tSrc: { value: null },
      uDir: { value: new THREE.Vector2() },
    })
    this.compositeMat = fullscreenMaterial(COMPOSITE_FRAG, {
      tScene: { value: null },
      tBloom: { value: null },
      tWide: { value: null },
      uStrength: { value: POST.bloomStrength },
      uWide: { value: 0.55 },
      uExposure: { value: POST.exposure },
      uVignette: { value: 0.42 },
      uGrain: { value: 0.012 },
      uTime: { value: 0 },
    })

    this.quad = makeQuad(this.compositeMat)
    this.quadScene.add(this.quad)
  }

  setSize(w: number, h: number, dpr: number): void {
    const pw = Math.max(2, Math.floor(w * dpr))
    const ph = Math.max(2, Math.floor(h * dpr))
    this.width = pw
    this.height = ph
    this.rtScene.setSize(pw, ph)
    const hw = Math.max(2, Math.floor(pw / 2))
    const hh = Math.max(2, Math.floor(ph / 2))
    this.rtBright.setSize(hw, hh)
    this.rtBlurA.setSize(hw, hh)
    this.rtBlurB.setSize(hw, hh)
    const qw = Math.max(2, Math.floor(pw / 4))
    const qh = Math.max(2, Math.floor(ph / 4))
    this.rtWideA.setSize(qw, qh)
    this.rtWideB.setSize(qw, qh)
  }

  private drawPass(
    material: THREE.RawShaderMaterial,
    target: THREE.WebGLRenderTarget | null,
  ): void {
    this.quad.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.clear(true, false, false)
    this.renderer.render(this.quadScene, this.quadCam)
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    // 1. 场景 → 线性 HDR
    this.renderer.setRenderTarget(this.rtScene)
    this.renderer.clear(true, true, true)
    this.renderer.render(scene, camera)

    // 2. 亮部
    this.brightMat.uniforms.tSrc.value = this.rtScene.texture
    this.brightMat.uniforms.uThreshold.value = this.bloomThreshold
    this.drawPass(this.brightMat, this.rtBright)

    // 3. 半分辨率两趟高斯
    this.blurMat.uniforms.tSrc.value = this.rtBright.texture
    this.blurMat.uniforms.uDir.value.set(1 / (this.rtBright.width * 1.0), 0)
    this.drawPass(this.blurMat, this.rtBlurA)

    this.blurMat.uniforms.tSrc.value = this.rtBlurA.texture
    this.blurMat.uniforms.uDir.value.set(0, 1 / (this.rtBlurA.height * 1.0))
    this.drawPass(this.blurMat, this.rtBlurB)

    // 4. 四分之一分辨率的宽光晕
    this.blurMat.uniforms.tSrc.value = this.rtBlurB.texture
    this.blurMat.uniforms.uDir.value.set(2 / this.rtBlurB.width, 0)
    this.drawPass(this.blurMat, this.rtWideA)

    this.blurMat.uniforms.tSrc.value = this.rtWideA.texture
    this.blurMat.uniforms.uDir.value.set(0, 2 / this.rtWideA.height)
    this.drawPass(this.blurMat, this.rtWideB)

    // 5. 合成到画布（唯一一次 sRGB 编码）
    const u = this.compositeMat.uniforms
    u.tScene.value = this.rtScene.texture
    u.tBloom.value = this.rtBlurB.texture
    u.tWide.value = this.rtWideB.texture
    u.uStrength.value = this.bloomStrength
    u.uExposure.value = this.exposure
    u.uVignette.value = this.vignette
    u.uGrain.value = this.grain
    u.uTime.value = time
    this.drawPass(this.compositeMat, null)
  }

  dispose(): void {
    ;[this.rtScene, this.rtBright, this.rtBlurA, this.rtBlurB, this.rtWideA, this.rtWideB].forEach((rt) =>
      rt.dispose(),
    )
    this.brightMat.dispose()
    this.blurMat.dispose()
    this.compositeMat.dispose()
  }
}
