import { useEffect, useRef } from 'react'
import { groundLoot, lootColor } from './groundLoot'
import { MAP_REACH, pictures } from './pictures'
import { online } from './online'
import { shared } from './shaders'
import { isTouch, settings } from './settings'
import { zoneAt } from './shared/zone'
import { hasGun } from './shared/loot'
import { MODES } from './shared/modes'
import { JUMP_PADS } from './shared/pads'
import { ENEMY } from './teamColors'
import { ZIPLINES } from './shared/ziplines'
import { game } from './store'

const SIZE = isTouch ? 104 : 176
const REDRAW = 66 // ms

/** The map around you: the zone, where it is going, and your teammates. North is up. */
export function Minimap({ heading }: { heading: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const scale = Math.min(2, window.devicePixelRatio)
    canvas.current!.width = canvas.current!.height = SIZE * scale

    const draw = () => {
      const { zone, mode, players, you, guns, supplies, marks } = game.get()
      const me = shared.uPlayer.value
      const reach = mode && MODES[mode].teams > 2 ? 110 : 60 // world units from the middle to the edge
      const zoom = (SIZE * scale) / (reach * 2)
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.fillStyle = '#1b4a66'
      context.fillRect(0, 0, SIZE * scale, SIZE * scale)
      context.setTransform(zoom, 0, 0, zoom, (SIZE * scale) / 2 - me.x * zoom, (SIZE * scale) / 2 - me.z * zoom)
      if (pictures.map) context.drawImage(pictures.map, -MAP_REACH, -MAP_REACH, MAP_REACH * 2, MAP_REACH * 2)

      const circle = (x: number, z: number, radius: number) => {
        context.beginPath()
        context.arc(x, z, Math.max(0, radius), 0, Math.PI * 2)
      }
      if (zone) {
        const now = zoneAt(zone, online.now())
        circle(now.x, now.z, now.radius)
        context.rect(1000, -1000, -2000, 2000)
        context.fillStyle = 'rgba(120, 20, 220, 0.42)'
        context.fill('evenodd')
        circle(now.x, now.z, now.radius)
        context.strokeStyle = '#ff5cf0'
        context.lineWidth = (2 * scale) / zoom
        context.stroke()
        circle(zone.toX, zone.toZ, zone.toRadius)
        context.strokeStyle = '#ffffff'
        context.setLineDash([(5 * scale) / zoom, (4 * scale) / zoom])
        context.stroke()
        context.setLineDash([])
      }
      context.beginPath()
      for (const { a, b } of ZIPLINES) {
        context.moveTo(a.x, a.z)
        context.lineTo(b.x, b.z)
      }
      context.strokeStyle = '#7df3ff'
      context.lineWidth = (1.5 * scale) / zoom
      context.stroke()
      context.fillStyle = '#5ff0ff'
      for (const [x, , z] of JUMP_PADS) {
        circle(x, z, (2.6 * scale) / zoom)
        context.fill()
      }
      const dot = (4 * scale) / zoom
      for (const { kind, x, z } of groundLoot.values()) {
        if (hasGun(guns, kind) || Math.abs(x - me.x) > reach || Math.abs(z - me.z) > reach) continue
        context.fillStyle = 'rgba(4, 16, 31, 0.7)'
        context.fillRect(x - dot * 0.75, z - dot * 0.75, dot * 1.5, dot * 1.5)
        context.fillStyle = lootColor(kind)
        context.fillRect(x - dot / 2, z - dot / 2, dot, dot)
      }
      // Always on the map, at its edge if they are further away
      const near = (x: number, z: number) => {
        const [dx, dz] = [x - me.x, z - me.z]
        const shrink = Math.min(1, (reach * 0.93) / Math.max(Math.abs(dx), Math.abs(dz), 0.01))
        return [me.x + dx * shrink, me.z + dz * shrink] as const
      }
      const spot = (x: number, z: number, color: string, size: number) => {
        const [left, top] = near(x, z)
        context.beginPath()
        context.moveTo(left, top - size)
        context.lineTo(left + size, top)
        context.lineTo(left, top + size)
        context.lineTo(left - size, top)
        context.closePath()
        context.fillStyle = color
        context.fill()
        context.strokeStyle = '#04101f'
        context.lineWidth = (1.5 * scale) / zoom
        context.stroke()
      }
      for (const { x, z } of supplies) spot(x, z, '#ff9d2e', dot * 1.8)
      for (const { x, z, enemy } of marks) spot(x, z, enemy ? ENEMY : '#ffffff', dot * 1.4)
      if (players.length > 0) {
        for (const { id, x, z } of online.playersAt(online.viewTime)) {
          if (players[id]?.team !== players[you]?.team) continue
          circle(...near(x, z), (4.5 * scale) / zoom)
          context.fillStyle = '#38b6ff'
          context.fill()
          context.strokeStyle = '#04101f'
          context.lineWidth = (1.5 * scale) / zoom
          context.stroke()
        }
      }
      // You: an arrow
      context.setTransform(scale, 0, 0, scale, (SIZE * scale) / 2, (SIZE * scale) / 2)
      context.rotate(-heading())
      context.beginPath()
      context.moveTo(0, -8)
      context.lineTo(6, 6)
      context.lineTo(0, 3)
      context.lineTo(-6, 6)
      context.closePath()
      context.fillStyle = '#ffffff'
      context.fill()
      context.strokeStyle = '#04101f'
      context.lineWidth = 1.5
      context.stroke()
    }
    draw()
    const timer = setInterval(draw, settings.get().graphics === 'low' ? REDRAW * 3 : REDRAW)
    return () => clearInterval(timer)
  }, [heading])

  return <canvas ref={canvas} className="rounded-md ring-2 ring-black/50" style={{ width: SIZE, height: SIZE }} />
}
