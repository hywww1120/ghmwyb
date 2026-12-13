import * as THREE from 'three'
import type { CloudData } from './cloud'
import { PARTICLES } from './config'

export interface FrameParams {
  /** 演出时间（秒，可被暂停/重播重置） */
  time: number
  /** 0 → 源模型，1 → 目标模型（逐粒子错峰） */
  morph: number
  /** 0 → 尘埃浮游，1 → 完全聚合成形体 */
  assemble: number
  src: number
  dst: number
  tint: THREE.Color
  dustColor: THREE.Color
  /**
   * 尘埃球的球心：传相机世界坐标。球心贴住相机时，任意视线方向穿过尘埃球的
   * 路径长度都是 2R，而屏幕覆盖 ∝ ∫n(r)dr，与方向无关 → 360° 均匀光晕。
   */
  dustOrigin: THREE.Vector3
  /** 相机到主体距离，用于景深与点径 */
  focusDist: number
  /** 点径换算系数：0.5 * 画布高 * dpr / tan(fov/2) */
  projScale: number
  intensity: number
  /** 全局点径倍率（调试/投影尺度校准用） */
  sizeMul: number
  /** 手在世界空间的位置（米）：粒子在它附近被推开、沿手速拖出尾迹 */
  handPos: THREE.Vector3
  /** 手的瞬时速度（米/秒） */
  handVel: THREE.Vector3
  /** 手在场强度 0..1（平滑；没检测到手 → 0） */
  handPresence: number
}

const VERT = /* glsl */ `
precision highp float;

uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;

uniform float uTime;
uniform float uMorph;
uniform float uAssemble;
uniform int uSrc;
uniform int uDst;
uniform vec3 uBMin;
uniform vec3 uBSize;
uniform vec3 uDustCenter;
uniform vec3 uDustOrigin;
uniform float uDustRadius;
uniform float uDustRoot;
uniform float uDustFlow;
uniform vec3 uDustColor;
uniform float uBurst;
uniform float uSizeBase;
uniform float uSizeDust;
uniform float uProjScale;
uniform float uRefDist;
uniform float uFocusDist;
uniform float uAperture;
uniform float uFogDensity;
uniform float uIntensity;
uniform float uDustBright;
uniform vec3 uTint;
// 手在场：圆心/速度/影响半径/推离量/拖尾系数/在场强度/提亮
uniform vec3 uHandPos;
uniform vec3 uHandVel;
uniform float uHandRadius;
uniform float uHandPush;
uniform float uHandTrail;
uniform float uHandPresence;
uniform float uHandGlow;

in vec3 position;
in vec3 aPos1;
in vec3 aPos2;
in vec3 aCol0;
in vec3 aCol1;
in vec3 aCol2;
in float aShade0;
in float aShade1;
in float aShade2;

out vec3 vColor;
out float vAlpha;

// ---- 稳定整数哈希 ----
// 原先用 fract(sin(n*big))：float32 下 sin 的大参数会丢精度，实测 40 万 id 只有约 1.4 万个
// 不同取值 → 大量粒子叠在同一点，产生固定亮斑/短划。换成 32 位整数混合，分布实测均匀。
uint hashU(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}

float rnd01(uint id, uint seed) {
  return float(hashU(id + seed) & 0x00ffffffu) / 16777216.0;
}

void main() {
  uint uid = uint(gl_VertexID) + 1u;
  float r1 = rnd01(uid, 0x9e3779b1u);
  float r2 = rnd01(uid, 0x85ebca6bu);
  float r3 = rnd01(uid, 0xc2b2ae35u);
  float r4 = rnd01(uid, 0x27d4eb2fu);

  vec3 p0 = uBMin + position * uBSize;
  vec3 p1 = uBMin + aPos1 * uBSize;
  vec3 p2 = uBMin + aPos2 * uBSize;

  vec3 posA = uSrc == 1 ? p1 : (uSrc == 2 ? p2 : p0);
  vec3 posB = uDst == 1 ? p1 : (uDst == 2 ? p2 : p0);
  vec3 colA = uSrc == 1 ? aCol1 : (uSrc == 2 ? aCol2 : aCol0);
  vec3 colB = uDst == 1 ? aCol1 : (uDst == 2 ? aCol2 : aCol0);
  float shA = uSrc == 1 ? aShade1 : (uSrc == 2 ? aShade2 : aShade0);
  float shB = uDst == 1 ? aShade1 : (uDst == 2 ? aShade2 : aShade0);

  // ---- 模型之间的形变：逐粒子错峰 ----
  float morphDelay = r1 * 0.42;
  float m = clamp((uMorph - morphDelay) / (1.0 - 0.42), 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);

  vec3 modelPos = mix(posA, posB, m);
  vec3 modelCol = mix(colA, colB, m);
  float modelShade = mix(shA, shB, m);

  // 过渡时沿球面炸开一点，消解"整体平移"的机械感
  vec3 outward = normalize(modelPos - uDustCenter + vec3(1e-3));
  // 球面均匀采样（cosθ 与方位角各自均匀；直接归一化立方体采样会在 8 个对角方向堆积）
  float cosT = r2 * 2.0 - 1.0;
  float sinT = sqrt(max(0.0, 1.0 - cosT * cosT));
  float phi = r3 * 6.2831853;
  vec3 rndDir = vec3(sinT * cos(phi), cosT, sinT * sin(phi));
  vec3 burstDir = normalize(mix(outward, rndDir, 0.55));
  modelPos += burstDir * sin(m * 3.14159265) * uBurst * (0.35 + 0.65 * r3);

  // 聚合完成后仍留一点呼吸，避免"死掉"
  float br = uTime * 0.9 + r2 * 30.0;
  modelPos += vec3(sin(br), cos(br * 0.83), sin(br * 0.71)) * 0.05;

  // ---- 尘埃态：球心贴住相机 + 体积均匀分布 + 缓慢漂移 ----
  // 球心贴住相机（uDustOrigin = 相机世界坐标）时，每条视线穿过球体的路径都是 2R，
  // 屏幕覆盖 ∝ ∫n(r)dr 与方位无关 → 光晕在 360° 上均匀，不再「一侧亮一侧空」。
  float rr = uDustRadius * pow(r1, uDustRoot);
  vec3 dir = rndDir;
  float ph = r4 * 6.2831;
  vec3 dustPos = uDustOrigin + dir * rr;
  dustPos += vec3(
    sin(uTime * 0.21 + ph),
    sin(uTime * 0.13 + ph * 1.7) * 0.8,
    cos(uTime * 0.17 + ph * 1.3)
  ) * uDustFlow * (0.5 + rr / uDustRadius);

  // ---- 尘埃 ↔ 形体 ----
  float asDelay = r2 * 0.32;
  float a = clamp((uAssemble - asDelay) / (1.0 - 0.32), 0.0, 1.0);
  a = a * a * (3.0 - 2.0 * a);

  vec3 pos = mix(dustPos, modelPos, a);

  // ---- 手在场：附近粒子被推开，并顺手速拖出一点尾迹 ----
  // 衰减用 smoothstep 的平方（中心 1 → 边缘 0，边界没有硬折线）
  float handFall = 0.0;
  if (uHandPresence > 0.001) {
    vec3 handD = pos - uHandPos;
    float handDist = length(handD);
    handFall = 1.0 - smoothstep(uHandRadius * 0.12, uHandRadius, handDist);
    handFall *= handFall;
    float hp = uHandPresence * handFall;
    pos += normalize(handD + vec3(1e-4)) * (uHandPush * hp);
    // 尾迹：越靠中心、越大颗粒，拖得越远（静态手不会拖，只有移动时明显）
    pos += uHandVel * (uHandTrail * hp * (0.35 + 0.65 * r2));
  }

  // ---- 颜色 ----
  vec3 dustCol = uDustColor * (0.72 + 0.5 * r3);
  vec3 col = mix(dustCol, modelCol * modelShade * 1.35, a);
  col *= mix(vec3(1.0), uTint, a);
  col *= 1.0 + uHandGlow * handFall * uHandPresence;

  // ---- 点径 / 景深 ----
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float depth = max(-mv.z, 0.05);

  float sizeM = mix(uSizeDust * (0.55 + 0.9 * r3), uSizeBase, a);
  // sizeM 现在是「参考距离处的像素直径」，按实际深度等比缩放：任何取景下点云密度观感一致
  float px = sizeM * (uRefDist / depth);

  float coc = clamp(abs(depth - uFocusDist) / max(uFocusDist, 1.0) * uAperture, 0.0, 1.0);
  px *= 1.0 + coc * 2.2;
  // 手附近的颗粒略微放大：让「拨开」在静态一帧里也看得见
  px *= 1.0 + 0.45 * handFall * uHandPresence;

  gl_PointSize = clamp(px, 1.0, 48.0);

  float fog = exp(-uFogDensity * depth);
  float nearFade = smoothstep(1.5, 11.0, depth);
  float twinkle = 0.72 + 0.28 * sin(uTime * 2.1 + r4 * 40.0);

  vAlpha = mix(uDustBright, 1.0, a) * fog * nearFade * (1.0 - coc * 0.45) * twinkle;
  vColor = col * uIntensity;
  gl_Position = projectionMatrix * mv;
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
  if (a < 0.003) discard;
  fragColor = vec4(vColor * a, a);
}
`

export class ParticleField {
  readonly points: THREE.Points
  readonly uniforms: Record<string, THREE.IUniform>
  private material: THREE.RawShaderMaterial
  private count: number

  constructor(data: CloudData) {
    this.count = data.count

    const geo = new THREE.BufferGeometry()
    const norm = true
    geo.setAttribute('position', new THREE.BufferAttribute(data.pos[0], 3, norm))
    geo.setAttribute('aPos1', new THREE.BufferAttribute(data.pos[1], 3, norm))
    geo.setAttribute('aPos2', new THREE.BufferAttribute(data.pos[2], 3, norm))
    for (let i = 0; i < 3; i++) {
      geo.setAttribute(`aCol${i}`, new THREE.BufferAttribute(data.col[i], 3, norm))
      geo.setAttribute(
        `aShade${i}`,
        new THREE.BufferAttribute(data.shade[i], 1, norm),
      )
    }

    const dustCenter = new THREE.Vector3(
      data.boundsMin[0] + data.boundsSize[0] / 2,
      data.boundsMin[1] + data.boundsSize[1] / 2,
      data.boundsMin[2] + data.boundsSize[2] / 2,
    )

    this.uniforms = {
      uTime: { value: 0 },
      uMorph: { value: 0 },
      uAssemble: { value: 0 },
      uSrc: { value: 0 },
      uDst: { value: 0 },
      uBMin: { value: new THREE.Vector3(...data.boundsMin) },
      uBSize: { value: new THREE.Vector3(...data.boundsSize) },
      uDustCenter: { value: dustCenter },
      /** 尘埃球球心：main 每帧写成相机世界坐标（贴住镜头 ⇒ 360° 均匀） */
      uDustOrigin: { value: dustCenter.clone() },
      uDustRadius: { value: PARTICLES.dustRadius },
      uDustRoot: { value: PARTICLES.dustRadialPow },
      uDustFlow: { value: PARTICLES.dustFlow },
      uDustColor: { value: new THREE.Color(...PARTICLES.dustColor) },
      uBurst: { value: PARTICLES.burst.intact },
      uSizeBase: { value: PARTICLES.sizePx.intact },
      uSizeDust: { value: PARTICLES.dustPx },
      uProjScale: { value: 1000 },
      uRefDist: { value: 40 },
      uFocusDist: { value: 40 },
      uAperture: { value: PARTICLES.aperture },
      uFogDensity: { value: PARTICLES.fogDensity },
      uIntensity: { value: PARTICLES.intensity },
      uDustBright: { value: PARTICLES.dustBright },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uHandPos: { value: new THREE.Vector3() },
      uHandVel: { value: new THREE.Vector3() },
      uHandRadius: { value: PARTICLES.hand.radius },
      uHandPush: { value: PARTICLES.hand.push },
      uHandTrail: { value: PARTICLES.hand.trail },
      uHandPresence: { value: 0 },
      uHandGlow: { value: PARTICLES.hand.glow },
    }

    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    this.points = new THREE.Points(geo, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = 1
  }

  update(p: FrameParams): void {
    const u = this.uniforms
    u.uTime.value = p.time
    u.uMorph.value = p.morph
    u.uAssemble.value = p.assemble
    u.uSrc.value = p.src
    u.uDst.value = p.dst
    u.uFocusDist.value = p.focusDist
    ;(u.uDustOrigin.value as THREE.Vector3).copy(p.dustOrigin)
    u.uDustRoot.value = PARTICLES.dustRadialPow
    u.uProjScale.value = p.projScale
    u.uIntensity.value = p.intensity
    ;(u.uTint.value as THREE.Color).copy(p.tint)
    ;(u.uDustColor.value as THREE.Color).copy(p.dustColor)
    u.uRefDist.value = p.focusDist
    u.uSizeBase.value = PARTICLES.sizePx[this.stateName(p.dst)] * p.sizeMul
    u.uSizeDust.value = PARTICLES.dustPx * PARTICLES.dustSizeMul * p.sizeMul
    u.uBurst.value = PARTICLES.burst[this.stateName(p.dst)] * (0.55 + 0.45 * Math.min(1, p.morph * 2))
    ;(u.uHandPos.value as THREE.Vector3).copy(p.handPos)
    ;(u.uHandVel.value as THREE.Vector3).copy(p.handVel)
    u.uHandPresence.value = p.handPresence
    u.uHandRadius.value = PARTICLES.hand.radius
    u.uHandPush.value = PARTICLES.hand.push
    u.uHandTrail.value = PARTICLES.hand.trail
    u.uHandGlow.value = PARTICLES.hand.glow
  }

  private stateName(i: number): 'intact' | 'damaged' | 'ruins' {
    return i === 1 ? 'damaged' : i === 2 ? 'ruins' : 'intact'
  }

  dispose(): void {
    this.points.geometry.dispose()
    this.material.dispose()
  }
}
