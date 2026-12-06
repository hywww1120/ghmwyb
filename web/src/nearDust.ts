/**
 * 近景尘埃层：一片始终包住镜头的点云，用 mod 在相机周围无限循环，
 * 制造「一直穿行在尘埃里」的视差感——这是沉浸感最廉价也最有效的一层。
 */
import * as THREE from 'three'
import { PARTICLES } from './config'

const VERT = /* glsl */ `
precision highp float;

in vec3 position;
in vec3 aSeed;

uniform mat4 uViewMatrix;
uniform mat4 uProjMatrix;
uniform vec3 uCamPos;
uniform vec3 uBox;
uniform float uTime;
uniform float uSize;
uniform float uRefDist;
uniform float uBright;
uniform float uAlpha;
uniform vec3 uColor;

out vec3 vColor;
out float vAlpha;

void main() {
  // 相机局部盒子内的种子位置 + 缓慢漂移，再按 mod 循环到相机周围
  vec3 q = aSeed * uBox;
  q += vec3(uTime * 0.34, uTime * 0.09 + sin(uTime * 0.23 + aSeed.x * 6.0) * 0.6, -uTime * 0.21);
  q = mod(q + uBox * 0.5, uBox) - uBox * 0.5;

  vec3 world = uCamPos + q;
  vec4 mv = uViewMatrix * vec4(world, 1.0);
  float depth = max(-mv.z, 0.05);
  gl_Position = uProjMatrix * mv;

  // 按「到相机的球面距离」淡出（而不是盒子归一化）：扁盒子会让竖直方向穿行路径
  // 比水平方向短，亮度偏高；球面淡出后任意方位的可见厚度一致，360° 均匀。
  // 半径取盒子的最短半边（uBox.y/2），保证淡出球完整落在循环盒内，边缘不出现"跳点"。
  float rad = length(q) / (0.5 * min(min(uBox.x, uBox.y), uBox.z));
  float edge = 1.0 - smoothstep(0.62, 1.0, rad);
  // 太近的颗粒过度放大也很脏，压一下
  float near = smoothstep(0.35, 2.2, depth);
  float px = uSize * clamp(uRefDist / depth, 0.55, 2.4);

  gl_PointSize = clamp(px, 1.0, 26.0);

  float twinkle = 0.55 + 0.45 * sin(uTime * 1.9 + aSeed.y * 61.0);
  vAlpha = uAlpha * uBright * edge * near * twinkle;
  vColor = uColor;
}
`

const FRAG = /* glsl */ `
precision highp float;

in vec3 vColor;
in float vAlpha;
out vec4 fragColor;

void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float d2 = dot(pc, pc);
  if (d2 > 0.25) discard;
  float fall = 1.0 - d2 * 4.0;
  float a = pow(fall, 2.0) * vAlpha;
  if (a < 0.002) discard;
  fragColor = vec4(vColor, a);
}
`

export interface NearDustParams {
  time: number
  camPos: THREE.Vector3
  view: THREE.Matrix4
  proj: THREE.Matrix4
  intensity: number
  focusDist: number
  /** 0 = 只有尘埃态浓厚，1 = 成形后保留薄雾 */
  ambient: number
}

export class NearDust {
  readonly points: THREE.Points
  readonly uniforms: Record<string, THREE.IUniform> = {
    uViewMatrix: { value: new THREE.Matrix4() },
    uProjMatrix: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(...PARTICLES.nearDust.box) },
    uTime: { value: 0 },
    uSize: { value: PARTICLES.nearDust.size },
    uRefDist: { value: 20 },
    uBright: { value: PARTICLES.nearDust.brightness },
    uAlpha: { value: 1 },
    uColor: { value: new THREE.Color(...PARTICLES.nearDust.color) },
  }

  constructor(count = PARTICLES.nearDust.count) {
    const seeds = new Float32Array(count * 3)
    let s = 0x9e3779b9
    const rnd = (): number => {
      s ^= s << 13
      s ^= s >>> 17
      s ^= s << 5
      s >>>= 0
      return s / 0xffffffff
    }
    for (let i = 0; i < count * 3; i++) seeds[i] = rnd()

    const geo = new THREE.BufferGeometry()
    // position 只用长度占位，真正位置在着色器里由 aSeed 生成
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)

    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.uniforms,
    })

    this.points = new THREE.Points(geo, material)
    this.points.frustumCulled = false
    this.points.renderOrder = -1
  }

  update(p: NearDustParams): void {
    const u = this.uniforms
    ;(u.uViewMatrix.value as THREE.Matrix4).copy(p.view)
    ;(u.uProjMatrix.value as THREE.Matrix4).copy(p.proj)
    ;(u.uCamPos.value as THREE.Vector3).copy(p.camPos)
    u.uTime.value = p.time
    u.uRefDist.value = p.focusDist
    u.uAlpha.value = p.intensity * (1.0 - 0.55 * p.ambient)
  }
}
