import { fileURLToPath } from 'node:url'
import { Backup } from './src/backup.ts'
import { startServer } from './src/server.ts'

// With the first two set, accounts survive on hosts without a disk of their own
const { SUPABASE_URL, SUPABASE_SECRET_KEY, MAIN_SERVER, PUBLIC_URL, RENDER_EXTERNAL_URL } = process.env

const { port, retire, close } = await startServer({
  port: Number(process.env.PORT ?? 8080),
  wait: Number(process.env.MATCH_WAIT ?? 12) * 1000,
  data: process.env.DATA_FILE ?? fileURLToPath(new URL('data/cropxey.db', import.meta.url)),
  duty: {
    store: SUPABASE_URL && SUPABASE_SECRET_KEY ? new Backup(SUPABASE_URL, SUPABASE_SECRET_KEY) : null,
    here: PUBLIC_URL ?? RENDER_EXTERNAL_URL,
    main: MAIN_SERVER,
  },
})
console.log(`Game server listening on http://localhost:${port}`)

// Hosts ask nicely before they stop a server; this saves the accounts and closes their file properly
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await retire()
    close()
    setTimeout(() => process.exit(), 400)
  })
}
