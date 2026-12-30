import { useGame } from './store'

const COLORS = ['#5ee787', '#ffd23d', '#ff7a6e']

/** 0 is good, 2 is laggy. */
const levelOf = (ping: number) => (ping > 160 ? 2 : ping > 80 ? 1 : 0)
export const pingColor = (ping: number) => COLORS[levelOf(ping)]

/** Round trip to the server: green is good, red is laggy. */
export function Ping({ className = '' }: { className?: string }) {
  const online = useGame((state) => state.online)
  const ping = useGame((state) => state.ping)
  const level = online ? levelOf(ping) : 2
  return (
    <p className={`flex items-center gap-2 whitespace-nowrap font-semibold tabular-nums ${className}`} title="Time a message takes to the game server and back">
      <svg viewBox="0 0 16 14" className="h-3.5 w-4" aria-hidden="true">
        {[0, 1, 2].map((bar) => (
          <rect key={bar} x={bar * 5.5} y={9 - bar * 4.5} width="4" height={5 + bar * 4.5} fill={online && bar <= 2 - level ? COLORS[level] : 'rgb(255 255 255 / 0.3)'} />
        ))}
      </svg>
      {online ? `${ping} ms` : 'Offline'}
    </p>
  )
}
