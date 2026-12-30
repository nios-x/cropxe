import { existsSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import express, { Router } from 'express'

const DIST = fileURLToPath(new URL('../../frontend/dist', import.meta.url))
const TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.glb': 'model/gltf-binary' }

/** Serves the built game, if there is one. */
export function website() {
  const router = Router()
  if (!existsSync(DIST)) return router

  // The build leaves compressed copies of its large files
  const assets = join(DIST, 'assets')
  const compressed = new Set(existsSync(assets) ? readdirSync(assets).filter((name) => name.endsWith('.br')).map((name) => `/assets/${name}`) : [])
  router.use((request, response, next) => {
    if (compressed.has(`${request.path}.br`)) {
      response.vary('Accept-Encoding')
      if (request.acceptsEncodings('br')) {
        response.set({ 'Content-Encoding': 'br', 'Content-Type': TYPES[extname(request.path)] })
        request.url = `${request.path}.br`
      }
    }
    next()
  })
  // The names of these files change with their contents, so nobody ever has to ask for them again
  router.use('/assets', express.static(assets, { immutable: true, maxAge: '1y', fallthrough: false }))
  router.use(express.static(DIST))
  return router
}
