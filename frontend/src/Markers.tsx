import { useEffect, useRef } from 'react'
import { online } from './online'
import { shared } from './shaders'
import { useGame } from './store'
import { ENEMY, FRIEND } from './teamColors'
import { Icon } from './ui'
import { toScreen } from './view'

const EDGE = 40 // pixels

/** `player` is whom to follow. */
type Spot = { player?: number;  key: string; x: number; y: number; z: number; color: string; icon: 'flag' | 'aim' | 'crate' | 'agent' }

/** Places on the island that matter right now, with how far away they are: what your team points out, and crates. */
export function Markers() {
  const marks = useGame((state) => state.marks)
  const supplies = useGame((state) => state.supplies)
  const revealed = useGame((state) => state.revealed)
  const players = useGame((state) => state.players)
  const root = useRef<HTMLDivElement>(null)
  const spots: Spot[] = [
    ...supplies.map(({ x, y, z, landsAt }) => ({ key: `supply${landsAt}`, x, y: y + 2.4, z, color: '#ffb35c', icon: 'crate' as const })),
    ...marks.map(({ key, x, y, z, enemy }) => ({ key: `mark${key}`, x, y: y + 0.4, z, color: enemy ? ENEMY : FRIEND, icon: enemy ? 'aim' as const : 'flag' as const })),
    ...revealed.filter((id) => players[id]).map((id) => ({ key: `player${id}`, player: id, x: 0, y: -99, z: 0, color: ENEMY, icon: 'agent' as const })),
  ]

  useEffect(() => {
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      const me = shared.uPlayer.value
      const all = online.playersAt(online.viewTime)
      for (const label of root.current!.children as unknown as Iterable<HTMLElement>) {
        let [x, y, z] = label.dataset.at!.split(' ').map(Number)
        const { player } = label.dataset
        if (player) {
          const found = all.find(({ id }) => id === Number(player))
          if (found) ({ x, y, z } = found)
          else y = -Infinity
        }
        const place = y > -Infinity ? toScreen(x, y + (player ? 0.6 : 0), z) : null
        label.style.opacity = place ? '1' : '0'
        if (!place) continue
        const left = Math.min(innerWidth - EDGE, Math.max(EDGE, place.x))
        const top = Math.min(innerHeight - EDGE * 2, Math.max(EDGE, place.y))
        label.style.transform = `translate(${left}px, ${top}px) translate(-50%, -100%)`
        label.lastElementChild!.textContent = `${Math.round(Math.hypot(x - me.x, z - me.z))} m`
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div ref={root} className="absolute inset-0 overflow-hidden" aria-hidden="true">
      {spots.map(({ key, player, x, y, z, color, icon }) => (
        <div key={key} data-player={player} data-at={`${x} ${y} ${z}`} className="absolute left-0 top-0 grid justify-items-center text-xs font-semibold opacity-0 [text-shadow:0_1px_3px_rgb(0_0_0/0.9)]" style={{ color }}>
          <span className="mark grid size-8 place-items-center bg-ink/75"><Icon name={icon} className="size-5" /></span>
          <span className="text-white" />
        </div>
      ))}
    </div>
  )
}
