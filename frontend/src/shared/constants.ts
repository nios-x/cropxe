export const SEA_LEVEL = -1.1

export const MAP_URL = '/battle_guy.glb'
/** The map's main ground sits at y = -162.05 inside the file; lift it to y = 0. */
export const MAP_POSITION: [number, number, number] = [0, 162.05, 0]
export const PRACTICE_SPAWN: [number, number, number] = [0, 2.1, 8]

/** Movement and weapons advance in fixed steps, so server and client get the same results. */
export const TICK = 1 / 60
export const MAX_HEALTH = 100
/** Remote players are drawn this far in the past (ms), so there is always a next position. */
export const INTERPOLATION_DELAY = 100
export const HEADSHOT = 1.5
export const ORB_SPLASH_RADIUS = 3
export const WALLS_PER_PLAYER = 5
/** How high above the island a battleground round begins. */
export const DROP_HEIGHT = 82
export const LOBBY_SIZE = 8
export const WALL_HEALTH = 100
