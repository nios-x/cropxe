import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { online } from './online'
import { toScreen } from './view'

const TOGETHER = 700 // milliseconds; hits closer together than this add up
const STAYS = 950

type Blow = { key: number; target: number; amount: number; hits: number; head: boolean; kill: boolean; at: THREE.Vector3; time: number }

/** How much you have hurt someone, next to their head. */
export function DamageNumbers() {
  const [blows, setBlows] = useState<Blow[]>([])
  const labels = useRef(new Map<number, HTMLElement>())

  useEffect(() => {
    let key = 0
    return online.listen((message) => {
      if (message.t === 'round') return setBlows([])
      if (message.t !== 'hit') return
      const { target, damage, head, kill } = message
      const player = online.playersAt(online.viewTime).find(({ id }) => id === target)
      const time = performance.now()
      setBlows((all) => {
        const last = all.findLast((blow) => blow.target === target)
        const at = player ? new THREE.Vector3(player.x, player.y, player.z) : last?.at
        if (!at) return all
        if (last && !last.kill && time - last.time < TOGETHER) {
          return all.map((blow) => (blow === last ? { ...blow, at, time, kill, head, amount: blow.amount + damage, hits: blow.hits + 1 } : blow))
        }
        return [...all.slice(-5), { key: ++key, target, amount: damage, hits: 1, head, kill, at, time }]
      })
    })
  }, [])

  useEffect(() => {
    if (blows.length === 0) return
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      const now = performance.now()
      const players = online.playersAt(online.viewTime)
      for (const { key, target, at, time } of blows) {
        const label = labels.current.get(key)
        if (!label) continue
        const player = players.find(({ id }) => id === target)
        if (player) at.set(player.x, player.y, player.z)
        const age = (now - time) / STAYS
        const place = toScreen(at.x, at.y + 0.3, at.z)
        label.style.opacity = place ? String(Math.min(1, (1 - age) * 3)) : '0'
        if (place) label.style.transform = `translate(${place.x + 26}px, ${place.y - 14 - Math.max(0, age) * 26}px)`
      }
      if (blows.some(({ time }) => now - time > STAYS)) setBlows((all) => all.filter(({ time }) => now - time <= STAYS))
    })
    return () => cancelAnimationFrame(frame)
  }, [blows])

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      {blows.map(({ key, amount, hits, head, kill }) => (
        <span
          key={key}
          ref={(label) => void (label ? labels.current.set(key, label) : labels.current.delete(key))}
          className="absolute left-0 top-0 opacity-0"
        >
          <b
            key={hits}
            className={`damage block tabular-nums leading-none ${kill ? 'text-4xl' : 'text-3xl'}`}
            style={{ color: kill ? '#ff5a4d' : head ? '#ffd23d' : '#ffffff' }}
          >
            {amount}
          </b>
        </span>
      ))}
    </div>
  )
}
