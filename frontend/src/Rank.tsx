import { rankOf } from './shared/ranks'

/** A shield that gains wings and a star as the rank goes up, with a pip for every division. */
export function RankBadge({ rating, className = 'size-6' }: { rating: number; className?: string }) {
  const { name, color, tier, division } = rankOf(rating)
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} role="img" aria-label={name}>
      {tier >= 2 && <path d="M8 9 1.500 5.500 3 13l5 3.500ZM24 9l6.500-3.500L29 13l-5 3.500Z" fill={color} opacity="0.75" />}
      {tier >= 4 && <path d="M8 18l-5-2.500L5 21l4 2ZM24 18l5-2.500L27 21l-4 2Z" fill={color} opacity="0.55" />}
      <path d="M16 2.500 25.500 6v11.500L16 29.500 6.500 17.500V6Z" fill={color} />
      <path d="M16 5.500 23 8v8.700L16 25.800 9 16.700V8Z" fill="#0b1526" />
      {division === 0
        ? <path d="m16 8 2.100 4.600 5 .5-3.800 3.300 1.200 4.900L16 18.700l-4.500 2.600 1.200-4.900-3.800-3.300 5-.5Z" fill={color} />
        : Array.from({ length: division }, (_, i) => (
          <path key={i} d="m11 14 5-3.500 5 3.500" transform={`translate(0 ${(i - (division - 1) / 2) * 4.400 + 1.200})`} stroke={color} strokeWidth="2.400" fill="none" />
        ))}
    </svg>
  )
}

/** Name of the rank and the way to the next one. */
export function RankProgress({ rating, before, className = '' }: { rating: number; before?: number; className?: string }) {
  const { name, color, points, needed } = rankOf(rating)
  const change = before === undefined ? null : rating - before
  const news = before !== undefined && rankOf(before).name !== name && (rating > before ? 'Rank up' : 'Rank down')
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <RankBadge rating={rating} className="size-11" />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2 leading-tight">
          <b className="text-lg" style={{ color }}>{name}</b>
          {news && <span className="font-semibold">{news}</span>}
          <span className="ml-auto tabular-nums">
            {change !== null && <b className={change < 0 ? 'text-[#ff8a7f]' : 'text-[#7df0a0]'}>{change < 0 ? '-' : '+'}{Math.abs(change)} </b>}
            {points}{needed && ` / ${needed}`}
          </span>
        </p>
        <span className="mt-1.5 block h-1.5 bg-white/25"><span className="block h-full transition-[width] duration-700" style={{ width: `${needed ? (points / needed) * 100 : 100}%`, background: color }} /></span>
      </div>
    </div>
  )
}
