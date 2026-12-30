// Only for the server, which has no copy of three: it has to use the same one as the shared code.
export * as THREE from 'three'
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
export { Capsule } from 'three/examples/jsm/math/Capsule.js'
export type { Octree } from 'three/examples/jsm/math/Octree.js'
