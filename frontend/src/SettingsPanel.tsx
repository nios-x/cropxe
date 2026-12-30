import { useState } from 'react'
import { audio } from './audio'
import { isTouch, settings, useSettings, type Graphics } from './settings'
import { game, useGame } from './store'

const LEVELS: Record<Graphics, string> = {
  extreme: 'Bounced light, sun shafts and sea reflections. Needs a strong graphics card',
  high: 'Every usual effect',
  medium: 'No glow, softer shadows',
  low: 'No shaders or shadows. For phones and slow computers',
}

/** Volume, mouse and graphics. Used in the lobby and while paused. */
export function SettingsPanel() {
  const { graphics, sensitivity } = useSettings()
  const inMatch = useGame((state) => state.screen === 'match')
  const [volume, setVolume] = useState(audio.volume)
  return (
    <div className="flex flex-col gap-4">
      <Slider
        label="Volume" value={volume} min={0} max={1} text={String(Math.round(volume * 100))}
        onChange={(value) => {
          audio.setVolume(value)
          setVolume(value)
          audio.click()
        }}
      />
      <Slider
        label={isTouch ? 'Turning speed' : 'Mouse speed'} value={sensitivity} min={0.2} max={3} text={sensitivity.toFixed(2)}
        onChange={(value) => settings.set({ sensitivity: value })}
      />
      <fieldset disabled={inMatch}>
        <legend>Graphics</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          {(Object.keys(LEVELS) as Graphics[]).map((level) => (
            <label key={level} className="cut cursor-pointer bg-white/10 py-2.5 text-center font-semibold hover:bg-white/20 has-checked:bg-white has-checked:text-ink has-disabled:cursor-default has-focus-visible:outline-2 has-focus-visible:-outline-offset-4">
              <input
                type="radio" name="graphics" className="sr-only" checked={graphics === level}
                onChange={() => {
                  game.set({ ready: false })
                  settings.set({ graphics: level })
                }}
              />
              {level}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-slate-300">{inMatch ? 'Can be changed after the match.' : `${LEVELS[graphics]}.`}</p>
      </fieldset>
    </div>
  )
}

type SliderProps = { label: string; value: number; min: number; max: number; text: string; onChange: (value: number) => void }
const Slider = ({ label, value, min, max, text, onChange }: SliderProps) => (
  <label className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3">
    {label}
    <input type="range" min={min} max={max} step={0.05} value={value} className="h-6 min-w-0" onChange={(e) => onChange(e.target.valueAsNumber)} />
    <span className="text-right tabular-nums">{text}</span>
  </label>
)
