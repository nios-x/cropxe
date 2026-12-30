import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { AGENTS_LITE_URL, AGENTS_URL, agents, readAgents } from './agents'
import { Characters } from './Characters'
import { GlooWalls } from './glooWalls'
import { GroundLoot } from './groundLoot'
import { GunRig } from './GunRig'
import { useGuns } from './guns'
import { LiteLoader } from './lite'
import { countDownload } from './loading'
import { LobbyStage } from './LobbyStage'
import { LocalPlayer } from './localPlayer'
import { online } from './online'
import { takePictures } from './pictures'
import { Player } from './Player'
import { buildLiteScenery, buildScenery } from './scenery'
import { CollisionWorld } from './shared/collisionWorld'
import { MAP_POSITION, MAP_URL } from './shared/constants'
import { buildCollisionWorld } from './shared/playerPhysics'
import { useSettings } from './settings'
import { game } from './store'
import { Sun } from './Sun'
import { WeaponFx } from './weaponFx'
import { Ziplines } from './Ziplines'
import { ZoneWall } from './ZoneWall'

const ICE = new THREE.Color('#8fe3ff')
const UP = new THREE.Vector3(0, 1, 0)

export function Scene() {
  const { graphics } = useSettings()
  const low = graphics === 'low'
  const gltf = useLoader(low ? LiteLoader : GLTFLoader, MAP_URL, undefined, countDownload('map'))
  const guns = useGuns()
  const [people, lite] = useLoader(GLTFLoader, [AGENTS_URL, AGENTS_LITE_URL], undefined, countDownload('agents'))
  agents.far ??= readAgents(people.scene)
  agents.lite ??= readAgents(lite.scene)
  const scenery = useMemo(() => (low ? buildLiteScenery : buildScenery)(gltf.scene, MAP_POSITION), [gltf, low])
  const { world, local, fx, walls } = useMemo(() => {
    const world = new CollisionWorld(buildCollisionWorld(gltf.scene, MAP_POSITION))
    const local = new LocalPlayer(world)
    const fx = new WeaponFx(world)
    const walls = new GlooWalls(world)
    // In a match the server decides what happens to walls
    fx.onWallHit = (solid, damage) => {
      if (game.get().screen === 'practice') walls.damage(solid, damage)
    }
    walls.onShatter = (center) => fx.shatter(center, ICE)
    walls.onRaise = (base) => fx.pulse({ point: base, normal: UP }, ICE)
    return { world, local, fx, walls }
  }, [gltf])

  useEffect(
    () =>
      online.listen((message) => {
        if (message.t === 'wall') walls.add(message.id, message)
        if (message.t === 'wallHealth') walls.setHealth(message.id, message.health)
        if (message.t === 'round') {
          walls.clear()
          fx.clear()
        }
      }),
    [fx, walls],
  )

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
      <GroundLoot guns={guns.others} />
      <Player local={local} walls={walls} world={world} />
      <Characters fx={fx} world={world} local={local} guns={guns.others} />
      <LobbyStage guns={guns.others} world={world} />
      <GunRig fx={fx} walls={walls} local={local} guns={guns.own} />
    </>
  )
}
