import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react'

const LOOKS = {
  /** The one thing to do here. */
  play: 'bg-sun bg-linear-to-br from-[#ffe14d] via-[#ffb52e] to-[#ff7a1a] text-ink hover:bg-white hover:bg-none active:translate-y-px disabled:bg-slate-600 disabled:bg-none disabled:text-slate-200',
  plain: 'bg-ink/80 text-white hover:bg-slate-700 active:translate-y-px aria-pressed:bg-white aria-pressed:text-ink disabled:text-slate-400',
  quiet: 'text-slate-200 hover:bg-white/15 hover:text-white',
}
type Look = { look?: keyof typeof LOOKS }
type Props = ButtonHTMLAttributes<HTMLButtonElement> & Look
const BUTTON = 'cut pointer-events-auto min-h-11 px-4 font-semibold transition-colors duration-150'

export const Button = ({ look = 'plain', className = '', ...props }: Props) => (
  <button type="button" className={`${BUTTON} disabled:cursor-default ${LOOKS[look]} ${className}`} {...props} />
)

/** A link that looks like a button. */
export const ButtonLink = ({ look = 'plain', className = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & Look) => (
  <a className={`${BUTTON} ${LOOKS[look]} ${className}`} {...props} />
)

const ICONS = {
  settings: 'M4 7h9m5 0h2M4 17h2m5 0h9M15.5 4.5v5m-7 5v5',
  friends: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-3.5 2.5-6 6-6s6 2.500 6 6m1-9.500a3 3 0 0 0 0-6M18 14.500c2 .8 3 2.800 3 5.500',
  download: 'M12 4v11m-5-4.500 5 5 5-5M4 20h16',
  swap: 'M7 4v15m0 0-3-3m3 3 3-3M17 20V5m0 0-3 3m3-3 3 3',
  link: 'M10 14l4-4M8.500 11 6 13.500a3.200 3.200 0 0 0 4.500 4.500l2.500-2.500M15.500 13l2.500-2.500A3.200 3.200 0 0 0 13.500 6L11 8.500',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12.500 4.500 4.500L19 7.500',
  close: 'm6 6 12 12M18 6 6 18',
  edit: 'm5 19 1-4L16 5l3 3L9 18l-4 1Z',
  pause: 'M9 5v14M15 5v14',
  agent: 'M12 11.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.500 20.500c.5-4 3.500-6.500 7.500-6.500s7 2.500 7.500 6.500',
  jump: 'M12 19V6m-6 5.500L12 5.500l6 6',
  crouch: 'M12 5v13m-6-5.500 6 6 6-6',
  aim: 'M12 3v5m0 8v5M3 12h5m8 0h5M12 12h.01',
  reload: 'M19 12a7 7 0 1 1-2.200-5.100M19 4v4.500h-4.500',
  wall: 'M4 19V8l4-3 4 3 4-3 4 3v11H4Zm0-5.500h16M12 8v5.500M8 13.500V19m8-5.500V19',
  zip: 'M3 6l18 5M12 8.500v5M8 21l1-7h6l1 7M9 14l3-4 3 4',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0ZM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 3v4m-4 2h8',
  knife: 'M20 4 10.500 13.500l2 2C17 12 20 8 20 4ZM8.500 12.500l4.500 4.500M9.500 15.500 5 20',
  power: 'M13 3 5 13.500h6L10 21l8-10.500h-6Z',
  chat: 'M4 5h16v11h-9l-4 4v-4H4Z',
  flag: 'M6 21V4h12l-3 4 3 4H6',
  crate: 'M4 8h16v11H4Zm0 0 3-4h10l3 4M12 8v11',
  fire: 'M12 12m-6 0a6 6 0 1 0 12 0 6 6 0 1 0-12 0M12 12m-1.500 0a1.500 1.500 0 1 0 3 0 1.500 1.500 0 1 0-3 0',
}
export type IconName = keyof typeof ICONS

export const Icon = ({ name, className = 'size-5' }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
)

/** The small letters look different: this o has a dot in it, like a sight. */
export const Wordmark = ({ className }: { className: string }) => (
  <span role="img" aria-label="Cropxe" className={`wordmark ${className}`}>CRoPXe</span>
)
