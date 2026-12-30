import * as THREE from 'three'

/** Gives a shape one colour, so that shapes of different colours can be merged into one. */
export function paint(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const { r, g, b } = new THREE.Color(color)
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  flat.deleteAttribute('uv')
  const colors = new Float32Array(flat.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i)
  return flat.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

export const paintedMaterial = (low: boolean, options: THREE.MeshStandardMaterialParameters = {}) =>
  low ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, ...options })
