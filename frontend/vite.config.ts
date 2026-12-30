import react from '@vitejs/plugin-react'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import tailwindcss from '@tailwindcss/vite'

/** Puts a compressed copy next to every large file that shrinks well. The game server sends those. */
const compress = (): Plugin => ({
  name: 'compress',
  apply: 'build',
  closeBundle() {
    const assets = join(import.meta.dirname, 'dist/assets')
    for (const name of readdirSync(assets).filter((name) => /\.(js|css|glb)$/.test(name))) {
      const params = { [constants.BROTLI_PARAM_QUALITY]: name.endsWith('.glb') ? 9 : 11 }
      writeFileSync(join(assets, `${name}.br`), brotliCompressSync(readFileSync(join(assets, name)), { params }))
    }
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), compress()],
  server: {
    // The game server in ../backend
    proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } },
  },
})
