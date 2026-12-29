import { fileURLToPath } from 'node:url'
import { startServer } from './src/server.ts'

const { port, close } = await startServer({
  port: Number(process.env.PORT ?? 8080),
  wait: Number(process.env.MATCH_WAIT ?? 12) * 1000,
  data: process.env.DATA_FILE ?? fileURLToPath(new URL('data/cropxey.db', import.meta.url)),
})
console.log(`Game server listening on http://localhost:${port}`)

// Hosts ask nicely before they stop a server; this closes the accounts file properly
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    close()
    setTimeout(() => process.exit(), 400)
  })
}
