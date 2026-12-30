import { online } from './online'
import { isTouch } from './settings'
import { SAYINGS } from './shared/sayings'
import { useGame } from './store'
import { ENEMY, FRIEND } from './teamColors'

/** What people have just said, and the list of things you can say. */
export function Talk() {
  const chat = useGame((state) => state.chat)
  const talking = useGame((state) => state.talking)
  const players = useGame((state) => state.players)
  const you = useGame((state) => state.you)
  return (
    <div className={`absolute left-4 flex flex-col gap-1.5 text-sm ${isTouch ? 'top-52' : 'top-[17.5rem]'}`}>
      {talking && (
        <ul className="grid w-52 gap-px bg-ink/85 py-1.5 font-semibold" aria-label="Say something">
          {SAYINGS.map((saying, i) => (
            <li key={saying}>
              <button className="pointer-events-auto flex w-full items-center gap-2.5 px-3 py-1 text-left hover:bg-white/15 active:bg-white/25" onClick={() => online.say(i)}>
                {!isTouch && <kbd className="w-5 bg-white text-center font-sans text-xs font-bold leading-5 text-ink">{i + 1}</kbd>}{saying}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ol role="status" className="flex flex-col items-start gap-1">
        {chat.map(({ key, by, text }) => (
          <li key={key} className="whitespace-pre bg-ink/65 px-2.5 py-1">
            <b style={{ color: by === you ? '#ffffff' : players[by]?.team === players[you]?.team ? FRIEND : ENEMY }}>{by === you ? 'You' : players[by]?.name}</b> {text}
          </li>
        ))}
      </ol>
    </div>
  )
}
