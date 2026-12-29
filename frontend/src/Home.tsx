import { useEffect, useRef, useState } from 'react'
import { useProgress } from '@react-three/drei'
import { audio } from './audio'
import { controls } from './controls'
import { online } from './online'
import { Ping } from './Ping'
import { SettingsPanel } from './SettingsPanel'
import { MODES, placesIn, type ModeId } from './shared/modes'
import type { Friend, LobbyMember } from './shared/protocol'
import { LEADS, SKINS, SKIN_IDS, type SkinId } from './shared/skins'
import { stage } from './stage'
import { game, useGame } from './store'
import { Button, Icon, Wordmark } from './ui'

type Sheet = 'agents' | 'friends' | 'settings' | null
const roomy = matchMedia('(min-width: 64rem) and (min-height: 36rem)')

/** The lobby: your party, and everything to get into a match with them. */
export function Home() {
  const [sheet, setSheet] = useState<Sheet>(null)
  const top = useRef<HTMLElement>(null)
  const bottom = useRef<HTMLElement>(null)

  // Tells the 3D scene how much of the screen is left for the party
  useEffect(() => {
    const measure = () => {
      const side = roomy.matches ? 1 : 0
      stage.covered = {
        top: (top.current?.offsetHeight ?? 0) + 44,
        bottom: (bottom.current?.offsetHeight ?? 0) + 4,
        left: side * 260,
        right: side * 310,
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(top.current!)
    observer.observe(bottom.current!)
    roomy.addEventListener('change', measure)
    return () => {
      observer.disconnect()
      roomy.removeEventListener('change', measure)
    }
  }, [])

  const toggle = (next: Sheet) => {
    audio.click()
    setSheet(sheet === next ? null : next)
  }
  return (
    <div className="pointer-events-none absolute inset-0 isolate flex select-none flex-col bg-[linear-gradient(rgb(8_18_36/0.55),transparent_22%,transparent_58%,rgb(8_18_36/0.8))]">
      <Loading />
      <header ref={top} className="flex items-center gap-2 max-sm:flex-wrap max-sm:justify-end px-4 pt-3 roomy:gap-3 roomy:px-6 roomy:pt-5">
        <h1 className="mr-auto"><Wordmark className="h-5 text-white roomy:h-8" /></h1>
        <Ping className="on-scene mr-1 text-sm roomy:text-base" />
        <Me />
        <Button aria-label="Agents" aria-pressed={sheet === 'agents'} className="px-3! roomy:hidden" onClick={() => toggle('agents')}><Icon name="agent" /></Button>
        <FriendsButton open={sheet === 'friends'} onClick={() => toggle('friends')} />
        <Button aria-label="Settings" aria-pressed={sheet === 'settings'} className="px-3!" onClick={() => toggle('settings')}><Icon name="settings" /></Button>
      </header>
      <Party onInvite={() => !roomy.matches && setSheet('friends')} />
      <main className="relative min-h-0 flex-1">
        <Notices />
        <Panel side="left" open={sheet === 'agents'}><Agents /></Panel>
        <Panel side="right" open={sheet === 'friends'} instead={sheet === 'settings'}><Friends /></Panel>
        {sheet === 'settings' && (
          <section aria-label="Settings" className="pointer-events-auto absolute inset-y-2 right-3 z-10 w-88 max-w-[calc(100%-1.5rem)] overflow-y-auto bg-ink/95 p-5 roomy:right-6 roomy:bottom-auto">
            <h2 className="mb-4 text-xl font-bold">Settings</h2>
            <SettingsPanel />
          </section>
        )}
      </main>
      <PlayBar ref={bottom} />
    </div>
  )
}

/** The first lead, until the island is there. index.html shows the same picture even earlier. */
function Loading() {
  const ready = useGame((state) => state.ready)
  const [gone, setGone] = useState(ready)
  if (gone) return null
  return (
    <div className={`loading -z-10 transition-opacity duration-500 ${ready ? 'opacity-0' : ''}`} onTransitionEnd={() => setGone(true)}>
      <img src="/ig_sxoo.webp" alt="" width={720} height={1440} style={{ width: 'auto' }} className="max-w-none" />
      <p className="on-scene condensed absolute left-4 top-20 text-4xl font-bold roomy:hidden" style={{ color: SKINS[LEADS[0]].color }}>{SKINS[LEADS[0]].name}</p>
    </div>
  )
}

type PanelProps = { side: 'left' | 'right'; open: boolean; instead?: boolean; children: React.ReactNode }
/** Beside the party where there is room, and opened with a button where there isn't. */
const Panel = ({ side, open, instead, children }: PanelProps) => (
  <div
    className={`pointer-events-auto absolute inset-y-2 z-10 w-72 overflow-y-auto tight:bg-ink/95 tight:p-4 ${side === 'left' ? 'left-3 roomy:left-6 roomy:w-56' : 'right-3 roomy:right-6'} ${open ? '' : 'hidden'} ${instead ? '' : 'roomy:block'}`}
  >
    {children}
  </div>
)

function Me() {
  const me = useGame((state) => state.me)
  const [editing, setEditing] = useState(false)
  const name = me?.name ?? online.look.name
  if (editing) {
    return (
      <form
        className="cut pointer-events-auto flex bg-white text-ink"
        onSubmit={(e) => {
          e.preventDefault()
          online.setLook({ name: String(new FormData(e.currentTarget).get('name')).trim() })
          setEditing(false)
        }}
      >
        <input
          autoFocus name="name" defaultValue={name} maxLength={16} aria-label="Your name" autoComplete="off" enterKeyHint="done"
          className="min-h-11 w-32 bg-transparent px-3 font-semibold outline-none roomy:w-44"
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        />
        <button aria-label="Save name" className="px-3 hover:bg-sun focus-visible:-outline-offset-4 focus-visible:outline-ink!"><Icon name="check" /></button>
      </form>
    )
  }
  return (
    <Button className="flex items-center gap-2.5 px-3! py-1 text-left" onClick={() => setEditing(true)} title="Change your name">
      <span>
        <span className="block leading-tight">{name || 'Choose a name'}{me && <span className="font-normal text-slate-300">#{me.tag}</span>}</span>
        {me && (
          <span className="flex items-center gap-1.5 text-xs font-normal text-slate-200 max-sm:hidden">
            Level {me.level}
            <span className="h-1 w-14 bg-white/25"><span className="block h-full bg-sun" style={{ width: `${me.progress * 100}%` }} /></span>
          </span>
        )}
      </span>
      <Icon name="edit" className="size-4 max-sm:hidden" />
    </Button>
  )
}

function FriendsButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const requests = useGame((state) => state.requests.length)
  return (
    <Button aria-label={requests ? `Friends, ${requests} new` : 'Friends'} aria-pressed={open} className="relative px-3! roomy:hidden" onClick={onClick}>
      <Icon name="friends" />
      {requests > 0 && <span className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-sun" />}
    </Button>
  )
}

/** Names above everyone's head, and places for more friends. */
function Party({ onInvite }: { onInvite: () => void }) {
  const lobby = useGame((state) => state.lobby)
  const ready = useGame((state) => state.ready)
  const [count, setCount] = useState(1)
  const labels = useRef<(HTMLDivElement | null)[]>([])

  useEffect(() => {
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      setCount(stage.spots.length || 1)
      stage.spots.forEach(({ x, y, width }, i) => {
        const label = labels.current[i]
        if (!label) return
        label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`
        label.style.width = `${width}px`
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  if (!ready || !lobby) return null
  const members = [...lobby.members].sort((a, b) => Number(b.id === lobby.you) - Number(a.id === lobby.you))
  const places = Math.min(count, placesIn(lobby.mode))
  // An odd number keeps you in the middle
  const free = Math.max(members.length, places === 4 ? 3 : places)
  return (
    <div className="absolute inset-0">
      {Array.from({ length: free }, (_, i) => (
        <div key={members[i]?.id ?? `free${i}`} ref={(label) => void (labels.current[i] = label)} className="absolute left-0 top-0 grid justify-items-center">
          {members[i] ? (
            <MemberLabel member={members[i]} host={members[i] === lobby.members[0]} you={i === 0} teams={MODES[lobby.mode].teams === 2 && members.length > 1} />
          ) : (
            <Button aria-label="Invite a friend" title="Invite a friend" className="mt-[35%] translate-y-full px-3! opacity-80 hover:opacity-100" onClick={() => {
              void copyInvite()
              onInvite()
            }}>
              <Icon name="plus" />
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

function MemberLabel({ member: { name, side, ready, playing }, host, you, teams }: { member: LobbyMember; host: boolean; you: boolean; teams: boolean }) {
  const state = playing ? 'In a match' : host ? 'Host' : ready ? 'Ready' : 'Not ready'
  return (
    <div className="on-scene max-w-full text-center leading-tight">
      <p className="truncate text-lg font-bold">{name}</p>
      <p className={`text-sm font-semibold ${ready ? 'text-[#7df0a0]' : ''}`}>
        {state}
        {teams && <span style={{ color: side ? '#ffb199' : '#9fdcff' }}> · Team {side + 1}</span>}
      </p>
      {teams && you && <button className="pointer-events-auto min-h-8 text-sm underline underline-offset-4 hover:text-sun" onClick={() => online.switchSide()}>Switch team</button>}
    </div>
  )
}

function Agents() {
  const faces = useGame((state) => state.faces)
  const me = useGame((state) => state.me)
  const ready = useGame((state) => state.ready)
  const skin: SkinId = ready ? me?.skin ?? online.look.skin : LEADS[0]
  return (
    <section aria-label="Your agent" className="roomy:pt-3">
      <h2 className="on-scene condensed text-5xl font-bold leading-none" style={{ color: SKINS[skin].color }}>{SKINS[skin].name}</h2>
      <p className="on-scene mt-1 text-lg">{SKINS[skin].role}</p>
      {ready && <div className="mt-3 grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Agents">
        {SKIN_IDS.map((id) => (
          <label key={id} title={SKINS[id].name} className={`cut cursor-pointer bg-ink/75 transition-colors hover:bg-slate-600 has-checked:bg-(--agent) has-focus-visible:bg-white ${LEADS.includes(id) ? 'col-span-3' : 'col-span-2'}`} style={{ '--agent': SKINS[id].color } as React.CSSProperties}>
            <input
              type="radio" name="agent" className="sr-only" checked={skin === id}
              onChange={() => {
                online.setLook({ skin: id })
                if (me) game.set({ me: { ...me, skin: id } })
                audio.draw()
              }}
            />
            <span className="block aspect-square">
              {faces && <img src={faces[id]} alt={SKINS[id].name} className="size-full" />}
            </span>
          </label>
        ))}
      </div>}
      {me && me.matches > 0 && (
        <p className="on-scene mt-4 tabular-nums">
          {me.matches} {me.matches === 1 ? 'match' : 'matches'}, {me.wins} won<br />{me.kills} {me.kills === 1 ? 'kill' : 'kills'}
        </p>
      )}
    </section>
  )
}

const STATUS = { online: 'Online', playing: 'In a match', offline: 'Offline' }
const ORDER = { online: 0, playing: 1, offline: 2 }

function Friends() {
  const friends = useGame((state) => state.friends)
  const requests = useGame((state) => state.requests)
  const connected = useGame((state) => state.online)
  const lobby = useGame((state) => state.lobby)
  const [adding, setAdding] = useState(false)
  const isHere = ({ id }: Friend) => lobby?.members.some(({ account }) => account === id) ?? false
  if (!connected) return null
  return (
    <section aria-label="Friends" className="roomy:bg-ink/80 roomy:p-4">
      <div className="flex items-center">
        <h2 className="mr-auto text-xl font-bold">Friends</h2>
        <Button look="quiet" aria-pressed={adding} className="-mr-2 flex items-center gap-1.5 px-2!" onClick={() => setAdding(!adding)}>
          <Icon name={adding ? 'close' : 'plus'} className="size-4" />{adding ? 'Close' : 'Add'}
        </Button>
      </div>
      {adding && <Entry label="Name and number" placeholder="Sam#1234" action="Add" maxLength={21} onEnter={(name) => online.addFriend(name)} />}
      <ul className="mt-2 flex flex-col">
        {requests.map((person) => (
          <FriendRow key={person.id} person={person} detail="Wants to be friends">
            <Button look="play" aria-label={`Accept ${person.name}`} className="px-3!" onClick={() => online.friend('acceptFriend', person.id)}><Icon name="check" /></Button>
            <Button look="quiet" aria-label={`Decline ${person.name}`} className="px-2!" onClick={() => online.friend('removeFriend', person.id)}><Icon name="close" /></Button>
          </FriendRow>
        ))}
        {[...friends].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name)).map((person) => (
          <FriendRow key={person.id} person={person} detail={isHere(person) ? 'In your lobby' : STATUS[person.status]}>
            {person.status === 'online' && !isHere(person) && (
              <Button className="px-3! text-sm" onClick={() => {
                online.friend('inviteFriend', person.id)
                online.notify(`${person.name} has been invited.`)
              }}>Invite</Button>
            )}
            {person.status === 'offline' && <RemoveFriend person={person} />}
          </FriendRow>
        ))}
      </ul>
      {friends.length + requests.length === 0 && !adding && (
        <p className="mt-1 text-slate-200">Nobody here yet. Add someone by name and number, or send them the link to your lobby.</p>
      )}
      <LobbyCode />
    </section>
  )
}

/** Asks once more before removing. */
function RemoveFriend({ person }: { person: Friend }) {
  const [sure, setSure] = useState(false)
  return (
    <Button look="quiet" aria-label={`Remove ${person.name}`} className="px-2! text-sm" onBlur={() => setSure(false)} onClick={() => (sure ? online.friend('removeFriend', person.id) : setSure(true))}>
      {sure ? 'Remove?' : <Icon name="close" className="size-4" />}
    </Button>
  )
}

function FriendRow({ person, detail, children }: { person: Friend; detail: string; children: React.ReactNode }) {
  const faces = useGame((state) => state.faces)
  return (
  <li className={`flex items-center gap-2.5 py-1.5 ${person.status === 'offline' ? 'text-slate-300' : ''}`}>
    <span className="cut size-10 shrink-0" style={{ background: SKINS[person.skin].color }}>
      {faces && <img src={faces[person.skin]} alt="" className="size-full" />}
    </span>
    <span className="mr-auto min-w-0 leading-tight">
      <span className="block truncate font-semibold">{person.name}</span>
      <span className={`text-sm ${person.status === 'online' ? 'text-[#7df0a0]' : ''}`}>{detail}</span>
    </span>
    {children}
  </li>
  )
}

function LobbyCode() {
  const lobby = useGame((state) => state.lobby)
  const [joining, setJoining] = useState(false)
  if (!lobby) return null
  return (
    <div className="mt-4 border-t border-white/20 pt-3">
      <div className="flex items-center gap-2">
        <p className="mr-auto leading-tight">Lobby code<b className="block select-text text-2xl tracking-wider">{lobby.code}</b></p>
        <Button className="flex items-center gap-2 bg-white/15!" onClick={() => void copyInvite()}><Icon name="link" />Copy link</Button>
      </div>
      <div className="mt-1 flex gap-1">
        <Button look="quiet" className="-ml-2 px-2! text-sm" aria-expanded={joining} onClick={() => setJoining(!joining)}>Join another lobby</Button>
        {lobby.members.length > 1 && <Button look="quiet" className="px-2! text-sm" onClick={() => online.joinLobby(null)}>Leave this one</Button>}
      </div>
      {joining && <Entry label="Code of the other lobby" placeholder="ABCDE" action="Join" maxLength={5} onEnter={(code) => online.joinLobby(code.toUpperCase())} />}
    </div>
  )
}

type EntryProps = { label: string; placeholder: string; action: string; maxLength: number; onEnter: (text: string) => void }
function Entry({ label, placeholder, action, maxLength, onEnter }: EntryProps) {
  return (
    <form
      className="cut mt-1 flex bg-white text-ink"
      onSubmit={(e) => {
        e.preventDefault()
        const text = String(new FormData(e.currentTarget).get('text')).trim()
        if (!text) return
        onEnter(text)
        e.currentTarget.reset()
      }}
    >
      <input autoFocus name="text" aria-label={label} placeholder={placeholder} maxLength={maxLength} autoComplete="off" className="min-h-11 w-0 flex-1 bg-transparent px-3 font-semibold outline-none placeholder:font-normal placeholder:text-slate-600" />
      <button className="bg-sun px-4 font-semibold hover:bg-ink hover:text-white focus-visible:-outline-offset-4 focus-visible:outline-ink!">{action}</button>
    </form>
  )
}

async function copyInvite() {
  const { lobby } = game.get()
  if (!lobby) return
  const link = `${location.origin}/?lobby=${lobby.code}`
  try {
    await navigator.clipboard.writeText(link)
    online.notify(location.hostname === 'localhost' ? 'Link copied. It only works on this computer until the game is online.' : 'Link copied. Send it to a friend.')
  } catch {
    // The clipboard is off limits on pages without https
    online.notify(`Send this to a friend: ${link}`)
  }
}

/** Invitations, and short answers from the server. */
function Notices() {
  const invites = useGame((state) => state.invites)
  const notices = useGame((state) => state.notices)
  return (
    <div role="status" className="absolute inset-x-0 top-2 z-20 flex flex-col items-center gap-2 px-3">
      {invites.map(({ from, code }) => (
        <div key={code} className="cut pointer-events-auto flex max-w-full items-center gap-2 bg-white py-1.5 pl-4 pr-1.5 text-ink">
          <p><b>{from}</b> invites you to play</p>
          <Button look="play" onClick={() => online.joinLobby(code)}>Join</Button>
          <button aria-label="Dismiss" className="grid size-11 place-items-center hover:bg-slate-200" onClick={() => game.set({ invites: invites.filter((other) => other.code !== code) })}><Icon name="close" /></button>
        </div>
      ))}
      {notices.map(({ key, message }) => <p key={key} className="cut pointer-events-auto max-w-full select-text break-words bg-white px-4 py-2.5 text-ink">{message}</p>)}
    </div>
  )
}

const practise = () => {
  audio.click()
  game.set({ screen: 'practice' })
  void controls.capture()
}

function PlayBar({ ref }: { ref: React.Ref<HTMLElement> }) {
  const lobby = useGame((state) => state.lobby)
  const ready = useGame((state) => state.ready)
  const progress = useProgress((state) => state.progress)
  const host = lobby !== null && lobby.members[0].id === lobby.you
  return (
    <footer ref={ref} className="flex items-end gap-3 px-4 pb-3 max-sm:flex-col max-sm:items-stretch roomy:px-6 roomy:pb-6">
      <div className="min-w-0 flex-1">
        {!ready ? (
          <div role="status" className="max-w-sm text-lg">
            {progress < 100 ? 'Loading the island' : 'Preparing the island'}
            <div className="mt-2 h-1.5 bg-white/25"><div className="h-full bg-sun transition-[width]" style={{ width: `${progress}%` }} /></div>
          </div>
        ) : lobby ? <Modes editable={host && !lobby.searching} /> : (
          <p role="status" className="on-scene max-w-md text-lg">Can’t reach the game server. Trying again every few seconds. You can practise in the meantime.</p>
        )}
      </div>
      <div className="flex shrink-0 items-stretch gap-2">
        {!lobby?.searching && <Button disabled={!ready} className="max-sm:order-2" onClick={practise}>Practice</Button>}
        <PlayButton />
      </div>
    </footer>
  )
}

function Modes({ editable }: { editable: boolean }) {
  const lobby = useGame((state) => state.lobby)!
  const { mode, open } = lobby
  return (
    <>
      <div role="radiogroup" aria-label="Mode" className="-ml-2 flex flex-wrap items-baseline">
        {(Object.keys(MODES) as ModeId[]).map((id) => (
          <label key={id} className={`on-scene condensed pointer-events-auto px-2 text-2xl font-bold uppercase leading-tight has-focus-visible:outline-2 roomy:text-4xl ${mode === id ? 'text-sun' : editable ? 'cursor-pointer text-white/75 hover:text-white' : 'hidden'}`}>
            <input type="radio" name="mode" className="sr-only" disabled={!editable} checked={mode === id} onChange={() => {
              audio.click()
              online.setup(id, open)
            }} />
            {MODES[id].name}
          </label>
        ))}
      </div>
      <p className="on-scene mt-0.5 max-sm:text-sm">
        {MODES[mode].description}{' '}
        {editable ? (
          <button className="pointer-events-auto min-h-8 underline underline-offset-4 hover:text-sun" onClick={() => online.setup(mode, !open)}>
            {open ? 'Other players can join' : 'Only your lobby and bots'}
          </button>
        ) : open ? 'Other players can join.' : 'Only your lobby and bots.'}
      </p>
    </>
  )
}

const bigButton = 'condensed min-h-14 min-w-44 flex-1 text-3xl uppercase tracking-wide roomy:min-h-20 roomy:min-w-64 roomy:text-5xl'

function PlayButton() {
  const lobby = useGame((state) => state.lobby)
  const loaded = useGame((state) => state.ready)
  if (!lobby) return <Button look="play" disabled className={bigButton}>Play</Button>
  if (lobby.searching) return <Searching />
  const [host, ...others] = lobby.members
  const me = lobby.members.find(({ id }) => id === lobby.you)!
  if (me !== host) {
    return (
      <Button look={me.ready ? 'plain' : 'play'} disabled={!loaded} className={bigButton} onClick={() => {
        audio.click()
        online.setReady(!me.ready)
      }}>
        {me.ready ? 'Not ready' : 'Ready'}
      </Button>
    )
  }
  const slow = others.find(({ ready, playing }) => playing || !ready)
  const reason = lobby.members.length > placesIn(lobby.mode) ? `Too many players for ${MODES[lobby.mode].name}` : slow && `Waiting for ${slow.name}`
  return (
    <div className="flex flex-1 flex-col gap-1 text-center">
      {reason && <p className="on-scene text-sm">{reason}</p>}
      <Button look="play" disabled={!loaded || reason !== undefined} className={bigButton} onClick={() => {
        audio.click()
        online.play()
      }}>
        Play
      </Button>
    </div>
  )
}

function Searching() {
  const queue = useGame((state) => state.queue)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((before) => before + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="flex flex-1 items-center gap-4 bg-ink/85 py-2 pl-5 pr-2">
      <p role="timer" className="condensed text-3xl font-bold tabular-nums text-sun roomy:text-5xl">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p>
      <p role="status" className="mr-auto leading-tight">
        Finding a match
        {queue && <span className="block text-sm tabular-nums text-slate-200">{queue.players} of {queue.needed} players, bots join in {queue.startsIn} s</span>}
      </p>
      <Button className="bg-white/15!" onClick={() => online.stopSearching()}>Cancel</Button>
    </div>
  )
}
