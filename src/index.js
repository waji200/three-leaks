import { geometrySize, say, textureSize } from './size.js'
import { eachUse } from './uses.js'

/**
 * @typedef {import('./uses.js').Kind} Kind
 * @typedef {{ kind: Kind, name: string, type: string, where: string, bytes: number, resource: any }} Leak
 * @typedef {{
 *   after?: number,
 *   every?: number,
 *   ignore?: (resource: any, kind: Kind) => boolean,
 *   onLeak?: (leak: Leak) => void,
 *   log?: boolean,
 * }} Options
 */

/**
 * Watch a renderer. Something is a leak when it was drawn, is gone from every scene, and was never disposed.
 * @param {{ render: Function, info?: any }} renderer
 * @param {Options} [options] `after`: milliseconds out of the scene before it counts, 3000 unless you say so.
 *   `every`: how many milliseconds between looks, 500 unless you say so.
 */
export function watchLeaks(renderer, { after = 3000, every = 500, ignore = () => false, onLeak, log = true } = {}) {
  /** @type {Map<any, { kind: Kind, where: string, seen: number, told: boolean, stop: () => void }>} */
  const known = new Map()
  const original = renderer.render
  /** Scenes drawn since the last look. A renderer often draws more than one. @type {Set<any>} */
  let scenes = new Set()
  let last = -Infinity
  /** @type {Leak[]} */
  let fresh = []

  /** @param {any} resource @param {Kind} kind @param {string} where @param {number} now */
  const note = (resource, kind, where, now) => {
    const k = known.get(resource)
    if (k) { k.seen = now; k.where = where; k.told = false; return }
    if (ignore(resource, kind)) return
    const gone = () => { known.delete(resource) }
    if (typeof resource.addEventListener === 'function') {
      resource.addEventListener('dispose', gone)
      known.set(resource, { kind, where, seen: now, told: false, stop: () => resource.removeEventListener('dispose', gone) })
    } else if (typeof resource.dispose === 'function') {
      // skeletons have dispose() and no event
      const dispose = resource.dispose
      resource.dispose = function (/** @type {any[]} */ ...args) { gone(); delete resource.dispose; return dispose.apply(this, args) }
      known.set(resource, { kind, where, seen: now, told: false, stop: () => { delete resource.dispose } })
    }
  }

  /** @param {any} resource @returns {Leak} */
  const describe = (resource) => {
    const { kind, where } = /** @type {{ kind: Kind, where: string }} */ (known.get(resource))
    const bytes = kind === 'geometry' ? geometrySize(resource) : kind === 'texture' ? textureSize(resource) : kind === 'instances' ? resource.instanceMatrix?.array?.byteLength ?? 0 : 0
    return { kind, name: resource.name || '', type: resource.type && typeof resource.type === 'string' ? resource.type : resource.constructor?.name ?? kind, where, bytes, resource }
  }

  const look = (now = performance.now()) => {
    last = now
    for (const scene of scenes) eachUse(scene, (resource, kind, where) => note(resource, kind, where, now))
    scenes = new Set()
    for (const [resource, k] of known) {
      if (k.told || now - k.seen <= after || !uploaded(resource)) continue
      k.told = true
      const leak = describe(resource)
      fresh.push(leak)
      onLeak?.(leak)
    }
    if (log && fresh.length) {
      console.warn(summary(fresh))
      fresh = []
    }
  }

  renderer.render = function (/** @type {any} */ scene, /** @type {any[]} */ ...rest) {
    const result = original.call(this, scene, ...rest)
    if (scene) scenes.add(scene.isScene ? scene : rootOf(scene))
    const now = performance.now()
    if (now - last >= every) look(now)
    return result
  }

  const current = () => [...known].filter(([, k]) => k.told).map(([resource]) => describe(resource))
  return {
    /** Everything that is leaking right now, biggest first. */
    get leaks() { return current().sort((a, b) => b.bytes - a.bytes) },
    /** Look now instead of waiting for the next frame. */
    look,
    /** Print what is leaking as a table. */
    report() {
      const leaks = current().sort((a, b) => b.bytes - a.bytes)
      if (!leaks.length) console.log('three-leaks: nothing left behind')
      else console.table(leaks.map((l) => ({ what: l.kind, type: l.type, name: l.name, 'last seen in': l.where, size: say(l.bytes) })))
      const memory = renderer.info?.memory
      if (memory) console.log(`three-leaks: the renderer holds ${memory.geometries} geometries and ${memory.textures} textures`)
      return leaks
    },
    /** Dispose of everything that is leaking. For finding out, not for shipping. */
    clean() {
      const leaks = current()
      for (const l of leaks) l.resource.dispose()
      return leaks.length
    },
    /** Put the renderer back the way it was. */
    stop() {
      renderer.render = original
      for (const k of known.values()) k.stop()
      known.clear()
    },
  }
}

/**
 * three.js listens for `dispose` on everything it puts on the GPU, so a second listener beside ours means it got there.
 * Something that stayed out of view all along never did. @param {any} resource
 */
const uploaded = (resource) => (resource._listeners?.dispose?.length ?? 2) > 1

/** @param {any} object */
const rootOf = (object) => { while (object.parent) object = object.parent; return object }

/** @param {Leak[]} leaks */
export function summary(leaks) {
  /** @type {Map<string, { n: number, bytes: number, kind: Kind, where: string }>} */
  const groups = new Map()
  for (const l of leaks) {
    const key = `${l.kind} ${l.where}`
    const g = groups.get(key) ?? { n: 0, bytes: 0, kind: l.kind, where: l.where }
    g.n++
    g.bytes += l.bytes
    groups.set(key, g)
  }
  const sorted = [...groups.values()].sort((a, b) => b.bytes - a.bytes)
  const total = leaks.reduce((n, l) => n + l.bytes, 0)
  const word = { geometry: ['geometry', 'geometries'], material: ['material', 'materials'], texture: ['texture', 'textures'], instances: ['instanced mesh', 'instanced meshes'], skeleton: ['skeleton', 'skeletons'] }
  return [
    `three-leaks: ${leaks.length} thing${leaks.length === 1 ? '' : 's'} left the scene but not the GPU${total ? `, about ${say(total)}` : ''}`,
    ...sorted.slice(0, 10).map((g) => `  ${g.n} ${word[g.kind][g.n === 1 ? 0 : 1]} last seen in "${g.where}"${g.bytes ? `, ${say(g.bytes)}` : ''}`),
    ...(sorted.length > 10 ? [`  and ${sorted.length - 10} more`] : []),
    '  Call dispose() on them when you remove them.',
  ].join('\n')
}
