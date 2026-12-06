import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ mode }) => ({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5273,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: mode === 'single' ? 1024 * 1024 * 128 : 4096,
    chunkSizeWarningLimit: 200000,
  },
  plugins: mode === 'single' ? [viteSingleFile({ removeViteModuleLoader: true })] : [],
}))
