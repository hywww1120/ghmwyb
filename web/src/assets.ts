/**
 * 资源加载：开发模式从 public/ 取文件；单文件模式从内联 base64 解码。
 * 单文件导出时 tools/export.py 会覆写 src/generated/inline.ts。
 */
import { INLINE } from './generated/inline'

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
  return await new Response(stream).arrayBuffer()
}

async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`加载失败 ${url} (${res.status})`)
  return res
}

/** cloud.bin 原始（未压缩）字节 */
export async function loadCloudBuffer(): Promise<ArrayBuffer> {
  if (INLINE.cloudGz) return gunzip(b64ToBytes(INLINE.cloudGz).buffer as ArrayBuffer)
  return (await fetchOk('data/cloud.bin')).arrayBuffer()
}

/** 背景音乐原始字节（m4a，交给 WebAudio decodeAudioData） */
export async function loadMusicBuffer(): Promise<ArrayBuffer> {
  if (INLINE.musicGz) return gunzip(b64ToBytes(INLINE.musicGz).buffer as ArrayBuffer)
  return (await fetchOk('audio/bgm.m4a')).arrayBuffer()
}

export interface GestureAssets {
  wasmLoaderUrl: string
  wasmBinaryUrl: string
  modelBuffer: Uint8Array
}

function toUrl(bytes: Uint8Array, type: string): string {
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return URL.createObjectURL(new Blob([ab], { type }))
}

export async function loadGestureAssets(): Promise<GestureAssets> {
  if (INLINE.wasmLoaderGz && INLINE.wasmBinaryGz && INLINE.gestureModelGz) {
    const loaderJs = new Uint8Array(
      await gunzip(b64ToBytes(INLINE.wasmLoaderGz).buffer as ArrayBuffer),
    )
    const wasm = new Uint8Array(
      await gunzip(b64ToBytes(INLINE.wasmBinaryGz).buffer as ArrayBuffer),
    )
    const model = new Uint8Array(
      await gunzip(b64ToBytes(INLINE.gestureModelGz).buffer as ArrayBuffer),
    )
    return {
      wasmLoaderUrl: toUrl(loaderJs, 'text/javascript'),
      wasmBinaryUrl: toUrl(wasm, 'application/wasm'),
      modelBuffer: model,
    }
  }

  const [loaderRes, modelRes] = await Promise.all([
    fetchOk('mediapipe/vision_wasm_internal.js'),
    fetchOk('mediapipe/gesture_recognizer.task'),
  ])
  const loaderType = loaderRes.headers.get('content-type') ?? ''
  if (!/javascript|ecmascript/i.test(loaderType)) {
    throw new Error('手势 wasm 加载器缺失（dev 服务器回退成了 HTML）')
  }
  const loaderJs = new Uint8Array(await loaderRes.arrayBuffer())
  const modelBuffer = new Uint8Array(await modelRes.arrayBuffer())
  return {
    wasmLoaderUrl: toUrl(loaderJs, 'text/javascript'),
    wasmBinaryUrl: new URL('mediapipe/vision_wasm_internal.wasm', location.href).href,
    modelBuffer,
  }
}
