import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  publicDir: false,
  build: { assetsInlineLimit: 0 },
  server: { fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] } },
})
