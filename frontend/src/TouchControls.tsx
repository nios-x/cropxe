import { useEffect, useRef, useState } from 'react'
import { controls } from './controls'
import { BUTTON } from './shared/player'
import { POWERS } from './shared/powers'
import { MELEE } from './shared/weapons'
import { game, useGame } from './store'
import { Icon, type IconName } from './ui'

const REACH = 48 // how far the stick moves, in pixels
const round = 'pointer-events-auto absolute grid touch-none place-items-center rounded-full border-2 border-white/60 bg-ink/45 active:bg-white/40'

/** Thumbs: walk on the left half of the screen, look around on the right, with buttons on top. */
export function TouchControls() {
  const drop = useGame((state) => state.drop)
  const inMatch = useGame((state) => state.screen === 'match')
  const zip = useGame((state) => state.zip)
  const walls = useGame((state) => state.walls)
  const knife = useGame((state) => state.weapon === MELEE)
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const look = useLook()

  return (
    <div className="absolute inset-0 touch-none">
      <div
        className="pointer-events-auto absolute inset-y-0 left-0 w-[45%] touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
        }}
        onPointerMove={(e) => {
          if (!stick) return
          const dx = e.clientX - stick.x
          const dy = e.clientY - stick.y
          const shrink = Math.min(1, REACH / Math.max(1, Math.hypot(dx, dy)))
          setStick({ ...stick, dx: dx * shrink, dy: dy * shrink })
          controls.walk(dx / REACH, dy / REACH)
        }}
        onLostPointerCapture={() => {
          setStick(null)
          controls.walk(0, 0)
        }}
      >
        <div
          className={`absolute size-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/50 bg-ink/30 ${stick ? '' : 'opacity-60'}`}
          style={stick ? { left: stick.x, top: stick.y } : { left: 96, bottom: -16 }}
        >
          <div className="absolute left-1/2 top-1/2 -ml-6 -mt-6 size-12 rounded-full bg-white/75" style={{ translate: `${stick?.dx ?? 0}px ${stick?.dy ?? 0}px` }} />
        </div>
      </div>
      <div className="pointer-events-auto absolute inset-y-0 right-0 w-[55%] touch-none" {...look} />

      {drop === null && (
        <>
          <Hold name={knife ? 'knife' : 'fire'} label={knife ? 'Slash' : 'Fire'} button={BUTTON.fire} className="bottom-16 right-20 size-20 bg-[#e8402f]/60! text-white" iconClass="size-10" />
          {!knife && <Hold name="reload" label="Reload" button={BUTTON.reload} className="bottom-4 right-24 size-11" />}
          {!knife && (
            <button aria-label="Quick slash" className={`${round} bottom-16 right-[10.75rem] size-12`} onPointerDown={() => controls.quickSlash()}>
              <Icon name="knife" className="size-6" />
            </button>
          )}
          {knife
            ? <Hold name="jump" label="Stab" button={BUTTON.aim} className="bottom-[9.5rem] right-20 size-14" />
            : <Switch name="aim" label="Aim" button={BUTTON.aim} className="bottom-[9.5rem] right-20 size-14" />}
          <Hold name="wall" label={`Gloo wall${inMatch ? `, ${walls} left` : ''}`} button={BUTTON.wall} className="bottom-[8.5rem] right-[9.5rem] size-12" badge={inMatch ? walls : undefined} />
          <PowerButton />
          <Switch name="crouch" label="Crouch" button={BUTTON.crouch} className="bottom-3 right-3 size-14" />
        </>
      )}
      {zip && <Hold key={zip} name="zip" label={zip === 'near' ? 'Ride the zipline' : 'Let go of the zipline'} button={BUTTON.use} className="bottom-40 right-3 size-16 bg-sun/85! text-ink" iconClass="size-8" />}
      {drop !== 'parachute' && (
        <Hold name="jump" label={drop ? 'Open the parachute' : 'Jump'} button={BUTTON.jump} className={drop ? 'bottom-16 right-16 size-24 bg-sun/80! text-ink' : 'bottom-20 right-3 size-14'} />
      )}
    </div>
  )
}

function PowerButton() {
  const { name } = POWERS[useGame((state) => state.power)]
  const rest = useGame((state) => state.powerRest)
  return <Hold name="power" label={name} button={BUTTON.power} className={`bottom-[13.5rem] right-20 size-14 ${rest > 0 ? 'opacity-60' : 'bg-sun/85! text-ink'}`} iconClass="size-7" badge={rest > 0 ? rest : undefined} />
}

/** Dragging turns the view, also when it starts on a button. */
function useLook() {
  const last = useRef({ id: -1, x: 0, y: 0 })
  return {
    onPointerDown(e: React.PointerEvent) {
      e.currentTarget.setPointerCapture(e.pointerId)
      last.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      if (game.get().dead) controls.onSpectate()
    },
    onPointerMove(e: React.PointerEvent) {
      const { id, x, y } = last.current
      if (e.pointerId !== id) return
      controls.look((e.clientX - x) * 2.6, (e.clientY - y) * 2.6)
      last.current = { id, x: e.clientX, y: e.clientY }
    },
  }
}

type PadProps = { name: IconName; label: string; button: number; className: string; iconClass?: string; badge?: number }

function Hold({ name, label, button, className, iconClass = 'size-6', badge }: PadProps) {
  const look = useLook()
  return (
    <button
      aria-label={label} className={`${round} ${className}`}
      {...look}
      onPointerDown={(e) => {
        look.onPointerDown(e)
        controls.press(button)
      }}
      onLostPointerCapture={() => controls.unpress(button)}
    >
      <Icon name={name} className={iconClass} />
      {badge !== undefined && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-white text-xs font-bold text-ink">{badge}</span>}
    </button>
  )
}

function Switch({ name, label, button, className }: PadProps) {
  const [on, setOn] = useState(false)
  useEffect(() => () => controls.unpress(button), [button])
  return (
    <button
      aria-label={label} aria-pressed={on} className={`${round} aria-pressed:bg-white aria-pressed:text-ink ${className}`}
      onPointerDown={() => {
        if (on) controls.unpress(button)
        else controls.press(button)
        setOn(!on)
      }}
    >
      <Icon name={name} />
    </button>
  )
}
