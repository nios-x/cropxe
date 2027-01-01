import { useEffect } from 'react'
import { audio } from './audio'
import { Daily } from './Daily'
import { online } from './online'
import { MODES } from './shared/modes'
import type { Standing } from './shared/protocol'
import { game, useGame } from './store'
import { ENEMY, FRIEND } from './teamColors'
import { RankProgress } from './Rank'
import { Button } from './ui'

export function Results() {
  const results = useGame((state) => state.results)
  const me = useGame((state) => state.me)
  const rated = useGame((state) => state.rated)
  const earned = useGame((state) => state.earned)
  const alone = useGame((state) => state.lobby?.members.length === 1)
  const won = results?.winner === results?.team

  useEffect(() => audio.roundEnd(won), [won])

  if (!results) return null
  const { standings, you, team, mode } = results
  const { teams, teamSize } = MODES[mode]
  const battleground = teams > 2
  const colorOf = (player: Standing) => {
    if (player.id === you || (battleground && player.team !== team)) return undefined
    return player.team === team ? FRIEND : ENEMY
  }
  /** Everybody in a team is listed together, under the place of the team. */
  const startsTeam = (i: number) => standings[i].team !== standings[i - 1]?.team
  return (
    <div className="absolute inset-0 grid place-items-center bg-ink/40 p-2">
      <div className="flex max-h-[calc(100dvh-1rem)] w-[34rem] max-w-full flex-col gap-5 bg-ink/95 p-7 max-sm:p-4">
        <h1 className="text-4xl font-bold max-sm:text-2xl">{won ? 'You win' : battleground ? `${teamSize > 1 ? 'Your team' : 'You'} placed #${standings.find(({ id }) => id === you)?.place}` : 'You lose'}</h1>
        {rated && <RankProgress rating={rated.after} before={rated.before} />}
        {me && (
          <p className="-mt-2 flex items-center gap-3">
            Level {me.level}
            <span className="h-1.5 flex-1 bg-white/20"><span className="block h-full bg-sun transition-[width] duration-700" style={{ width: `${me.progress * 100}%` }} /></span>
            {earned && <span className="text-sun">+{earned.xp} XP</span>}
          </p>
        )}
        {me && earned && <Daily daily={me.daily} className="flat:hidden" />}
        <div className="overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-300">
              <tr>
                {battleground && <th className="py-1 pr-3 font-normal">Place</th>}
                <th className="py-1 font-normal">Player</th>
                <th className="py-1 text-right font-normal">Kills</th>
                <th className="py-1 text-right font-normal">Damage</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((player, i) => (
                <tr key={player.id} className={`${player.id === you ? 'bg-sky-500/25 font-bold' : ''} ${teamSize > 1 && battleground && startsTeam(i) ? 'border-t border-white/20' : ''}`}>
                  {battleground && <td className="py-1 pl-1 pr-3">{startsTeam(i) && player.place}</td>}
                  <td className="py-1 pl-1" style={{ color: colorOf(player) }}>
                    {player.name}{player.bot && <span className="text-slate-400"> (bot)</span>}
                  </td>
                  <td className="py-1 text-right tabular-nums">{player.kills}</td>
                  <td className="py-1 pr-1 text-right tabular-nums">{player.damage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex gap-3">
          <Button look="play" className="flex-1 text-lg" onClick={() => {
            game.set({ screen: 'home', results: null })
            if (alone) online.play()
            else online.setReady(true)
          }}>
            Play again
          </Button>
          <Button className="flex-1 bg-white/15! text-lg" onClick={() => game.set({ screen: 'home', results: null })}>Back to lobby</Button>
        </div>
      </div>
    </div>
  )
}
