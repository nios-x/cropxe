import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'

const CHECK_EVERY = 0.9 // seconds
const TOO_SLOW = 45
const SMOOTH = 57
const SMALLEST = 0.5

/** Draws fewer pixels while the frame rate is low, and more again once there is room. */
export function AdaptiveResolution() {
  const setDpr = useThree((state) => state.setDpr)
  /** As sharp as this quality gets on this screen. */
  const most = useThree((state) => state.viewport.initialDpr)
  const s = useRef({ time: 0, frames: 0, scale: 1, smooth: 0, before: 0, useless: 0, wait: 3 })

  useFrame(({ viewport }, delta) => {
    const state = s.current
    if (delta > 0.5) return // the tab was in the background
    state.time += delta
    state.frames++
    if (state.time < CHECK_EVERY) return
    const fps = state.frames / state.time
    state.time = state.frames = 0
    if (state.wait-- > 0) return
    state.wait = 0

    if (fps < TOO_SLOW && state.scale > SMALLEST) {
      // Fewer pixels don't help if it is the processor that is busy
      state.useless = state.before > 0 && fps < state.before * 1.06 ? state.useless + 1 : 0
      state.before = fps
      if (state.useless >= 2) Object.assign(state, { scale: Math.min(1, state.scale + 0.3), before: 0, useless: 0, wait: 25 })
      else state.scale = Math.max(SMALLEST, state.scale - 0.15)
      state.smooth = 0
    } else if (fps > SMOOTH && state.scale < 1) {
      state.before = 0
      if (++state.smooth >= 6) {
        state.scale = Math.min(1, state.scale + 0.1)
        state.smooth = 0
      }
    } else state.smooth = 0
    const dpr = state.scale * most
    if (Math.abs(viewport.dpr - dpr) > 0.01) setDpr(dpr)
  })

  return null
}
