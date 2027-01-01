import { useEffect, useRef, useState } from 'react'
import { controls } from './controls'
import { online } from './online'
import { DamageNumbers } from './DamageNumbers'
import { Markers } from './Markers'
import { Minimap } from './Minimap'
import { lootColor, lootName } from './groundLoot'
import { MAX_ARMOUR, hasGun } from './shared/loot'
import { MODES } from './shared/modes'
import { POWERS } from './shared/powers'
import { Ping } from './Ping'
import { isTouch } from './settings'
import { SettingsPanel } from './SettingsPanel'
import { EXPLOSION, HELD, MELEE, SHOCK, WEAPONS, type Weapon } from './shared/weapons'
import { game, useGame, type FeedEntry } from './store'
import { Scoreboard } from './Scoreboard'
import { ENEMY, FRIEND } from './teamColors'
import { Talk } from './Talk'
import { TouchControls } from './TouchControls'
import { Button, Icon } from './ui'
import { crosshair, viewYaw } from './view'

const shadow = '[text-shadow:0_1px_3px_rgb(0_0_0/0.85)]'
const panel = 'bg-ink/65'

/** Everything on top of the view while playing. */
export function Hud() {
  const inMatch = useGame((state) => state.screen === 'match')
  const dead = useGame((state) => state.dead)
  const playing = useGame((state) => state.playing)
  const dropping = useGame((state) => state.drop !== null)

  // Works without a click if the mouse was captured before; otherwise the pause screen asks for one
  useEffect(() => {
    if (inMatch) void controls.capture()
  }, [inMatch])

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <Lens />
      <Danger />
      {isTouch && playing && <TouchControls />}
      {!dead && <Crosshair />}
      <div className="absolute left-4 top-4 flex flex-col gap-2">
        <Minimap heading={viewYaw} />
        {inMatch && <Ping className={`text-sm ${shadow}`} />}
      </div>
      {inMatch && (
        <>
          <Markers />
          <DamageNumbers />
          <Score />
          <Feed />
          <Banner />
          <Found />
          <Callout />
          <Talk />
          <Health />
          <Scoreboard />
        </>
      )}
      {!dead && !dropping && <Weapons />}
      {!dead && !isTouch && <ZiplineHint />}
      {isTouch && playing && (
        <Button aria-label="Pause" className="absolute left-32 top-3 px-3!" onClick={() => controls.release()}><Icon name="pause" /></Button>
      )}
      {isTouch && playing && inMatch && (
        <Button aria-label="Players" className="absolute left-[11.5rem] top-3 z-10 px-3!" onClick={() => game.set({ board: !game.get().board })}><Icon name="friends" /></Button>
      )}
      {isTouch && playing && inMatch && (
        <div className="absolute left-4 top-[9.6rem] flex gap-2">
          <Button aria-label="Say something" className="px-3!" onClick={() => controls.talk()}><Icon name="chat" /></Button>
          <Button aria-label="Point out what you look at" className="px-3!" onClick={() => controls.onMark()}><Icon name="flag" /></Button>
        </div>
      )}
      {!playing && <Pause />}
      {isTouch && <p className="absolute inset-0 z-20 hidden place-items-center bg-ink/90 p-8 text-center text-2xl font-bold portrait:grid">Turn your phone sideways to play</p>}
    </div>
  )
}

/** Re-renders the component a few times a second and returns the server time. */
function useClock(every: number) {
  const [now, setNow] = useState(() => online.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(online.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

/** Lines around the middle of the screen: `at` turns them, and they move outwards as shots stray. */
type Mark = { path: string; at: number[]; ring?: boolean }
const TICKS: Mark = { path: 'M0 0V-8', at: [0, 90, 180, 270] }
const RETICLES: Record<'cross' | 'burst' | 'rail' | 'scatter' | 'orb' | 'arc' | 'melee', Mark[]> = {
  melee: [{ path: 'M-7.500 7.500A10.600 10.600 0 0 1-7.500-7.500', at: [0, 180], ring: true }],
  cross: [TICKS],
  burst: [{ path: 'M0 0V-10', at: [90, 180, 270] }],
  rail: [{ path: 'M0-4V-20', at: [90, 270] }, { path: 'M0-4V-10', at: [180] }],
  // The gaps are left where the lines would cross; everything lands inside the circle
  scatter: [{ path: 'M-6.4-7.7A10 10 0 0 1 6.4-7.7', at: [0, 90, 180, 270], ring: true }],
  orb: [{ path: 'M-7-12A13.9 13.9 0 0 1 7-12', at: [45, 135, 225, 315] }, { path: 'M-5-20H5M-3-27H3', at: [180] }],
  arc: [{ path: 'M-8-7L-5-12H5L8-7', at: [90, 270] }],
}
const reticleFor = ({ fire, scoped }: Weapon) =>
  RETICLES[fire.kind !== 'bolt' ? fire.kind : fire.pellets > 1 ? 'scatter' : scoped ? 'burst' : 'cross']

function Crosshair() {
  const weapon = useGame((state): Weapon | undefined => HELD[state.weapon])
  const hit = useGame((state) => state.hit)
  const root = useRef<SVGSVGElement>(null)

  useEffect(() => {
    let gap = 0
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      const { spread, kick, onEnemy, hidden } = crosshair
      gap += (Math.max(5, spread + 3) + kick * 9 - gap) * 0.35
      const { style } = root.current!
      style.setProperty('--gap', gap.toFixed(2))
      style.setProperty('--line', onEnemy ? '#ff4336' : '#ffffff')
      style.opacity = hidden ? '0' : '1'
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  const lines = (weapon ? reticleFor(weapon) : []).flatMap(({ path, at, ring }) =>
    at.map((angle) => (
      <path
        key={path + angle}
        d={path}
        vectorEffect="non-scaling-stroke"
        style={{ transform: `rotate(${angle}deg) ${ring ? 'scale(calc(var(--gap) / 10))' : 'translateY(calc(var(--gap) * -1px))'}` }}
      />
    )),
  )
  const mark = hit?.kill ? '#ff4a3d' : hit?.head ? '#ffd23d' : '#ffffff'
  const cross = 'M-14-14-7-7M14-14 7-7M-14 14-7 7M14 14 7 7'
  return (
    <div className="absolute left-1/2 top-1/2">
      <svg ref={root} viewBox="-50 -50 100 100" className="absolute -left-[50px] -top-[50px] size-[100px] overflow-visible" fill="none" strokeLinecap="round">
        <g stroke="black" strokeOpacity="0.55" strokeWidth="4.5">{lines}</g>
        <g strokeWidth="2" style={{ stroke: 'var(--line)' }}>{lines}</g>
        <circle r="2.6" fill="black" fillOpacity="0.55" />
        <circle r="1.7" style={{ fill: 'var(--line)' }} />
      </svg>
      {hit && (
        <svg key={hit.key} viewBox="-25 -25 50 50" className={`hit absolute -left-[25px] -top-[25px] size-[50px] overflow-visible ${hit.kill ? 'hit-kill' : ''}`} fill="none" strokeLinecap="round">
          <path d={cross} stroke="black" strokeOpacity="0.5" strokeWidth="5" />
          <path d={cross} stroke={mark} strokeWidth="2.6" />
        </svg>
      )}
    </div>
  )
}

/** Where shots are coming from, and a glow at the edges when hurt or outside the zone. */
function Danger() {
  const hurts = useGame((state) => state.hurts)
  const outside = useGame((state) => state.outside)
  const low = useGame((state) => state.screen === 'match' && !state.dead && state.health <= 30)
  const cloaked = useGame((state) => state.powerOn && state.power === 'cloak' && !state.dead)
  return (
    <>
      <div className="absolute inset-0 transition-opacity duration-300" style={{ opacity: cloaked ? 1 : 0, background: 'radial-gradient(transparent 45%, rgb(90 80 255 / 0.4))' }} />
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{ opacity: outside ? 1 : 0, background: 'radial-gradient(transparent 55%, rgb(150 20 235 / 0.45))' }}
      />
      <div
        className="absolute inset-0 transition-opacity duration-200"
        style={{ opacity: hurts.length > 0 ? 0.9 : low ? 0.5 : 0, background: 'radial-gradient(transparent 55%, rgb(220 20 20 / 0.55))' }}
      />
      {hurts.map(({ key, angle }) => (
        <svg
          key={key}
          viewBox="-100 -100 200 200"
          className="absolute left-1/2 top-1/2 size-80 -translate-x-1/2 -translate-y-1/2"
          style={{ rotate: `${angle}rad` }}
        >
          <path d="M-24-86A89 89 0 0 1 24-86" fill="none" stroke="#ff3b30" strokeWidth="7" strokeLinecap="round" />
        </svg>
      ))}
    </>
  )
}

/** The rim and cross of a scope, where no shader draws them. */
function Lens() {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      root.current!.style.opacity = String(crosshair.lens)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <div ref={root} className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_43vh,black_43.4vh)] opacity-0">
      <div className="absolute inset-x-0 top-1/2 h-px bg-black" />
      <div className="absolute inset-y-0 left-1/2 w-px bg-black" />
    </div>
  )
}

const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

function Score() {
  const mode = useGame((state) => state.mode)
  const scores = useGame((state) => state.scores)
  const team = useGame((state) => state.players[state.you]?.team ?? 0)
  const alive = useGame((state) => state.alive)
  const kills = useGame((state) => state.kills)
  const zone = useGame((state) => state.zone)
  const teamsLeft = useGame((state) => new Set(state.net.filter(({ alive }) => alive).map(({ id }) => state.players[id]?.team)).size)
  const now = useClock(200)
  if (!mode || !zone) return null
  const { name, teams, teamSize, roundsToWin } = MODES[mode]
  const untilMove = (zone.start - now) / 1000
  const untilStop = (zone.end - now) / 1000
  return (
    <div className={`absolute left-1/2 top-4 flex -translate-x-1/2 flex-col items-center gap-1.5 ${shadow}`}>
      <div className={`${panel} flex items-center gap-4 px-4 py-2 ${teams > 2 && teamSize > 1 ? 'flat:gap-2.5 flat:px-2.5 flat:text-xs' : ''}`}>
        {teams > 2 ? (
          <>
            {/* Not known yet in the first second */}
            {teamSize > 1 && <span><b className="text-[1.25em] leading-7">{teamsLeft || teams}</b> {teamsLeft === 1 ? 'team' : 'teams'}</span>}
            <span><b className="text-[1.25em] leading-7">{alive}</b> alive</span>
            <span><b className="text-[1.25em] leading-7">{kills}</b> {kills === 1 ? 'kill' : 'kills'}</span>
          </>
        ) : (
          <>
            <b className="text-2xl" style={{ color: FRIEND }}>{scores[team] ?? 0}</b>
            <span className="text-center text-xs leading-tight">{name}<br />first to {roundsToWin}</span>
            <b className="text-2xl" style={{ color: ENEMY }}>{scores[1 - team] ?? 0}</b>
          </>
        )}
      </div>
      <p className="text-sm font-semibold" style={{ color: untilMove > 10 ? 'white' : '#ff9df6' }}>
        {untilMove > 0
          ? `Zone shrinks in ${clockText(untilMove)}`
          : untilStop > 0 ? `Zone shrinking, ${clockText(untilStop)} left` : 'Zone closed'}
      </p>
    </div>
  )
}

function Feed() {
  const feed = useGame((state) => state.feed)
  return (
    <ol className="absolute right-4 top-4 flex flex-col items-end gap-1.5 text-sm">
      {feed.map((entry) => <FeedLine key={entry.key} entry={entry} />)}
    </ol>
  )
}

function FeedLine({ entry: { killer, victim, weapon, head } }: { entry: FeedEntry }) {
  return (
    <li className={`${panel} px-3 py-1.5`}>
      {killer === null ? <PlayerName id={victim} /> : <PlayerName id={killer} />}
      <span className="mx-2 text-xs" style={{ color: weapon === null ? '#e0a6ff' : weapon === EXPLOSION || weapon === SHOCK ? '#ff9d2e' : HELD[weapon].color }}>
        {weapon === null ? 'is out' : weapon === EXPLOSION ? 'Barrel' : weapon === SHOCK ? 'Shockwave' : `${HELD[weapon].name}${head ? ', headshot' : ''}`}
      </span>
      {killer !== null && <PlayerName id={victim} />}
    </li>
  )
}

function PlayerName({ id }: { id: number }) {
  const player = useGame((state) => state.players[id])
  const you = useGame((state) => state.you)
  const friend = useGame((state) => state.players[state.you]?.team === player?.team)
  if (!player) return null
  return <b style={{ color: id === you ? '#ffffff' : friend ? FRIEND : ENEMY }}>{id === you ? 'You' : player.name}</b>
}

function ZiplineHint() {
  const zip = useGame((state) => state.zip)
  return zip && (
    <p className={`absolute inset-x-0 top-[62%] flex items-center justify-center gap-2 text-lg font-semibold ${shadow}`} role="status">
      {zip === 'near' ? <><Key>F</Key> Ride the zipline</> : <><Key>Space</Key> Let go</>}
    </p>
  )
}

function Banner() {
  const startsAt = useGame((state) => state.startsAt)
  const round = useGame((state) => state.round)
  const mode = useGame((state) => state.mode)
  const dead = useGame((state) => state.dead)
  const spectating = useGame((state) => state.spectating)
  const outside = useGame((state) => state.outside)
  const roundWinner = useGame((state) => state.roundWinner)
  const team = useGame((state) => state.players[state.you]?.team)
  const seconds = Math.ceil((startsAt - useClock(100)) / 1000)

  const drop = useGame((state) => state.drop)
  const unarmed = useGame((state) => state.guns === 0)

  let title = ''
  let detail: React.ReactNode = null
  if (roundWinner !== null) {
    title = roundWinner === team ? 'Round won' : 'Round lost'
  } else if (seconds > 0) {
    title = String(seconds)
    detail = !mode || MODES[mode].teams === 2 ? `Round ${round}` : MODES[mode].teamSize > 1 ? 'Be the last team standing' : 'Be the last one standing'
  } else if (dead) {
    title = 'You are out'
    detail = spectating !== null && <>Watching <PlayerName id={spectating} />. {isTouch ? 'Tap' : 'Click'} for the next player.</>
  } else if (drop === 'fall') {
    title = 'Pick a place to land'
    detail = isTouch ? 'The yellow button opens your parachute.' : <><Key>WASD</Key> to steer, <Key>Space</Key> to open your parachute</>
  } else if (drop === 'parachute') {
    return null
  } else if (outside) {
    title = 'Get back in the zone'
  } else if (unarmed) {
    title = 'Find a gun'
    detail = 'Walk over things on the ground to take them. Yellow on the map is a gun. Until then you have a knife.'
  }
  if (!title) return null
  return (
    <div className={`absolute inset-x-0 top-[22%] text-center ${shadow}`} role="status">
      <p className="text-4xl font-bold">{title}</p>
      {detail && <p className="mt-2 font-semibold">{detail}</p>}
    </div>
  )
}

/** Praise, for a moment. */
function Callout() {
  const callout = useGame((state) => state.callout)
  return callout && (
    <p key={callout.key} role="status" className={`callout absolute inset-x-0 top-[31%] text-center text-3xl font-bold text-sun flat:text-2xl ${shadow}`}>{callout.text}</p>
  )
}

/** What you have just picked up. */
function Found() {
  const found = useGame((state) => state.found)
  return (
    <ol className={`absolute left-1/2 top-1/2 ml-14 mt-8 flex flex-col gap-1 font-semibold ${shadow}`} role="status">
      {found.map(({ key, kind }) => (
        <li key={key} className="flex items-center gap-1.5" style={{ color: lootColor(kind) }}><Icon name="plus" className="size-4" />{lootName(kind)}</li>
      ))}
    </ol>
  )
}

function Health() {
  const faces = useGame((state) => state.faces)
  const armour = useGame((state) => state.armour)
  const health = useGame((state) => state.health)
  const team = useGame((state) => state.team)
  const skin = useGame((state) => state.players[state.you]?.skin)
  const mates = useGame((state) => state.players).filter(({ id, team }, _, all) => id !== game.get().you && team === all[game.get().you]?.team)
  return (
    <div className={`absolute flex w-60 flex-col gap-2 ${isTouch ? 'bottom-24 left-1/2 w-52! -translate-x-1/2' : 'bottom-5 left-4'}`}>
      {mates.map(({ id, name }) => (
        <div key={id} className={`text-xs font-semibold ${shadow} ${team[id] ? '' : 'opacity-50'}`}>
          <span style={{ color: FRIEND }}>{name}</span>{!team[id] && ' is out'}
          <Bar value={team[id] ?? 0} className="mt-0.5 h-1.5 w-40" />
        </div>
      ))}
      <div className={`${panel} flex items-center gap-3 px-3 py-2`}>
        {skin && faces && <img src={faces[skin]} alt="" className="-my-1 -ml-1.5 size-10 bg-sky-700" />}
        <b className="w-10 text-right text-2xl leading-none">{health}</b>
        <div className="flex-1">
          {armour > 0 && (
            <div className="mb-1 h-1.5 overflow-hidden rounded-sm bg-black/50" role="img" aria-label={`Armour ${armour}`}>
              <div className="h-full bg-[#5b9dff] transition-[width] duration-150" style={{ width: `${(armour / MAX_ARMOUR) * 100}%` }} />
            </div>
          )}
          <Bar value={health} className="h-3" />
        </div>
      </div>
    </div>
  )
}

function Bar({ value, className }: { value: number; className: string }) {
  return (
    <div className={`overflow-hidden rounded-sm bg-black/50 ${className}`}>
      <div
        className="h-full transition-[width] duration-150"
        style={{ width: `${value}%`, background: value > 60 ? '#4ade80' : value > 30 ? '#fbbf24' : '#f8564a' }}
      />
    </div>
  )
}

function Weapons() {
  const selected = useGame((state) => state.weapon)
  const inMatch = useGame((state) => state.screen === 'match')
  const walls = useGame((state) => state.walls)
  const ammo = useGame((state) => state.ammo)
  const reloading = useGame((state) => state.reloading)
  const guns = useGame((state) => state.guns)
  const { name, magazine, reload, fire } = HELD[selected]
  // The Arc Lance uses a charge every tick; seconds mean more
  const left = fire.kind === 'arc' ? Math.ceil((ammo / magazine) * 100) : ammo
  const full = fire.kind === 'arc' ? 100 : magazine
  return (
    <div className={`absolute ${isTouch ? 'bottom-2' : 'bottom-5'} left-1/2 flex -translate-x-1/2 flex-col items-center gap-2`}>
      {selected === MELEE ? <p className={`font-semibold leading-9 ${shadow}`}>Knife</p> : <div className={`flex items-baseline gap-3 ${shadow}`}>
        <p className="font-semibold max-sm:hidden">{name}</p>
        {reloading ? (
          <p className="flex items-center gap-2 text-xl font-bold leading-9">
            Reloading
            <span className="h-1.5 w-20 bg-black/50"><span className="reload block h-full bg-sun" style={{ animationDuration: `${reload}s` }} /></span>
          </p>
        ) : (
          <p className={`text-3xl font-bold tabular-nums leading-9 ${left <= full * 0.25 ? 'text-sun' : ''}`}>
            {left}<span className="text-base font-normal text-white/90"> / {full}</span>
          </p>
        )}
      </div>}
      <ol className="flex gap-1.5">
        {WEAPONS.map((weapon, i) => (
          <li
            key={weapon.name}
            onPointerDown={() => hasGun(guns, i) && game.set({ weapon: i })}
            className={`grid place-items-center ${isTouch ? 'pointer-events-auto size-10' : 'size-9'} text-sm font-semibold ${i === selected ? 'bg-ink/90' : panel} ${hasGun(guns, i) ? '' : 'text-white/45'}`}
            style={{ boxShadow: hasGun(guns, i) ? `inset 0 ${i === selected ? -4 : -2}px ${weapon.color}` : undefined }}
          >
            {i + 1}
          </li>
        ))}
        <li
          onPointerDown={() => controls.knife()}
          className={`flex items-center justify-center gap-1 ${isTouch ? 'pointer-events-auto size-10' : 'h-9 px-2'} text-sm font-semibold ${selected === MELEE ? 'bg-ink/90' : panel}`}
          style={{ boxShadow: `inset 0 ${selected === MELEE ? -4 : -2}px ${HELD[MELEE].color}` }}
        >
          {!isTouch && 'V'}<Icon name="knife" className="size-4.5" />
        </li>
        {!isTouch && <li
          className={`ml-2 grid h-9 place-items-center whitespace-nowrap ${panel} px-2.5 text-sm ${inMatch && walls === 0 ? 'opacity-50' : ''}`}
          style={{ boxShadow: 'inset 0 -2px #8fe3ff' }}
        >
          Q Gloo wall{inMatch && ` x${walls}`}
        </li>}
        {!isTouch && <Power />}
      </ol>
    </div>
  )
}

/** What only your agent can do. Fills up until it is ready again. */
function Power() {
  const power = useGame((state) => state.power)
  const rest = useGame((state) => state.powerRest)
  const on = useGame((state) => state.powerOn)
  const { name, rest: whole } = POWERS[power]
  return (
    <li className={`relative grid h-9 place-items-center overflow-hidden whitespace-nowrap px-2.5 text-sm font-semibold ${rest > 0 && !on ? `${panel} text-white/75` : 'bg-sun text-ink'}`}>
      {rest > 0 && !on && <span className="absolute inset-y-0 left-0 bg-white/20 transition-[width] duration-1000 ease-linear" style={{ width: `${(1 - rest / whole) * 100}%` }} />}
      <span className="relative tabular-nums">C {name}{rest > 0 && !on && ` ${rest}`}</span>
    </li>
  )
}

const Key = ({ children }: { children: string }) => (
  <kbd className="inline-block bg-white px-1.5 font-sans text-sm font-bold leading-6 text-ink [text-shadow:none]">{children}</kbd>
)

const KEYS = [
  ['Tab', 'Players and ping'], ['WASD', 'Move'], ['Space', 'Jump'], ['Shift', 'Crouch'], ['R', 'Reload'], ['C', 'Power'], ['Q', 'Gloo wall'], ['F', 'Zipline'], ['Z', 'Point out'], ['T', 'Say or dance'], ['1-6', 'Guns'], ['E', 'Quick slash'], ['V', 'Knife'], ['Y', 'Inspect'], ['Click', 'Fire or slash'], ['Right-click', 'Aim or stab'],
]

/** Shown while the mouse is free. A click anywhere outside the settings goes on with the game. */
function Pause() {
  const inMatch = useGame((state) => state.screen === 'match')
  const resume = () => void controls.capture()
  const leaveText = inMatch ? 'Leave the match' : 'Back to the lobby'
  const leave = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (inMatch) online.leave()
    else game.set({ screen: 'home', playing: false })
  }
  return (
    <div className="pause pointer-events-auto absolute inset-0 z-10 flex cursor-pointer flex-col items-center justify-center gap-5 overflow-y-auto bg-ink/75 p-4 flat:flex-row flat:gap-8" onClick={resume}>
      <div className="flex min-w-0 flex-col items-center gap-5">
      <Button look="play" autoFocus className="min-h-16 w-80 max-w-full flat:w-64 shrink-0 text-4xl tracking-wide" onClick={resume}>Play</Button>
      <p className="-mt-3">{isTouch ? 'Tap' : 'Click'} anywhere to play.{inMatch && ' The match goes on without you.'}</p>
      {!isTouch && (
        <dl className="flex max-w-xl flex-wrap justify-center gap-x-5 gap-y-2">
          {KEYS.map(([key, use]) => (
            <div key={key} className="flex items-center gap-2">
              <dt><Key>{key}</Key></dt>
              <dd>{use}</dd>
            </div>
          ))}
        </dl>
      )}
        <Button className="hidden shrink-0 flat:block" onClick={leave}>{leaveText}</Button>
      </div>
      <div className="w-96 max-w-full cursor-default bg-ink/90 p-5" onClick={(e) => e.stopPropagation()}>
        <SettingsPanel />
      </div>
      <Button className="shrink-0 flat:hidden" onClick={leave}>{leaveText}</Button>
    </div>
  )
}
