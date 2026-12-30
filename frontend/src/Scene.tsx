import { use, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { agents, readAgents } from './agents'
import { Characters } from './Characters'
import { FuelBarrels } from './fuelBarrels'
import { GlooWalls } from './glooWalls'
import { GroundLoot } from './groundLoot'
import { GunRig } from './GunRig'
import { useGuns } from './guns'
import { JumpPads } from './JumpPads'
import { LobbyStage } from './LobbyStage'
import { LocalPlayer } from './localPlayer'
import { loadModels } from './models'
import { online } from './online'
import { takePictures } from './pictures'
import { Player } from './Player'
import { buildLiteScenery, buildScenery } from './scenery'
import { CollisionWorld } from './shared/collisionWorld'
import { MAP_POSITION } from './shared/constants'
import { buildCollisionWorld } from './shared/playerPhysics'
import { useSettings } from './settings'
import { game } from './store'
import { Sun } from './Sun'
import { SupplyDrops } from './SupplyDrops'
import { shake } from './view'
import { WeaponFx } from './weaponFx'
import { Ziplines } from './Ziplines'
import { ZoneWall } from './ZoneWall'

const ICE = new THREE.Color('#8fe3ff')
const UP = new THREE.Vector3(0, 1, 0)

export function Scene() {
  const { graphics } = useSettings()
  const low = graphics === 'low'
  const models = use(loadModels(low))
  const gltf = models.map
  const guns = useGuns(models.guns)
  agents.far ??= readAgents(models.agents.scene)
  agents.lite ??= readAgents(models.agentsLite.scene)
  const scenery = useMemo(() => (low ? buildLiteScenery : buildScenery)(gltf.scene, MAP_POSITION), [gltf, low])
  const { world, local, fx, walls, barrels } = useMemo(() => {
    const world = new CollisionWorld(buildCollisionWorld(gltf.scene, MAP_POSITION))
    const local = new LocalPlayer(world)
    const fx = new WeaponFx(world)
    const walls = new GlooWalls(world)
    const barrels = new FuelBarrels(world)
    barrels.onExplode = (center) => {
      fx.explode(center)
      shake.power = Math.max(shake.power, 1 - center.distanceTo(local.seen) / 28)
    }
    // In a match the server decides what happens to walls
    fx.onWallHit = (solid, damage) => {
      if (game.get().screen !== 'practice') return
      walls.damage(solid, damage)
      barrels.damage(solid, damage)
    }
    walls.onShatter = (center) => fx.shatter(center, ICE)
    walls.onRaise = (base) => fx.pulse({ point: base, normal: UP }, ICE)
    return { world, local, fx, walls, barrels }
  }, [gltf])

  useEffect(
    () =>
      online.listen((message) => {
        if (message.t === 'wall') walls.add(message.id, message)
        if (message.t === 'wallHealth') walls.setHealth(message.id, message.health)
        if (message.t === 'barrel') barrels.explode(message.id)
        if (message.t === 'round') {
          barrels.reset()
          walls.clear()
          fx.clear()
        }
      }),
    [barrels, fx, walls],
  )
  // All of them are back when a match is over
  useEffect(() => {
    let { screen } = game.get()
    return game.subscribe(() => {
      if (screen !== game.get().screen) barrels.reset()
      screen = game.get().screen
    })
  }, [barrels])

  const frames = useRef(0)
  useFrame(({ gl, scene, camera }) => {
    if (frames.current > 4) scenery.userData.cull?.(camera)
    if (++frames.current === 1) game.set({ ready: false })
    if (frames.current === 2) takePictures(gl, scene, guns.others)
    if (frames.current === 4) game.set({ ready: true })
  })

  return (
    <>
      <primitive object={scenery} />
      <Sun />
      <ZoneWall />
      <Ziplines />
      <JumpPads />
      <primitive object={barrels.mesh} />
      <SupplyDrops fx={fx} />
      <GroundLoot guns={guns.others} />
      <Player local={local} walls={walls} world={world} />
      <Characters fx={fx} world={world} local={local} guns={guns.others} />
      <LobbyStage guns={guns.others} world={world} />
      <GunRig fx={fx} walls={walls} local={local} guns={guns.own} />
    </>
  )
}
