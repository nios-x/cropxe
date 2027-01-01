import { pingColor } from './Ping'
import { MODES } from './shared/modes'
import type { NetStats, PlayerInfo } from './shared/protocol'
import { ENEMY, FRIEND } from './teamColors'
import { useGame } from './store'

/** Everybody in the match with their connection, while Tab is held. */
export function Scoreboard() {
  const open = useGame((state) => state.board)
  return open ? <Board /> : null
}

function Board() {
  const players = useGame((state) => state.players)
  const you = useGame((state) => state.you)
  const net = useGame((state) => state.net)
  const mode = useGame((state) => state.mode)
  if (!mode) return null

  const team = players[you]?.team
  const stats = new Map(net.map((entry) => [entry.id, entry]))
  const { teams, teamSize } = MODES[mode]
  const sorted = [...players].sort((a, b) => {
    const [x, y] = [stats.get(a.id), stats.get(b.id)]
    return Number(b.team === team) - Number(a.team === team) || (y?.kills ?? 0) - (x?.kills ?? 0) || Number(y?.alive ?? true) - Number(x?.alive ?? true) || a.id - b.id
  })
  const half = Math.ceil(sorted.length / 2)
  const sides = teams > 2
    ? [{ title: 'Players', color: undefined, players: sorted.slice(0, half) }, { title: '', color: undefined, players: sorted.slice(half) }]
    : [
        { title: 'Your team', color: FRIEND, players: sorted.filter((player) => player.team === team) },
        { title: 'Enemies', color: ENEMY, players: sorted.filter((player) => player.team !== team) },
      ]
  return (
    <section aria-label="Players" className="absolute left-1/2 top-1/2 z-10 w-[68rem] max-w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 bg-ink/97 p-5 flat:p-3">
      <div className="grid grid-cols-2 gap-6 flat:gap-4">
        {sides.map(({ title, color, players }, i) => (
          <table key={i} className="w-full table-fixed self-start text-sm flat:text-xs">
            <thead>
              <tr className="text-right text-slate-300 *:pb-1.5 *:font-normal">
                <th className="text-left text-base flat:text-sm" style={{ color }}>{title || '\u00a0'}</th>
                <th className="w-14">Kills</th>
                <th className="w-18 flat:w-14">Ping</th>
                <th className="w-20 flat:w-16">Jitter</th>
                <th className="w-18 pr-2 flat:w-14">Loss</th>
              </tr>
            </thead>
            <tbody>
              {players.map((player) => <Row key={player.id} player={player} stats={stats.get(player.id)} mine={player.id === you} mate={teams > 2 && teamSize > 1 && player.team === team} />)}
            </tbody>
          </table>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-300 flat:mt-1.5">Ping and jitter in milliseconds, loss in percent.</p>
    </section>
  )
}

/** `mate` is for teammates who aren't under a heading of their own. */
function Row({ player: { id, name, bot }, stats, mine, mate }: { player: PlayerInfo; stats: NetStats | undefined; mine: boolean; mate: boolean }) {
  const gone = useGame((state) => state.gone.includes(id))
  const { ping = null, jitter = null, loss = null, kills = 0, alive = true } = stats ?? {}
  const connected = !bot && !gone
  return (
    <tr className={`text-right leading-7 flat:leading-6 ${mine ? 'bg-[#0d4a70] font-semibold' : 'odd:bg-white/5'} ${alive && !gone ? '' : 'text-white/50'}`}>
      <td className="truncate pl-2 text-left" style={{ color: mate && !mine ? FRIEND : undefined }}>{name}{gone ? ' (left)' : !alive && ' (out)'}</td>
      <td>{kills}</td>
      {connected ? (
        <>
          <td style={{ color: ping === null ? undefined : pingColor(ping) }}>{ping ?? '-'}</td>
          <td style={{ color: jitter !== null && jitter > 30 ? '#ffd23d' : undefined }}>{jitter ?? '-'}</td>
          <td className="pr-2" style={{ color: loss !== null && loss > 2 ? '#ff7a6e' : undefined }}>{loss ?? '-'}</td>
        </>
      ) : <td colSpan={3} className="pr-2 text-white/50">{bot ? 'Bot' : ''}</td>}
    </tr>
  )
}
