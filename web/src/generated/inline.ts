/**
 * 开发模式下为空桩；`tools/export.py` 会在打包单文件时覆写本文件，
 * 填入 base64(gzip(...)) 的内联数据，打包后再还原。
 */
export const INLINE: {
  cloudGz?: string
  wasmLoaderGz?: string
  wasmBinaryGz?: string
  gestureModelGz?: string
  musicGz?: string
} = {}
