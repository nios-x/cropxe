import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { AGENTS_NEAR_URL, agents, readAgents } from './agents'
import { AT_EASE, Character } from './character'
import type { GunModel } from './gunModel'
import { online } from './online'
import { takeFaces } from './pictures'
import { settings } from './settings'
import type { CollisionWorld } from './shared/collisionWorld'
import { WEAPONS } from './shared/weapons'
import { stage } from './stage'
import { game, useGame } from './store'

const ARRIVE = 1.5 // how far someone turns round as they arrive

/** Everyone in your lobby, standing next to each other. */
export function LobbyStage({ guns, world }: { guns: GunModel[]; world: CollisionWorld }) {
  const gl = useThree((state) => state.gl)
  const ready = useGame((state) => state.ready)
  const line = useMemo(() => ({
    group: new THREE.Group(),
    people: new Map<number, { body: Character; turn: number; x: number }>(),
    floorAt: (x: number, z: number) => world.rayIntersect(new THREE.Ray(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0)))?.position.y ?? stage.floor,
  }), [world])

  // The detailed agents are a large file, so they follow once everything else is there
  useEffect(() => {
    if (!ready || agents.near || settings.get().graphics === 'low') return
    new GLTFLoader().loadAsync(AGENTS_NEAR_URL).then(
      ({ scene }) => {
        agents.near = readAgents(scene)
        takeFaces(gl, guns)
      },
      () => {}, // the simpler ones will do
    )
  }, [ready, gl, guns])

  useFrame((_, delta) => {
    const { screen, lobby } = game.get()
    line.group.visible = screen === 'home'
    if (screen !== 'home') return
    const members = lobby
      ? [...lobby.members].sort((a, b) => Number(b.id === lobby.you) - Number(a.id === lobby.you))
      : [{ id: -1, skin: online.look.skin }]
    for (const [id, { body }] of line.people) {
      if (members.some((member) => member.id === id && member.skin === body.skin)) continue
      line.group.remove(body.root)
      line.people.delete(id)
    }
    members.forEach(({ id, skin }, i) => {
      const offset = stage.spots[i]?.offset ?? 0
      let person = line.people.get(id)
      if (!person) {
        person = { body: new Character('', skin, null, guns), turn: ARRIVE, x: offset }
        line.people.set(id, person)
        line.group.add(person.body.root)
      }
      person.turn *= Math.exp(-6 * delta)
      person.x += (offset - person.x) * (1 - Math.exp(-8 * delta))
      const yaw = Math.PI - offset * 0.12 + 0.35 + person.turn
      const step = Math.abs(offset) * 0.22 // those at the sides stand further back
      // Everyone looks at you, whichever way they stand
      person.body.gaze = { pitch: 0.02, yaw: (Math.PI - offset * 0.12 - yaw) * 0.85 }
      const x = stage.x + person.x
      const z = stage.z - step
      const floor = line.floorAt(x, z)
      person.body.update(
        { ...AT_EASE, id, x, y: floor + 2, z, yaw, pitch: -0.55, weapon: Math.abs(id * 5) % WEAPONS.length },
        floor, delta, 0,
      )
    })
  })

  return <primitive object={line.group} />
}
