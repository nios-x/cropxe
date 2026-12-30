import { useEffect } from 'react'
import { online } from './online'
import { RankBadge } from './Rank'
import { rankOf } from './shared/ranks'
import type { Leader } from './shared/protocol'
import { useGame } from './store'

const REFRESH = 10_000 // ms
const MEDALS = ['#ffd23d', '#d5dde8', '#e0965a']

/** Everybody's rank, best first, with your own place at the bottom if you are further down. */
export function Leaderboard() {
  const board = useGame((state) => state.leaderboard)
  const connected = useGame((state) => state.online)

  useEffect(() => {
    if (!connected) return
    online.loadLeaderboard()
    const timer = setInterval(() => online.loadLeaderboard(), REFRESH)
    return () => clearInterval(timer)
  }, [connected])

  const you = board?.you
  return (
    <section aria-label="Leaderboard" className="pointer-events-auto absolute inset-y-2 right-3 z-10 flex w-[36rem] max-w-[calc(100%-1.5rem)] flex-col bg-ink/95 p-5 max-sm:p-3 roomy:right-6 roomy:bottom-auto roomy:max-h-[calc(100%-1rem)]">
      <h2 className="mb-3 text-2xl">Leaderboard</h2>
      {!board ? <p role="status">{connected ? 'Loading' : 'The leaderboard needs a connection to the game server.'}</p> : board.leaders.length === 0 ? (
        <p>Nobody has finished a match yet. Win a ranked one to take first place.</p>
      ) : (
        <>
          <div className="min-h-0 overflow-y-auto">
            <table className="w-full border-separate border-spacing-y-0.5 text-left tabular-nums">
              <thead className="sticky top-0 bg-ink text-sm text-slate-300">
                <tr>
                  <th className="w-10 pb-1 pl-2 font-normal">#</th>
                  <th className="pb-1 font-normal">Player</th>
                  <th className="pb-1 font-normal">Rank</th>
                  <th className="pb-1 pl-4 text-right font-normal max-sm:hidden">Wins</th>
                  <th className="pb-1 pl-4 pr-2 text-right font-normal">Kills</th>
                </tr>
              </thead>
              <tbody>
                {board.leaders.map((leader) => <Row key={leader.id} leader={leader} mine={leader.id === you?.id} />)}
              </tbody>
              {you && !board.leaders.some(({ id }) => id === you.id) && (
                <tfoot className="sticky bottom-0 bg-ink"><Row leader={you} mine /></tfoot>
              )}
            </table>
          </div>
          {!you && <p className="mt-3 text-sm text-slate-300">Finish a match to get a place here.</p>}
        </>
      )}
    </section>
  )
}

function Row({ leader, mine }: { leader: Leader; mine: boolean }) {
  const face = useGame((state) => state.faces?.[leader.skin])
  const { name, color, points, needed } = rankOf(leader.rating)
  return (
    <tr className={mine ? 'bg-[#0d4a70]' : 'bg-white/5'}>
      <td className="pl-2 text-lg font-bold" style={{ color: MEDALS[leader.place - 1] }}>{leader.place}</td>
      <td className="max-w-0 py-1">
        <span className="flex items-center gap-2">
          {face && <img src={face} alt="" className="size-8 shrink-0 bg-slate-700" />}
          <span className="truncate font-semibold">{leader.name}<span className="font-normal text-slate-300 max-sm:hidden">#{leader.tag}</span></span>
        </span>
      </td>
      <td className="w-px whitespace-nowrap pr-3">
        <span className="flex items-center gap-1.5">
          <RankBadge rating={leader.rating} className="size-6" />
          <span className="leading-tight">
            <span className="block text-sm font-semibold" style={{ color }}>{name}</span>
            <span className="block text-xs text-slate-300">{points}{needed && ` / ${needed}`}</span>
          </span>
        </span>
      </td>
      <td className="w-14 text-right max-sm:hidden">{leader.wins}</td>
      <td className="w-14 pr-2 text-right">{leader.kills}</td>
    </tr>
  )
}
