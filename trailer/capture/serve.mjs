// Serves the game for filming: the same code as `npm run dev`, but on its own port, without hot
// reloading (an edit must not restart a take) and with access to the server code in ../backend.
// /trailer/ is this folder, untouched. Frames come back as POST /frame.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from '../../frontend/node_modules/vite/dist/node/index.js'

const repo = fileURLToPath(new URL('../../', import.meta.url))
export const TRAILER = join(repo, 'trailer')
/** The game to film. Set GAME to a checkout of one commit, so that nobody's edits change it between takes. */
export const GAME = resolve(process.env.GAME ?? repo)
export const PORT = Number(process.env.PORT ?? 5199)
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.wav': 'audio/wav', '.json': 'application/json', '.webp': 'image/webp' }

/** `onPost(name, body)` gets whatever the page sends to /frame?name. */
export async function serve(onPost = () => {}, onGet = null) {
  const stage = {
    name: 'trailer',
    enforce: 'pre',
    // Filming is slower than playing, which the game would answer with fewer pixels
    transform: (code, id) => (id.includes('/AdaptiveResolution.tsx') ? 'export function AdaptiveResolution() { return null }' : null),
    configureServer({ middlewares }) {
      middlewares.use('/frame', (request, response) => {
        const name = decodeURIComponent(request.url.replace(/^\/?\??/, ''))
        if (request.method === 'GET') return void Promise.resolve(onGet?.(name)).then((body) => { response.statusCode = body ? 200 : 404; response.end(body ?? '') })
        const parts = []
        request.on('data', (part) => parts.push(part))
        request.on('end', async () => {
          await onPost(name, Buffer.concat(parts))
          response.end('ok')
        })
      })
      middlewares.use('/trailer', (request, response, next) => {
        const path = normalize(join(TRAILER, decodeURIComponent(request.url.split('?')[0])))
        if (!path.startsWith(TRAILER) || !existsSync(path) || !statSync(path).isFile()) return next()
        response.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream')
        response.setHeader('Cache-Control', 'no-store')
        createReadStream(path).pipe(response)
      })
    },
  }
  const server = await createServer({
    root: join(GAME, 'frontend'),
    configFile: join(GAME, 'frontend/vite.config.ts'),
    cacheDir: join(TRAILER, `.cache/vite-${PORT}`),
    logLevel: 'warn',
    plugins: [stage],
    server: { port: PORT, strictPort: true, hmr: false, watch: null, fs: { allow: [repo, GAME] } },
  })
  await server.listen()
  return server
}
