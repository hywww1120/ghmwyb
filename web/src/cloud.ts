/** 点云二进制解析：与 tools/pipeline.py 的 bake() 布局严格对应。 */

export interface ModelMeta {
  bboxMin: [number, number, number]
  bboxMax: [number, number, number]
  bboxSize: [number, number, number]
  center: [number, number, number]
}

export interface CloudData {
  count: number
  boundsMin: [number, number, number]
  boundsSize: [number, number, number]
  models: ModelMeta[]
  pos: Uint16Array[]
  col: Uint8Array[]
  shade: Uint8Array[]
}

const MAGIC = 0x31504847 // 'GHP1' little endian

function readVec6(dv: DataView, off: number): [number, number, number, number, number, number] {
  return [0, 1, 2, 3, 4, 5].map((i) => dv.getFloat32(off + i * 4, true)) as [
    number, number, number, number, number, number,
  ]
}

export function parseCloud(buf: ArrayBuffer): CloudData {
  const dv = new DataView(buf)
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('cloud.bin: bad magic')
  const version = dv.getUint32(4, true)
  if (version !== 1) throw new Error(`cloud.bin: unsupported version ${version}`)
  const count = dv.getUint32(8, true)
  const b = readVec6(dv, 12)

  let off = 12 + 24
  const models: ModelMeta[] = []
  for (let i = 0; i < 3; i++) {
    const m = readVec6(dv, off)
    off += 24
    models.push({
      bboxMin: [m[0], m[1], m[2]],
      bboxSize: [m[3], m[4], m[5]],
      bboxMax: [m[0] + m[3], m[1] + m[4], m[2] + m[5]],
      center: [m[0] + m[3] / 2, m[1] + m[4] / 2, m[2] + m[5] / 2],
    })
  }

  const posBytes = count * 3 * 2
  const colBytes = count * 3
  const shadeBytes = count

  if (off % 2 !== 0) off += 1

  const pos: Uint16Array[] = []
  for (let i = 0; i < 3; i++) {
    pos.push(new Uint16Array(buf, off, count * 3))
    off += posBytes
  }
  const col: Uint8Array[] = []
  for (let i = 0; i < 3; i++) {
    col.push(new Uint8Array(buf, off, count * 3))
    off += colBytes
  }
  const shade: Uint8Array[] = []
  for (let i = 0; i < 3; i++) {
    shade.push(new Uint8Array(buf, off, count))
    off += shadeBytes
  }

  const expected = off
  if (expected > buf.byteLength) {
    throw new Error(`cloud.bin: truncated (need ${expected}, have ${buf.byteLength})`)
  }

  return {
    count,
    boundsMin: [b[0], b[1], b[2]],
    boundsSize: [b[3], b[4], b[5]],
    models,
    pos,
    col,
    shade,
  }
}
