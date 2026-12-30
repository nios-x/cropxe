import { fileURLToPath } from 'node:url'
import { Backup } from './src/backup.ts'
import { startServer } from './src/server.ts'

const data = process.env.DATA_FILE ?? fileURLToPath(new URL('data/cropxey.db', import.meta.url))
// With these two set, accounts survive on hosts without a disk of their own
const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
const backup = SUPABASE_URL && SUPABASE_SECRET_KEY ? new Backup(SUPABASE_URL, SUPABASE_SECRET_KEY, data) : null
await backup?.restore()

const { port, accounts, close } = await startServer({
  port: Number(process.env.PORT ?? 8080),
  wait: Number(process.env.MATCH_WAIT ?? 12) * 1000,
  data,
})
const saveAccounts = backup?.watch(accounts)
console.log(`Game server listening on http://localhost:${port}`)

// Hosts ask nicely before they stop a server; this closes the accounts file properly
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    await saveAccounts?.()
    close()
    setTimeout(() => process.exit(), 400)
  })
}
