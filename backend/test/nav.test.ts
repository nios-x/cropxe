import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Nav } from '../src/nav.ts'
import { nav, world } from './helpers.ts'

test('a saved survey of the map gives exactly the same places and routes', () => {
  const again = new Nav(world, nav.saved)
  assert.ok(nav.size > 1000)
  // Compares all of the private parts too
  assert.deepEqual(again, nav)
  const [from, to] = [nav.randomCell(() => 0.1), nav.randomCell(() => 0.9)]
  assert.deepEqual(again.path(from, to), nav.path(from, to))
})
