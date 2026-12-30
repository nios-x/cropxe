import { CHALLENGE_XP, challenge } from './shared/challenges'
import type { Profile } from './shared/protocol'
import { Icon } from './ui'

/** The three challenges of today, and how far you are. */
export function Daily({ daily: { done, streak }, className = '' }: { daily: Profile['daily']; className?: string }) {
  return (
    <section aria-label="Daily challenges" className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold">Today</h2>
        <p className="text-xs text-slate-300">{streak > 1 ? `${streak} days in a row` : `${CHALLENGE_XP} XP each`}</p>
      </div>
      <ul className="mt-1.5 grid gap-1.5 text-sm">
        {done.map(({ id, count }) => {
          const { goal, text } = challenge(id)
          const complete = count >= goal
          return (
            <li key={id} className={complete ? 'text-[#7df0a0]' : ''}>
              <span className="flex items-center justify-between gap-2">
                {text}
                {complete ? <Icon name="check" className="size-4" /> : <span className="tabular-nums text-slate-300">{count}/{goal}</span>}
              </span>
              <span className="mt-0.5 block h-1 bg-white/20"><span className={`block h-full transition-[width] duration-700 ${complete ? 'bg-[#4ade80]' : 'bg-sun'}`} style={{ width: `${(count / goal) * 100}%` }} /></span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
