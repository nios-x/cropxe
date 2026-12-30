import { useEffect } from 'react'
import { AdaptiveResolution } from './AdaptiveResolution'
import { Canvas } from '@react-three/fiber'
import { Effects } from './Effects'
import { SIMPLE_SKY } from './environment'
import { LITE_FOG } from './lite'
import { Home } from './Home'
import { Hud } from './Hud'
import { online } from './online'
import { Results } from './Results'
import { Scene } from './Scene'
import { isRich, useSettings } from './settings'
import { isInGame, useGame } from './store'

export default function App() {
  const screen = useGame((state) => state.screen)

  const { graphics } = useSettings()
  const low = graphics === 'low'
  useEffect(() => online.start(), [])

  return (
    <div className="relative h-dvh overflow-hidden bg-slate-900 font-sans text-white">
      {/* The key starts over with another quality, as everything is built for one of them */}
      <Canvas key={graphics} flat={low} gl={{ antialias: false, powerPreference: 'high-performance' }} shadows={low ? false : 'percentage'} dpr={isRich(graphics) ? [1, 2] : low ? 1 : [1, 1.25]} camera={{ position: [125, 42, 0], fov: 75, far: 12000 }}>
        <hemisphereLight args={['#bfe0ff', '#8a7a5c', graphics === 'extreme' ? 0.9 : isRich(graphics) ? 1.35 : 1.5]} />
        <Scene />
        {low ? (
          <>
            <color attach="background" args={[SIMPLE_SKY]} />
            <fog attach="fog" args={[SIMPLE_SKY, ...LITE_FOG]} />
            <AdaptiveResolution />
          </>
        ) : (
          <>
            <Effects />
            <AdaptiveResolution />
          </>
        )}
      </Canvas>
      {isInGame(screen) && <Hud />}
      {screen === 'home' && <Home />}
      {screen === 'results' && <Results />}
    </div>
  )
}
