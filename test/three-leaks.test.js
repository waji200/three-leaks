import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { summary, watchLeaks } from '../src/index.js'
import { eachUse } from '../src/uses.js'
import { geometrySize, textureSize } from '../src/size.js'

/** Counts, and listens for `dispose` the way three.js does when it uploads something. */
const fakeRenderer = () => ({
  calls: 0,
  uploads: true,
  render(/** @type {any} */ scene) {
    this.calls++
    if (this.uploads) eachUse(scene, (resource) => resource.addEventListener?.('dispose', upload))
  },
})
const upload = () => {}
/** @param {object} [options] */
function setup(options = {}) {
  const renderer = fakeRenderer()
  const watch = watchLeaks(renderer, { after: 0, every: 0, log: false, ...options })
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera()
  return { renderer, watch, scene, draw: () => renderer.render(scene, camera) }
}
const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms))
const kinds = (/** @type {any} */ watch) => watch.leaks.map((/** @type {any} */ l) => l.kind).sort()

test('finds what was removed and not disposed, with its place in the scene', async () => {
  const { watch, scene, draw, renderer } = setup()
  const house = new THREE.Group()
  house.name = 'House'
  const map = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64)
  const door = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map }))
  door.name = 'Door'
  house.add(door)
  scene.add(house)
  draw()
  assert.equal(watch.leaks.length, 0)
  scene.remove(house)
  await wait(2)
  draw()
  assert.deepEqual(kinds(watch), ['geometry', 'material', 'texture'])
  assert.equal(watch.leaks[0].kind, 'texture')
  assert.equal(watch.leaks[0].bytes, 64 * 64 * 4)
  assert.equal(watch.leaks[0].where, 'House / Door, map')
  assert.equal(renderer.calls, 2)

  door.geometry.dispose()
  door.material.dispose()
  assert.deepEqual(kinds(watch), ['texture'])
  assert.equal(watch.clean(), 1)
  assert.equal(watch.leaks.length, 0)
})

test('says nothing about things that are shared, disposed, hidden or back again', async () => {
  const { watch, scene, draw } = setup()
  const geometry = new THREE.BoxGeometry()
  const material = new THREE.MeshBasicMaterial()
  const [a, b] = [new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material)]
  scene.add(a, b)
  draw()
  scene.remove(a)
  b.visible = false
  await wait(2)
  draw()
  assert.equal(watch.leaks.length, 0)
  scene.remove(b)
  await wait(2)
  draw()
  assert.equal(watch.leaks.length, 2)
  scene.add(a)
  draw()
  assert.equal(watch.leaks.length, 0)
  scene.remove(a)
  geometry.dispose()
  material.dispose()
  await wait(2)
  draw()
  assert.equal(watch.leaks.length, 0)
})

test('gives things time to come back', async () => {
  const { watch, scene, draw } = setup({ after: 40 })
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
  scene.add(mesh)
  draw()
  scene.remove(mesh)
  draw()
  assert.equal(watch.leaks.length, 0)
  await wait(50)
  draw()
  assert.equal(watch.leaks.length, 2)
})

test('knows about uniforms, instances, skeletons, backgrounds and more than one scene', async () => {
  const { watch, scene, draw, renderer } = setup()
  const texture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1)
  const plane = new THREE.PlaneGeometry()
  scene.background = texture()
  scene.add(new THREE.Mesh(plane, new THREE.ShaderMaterial({ uniforms: { one: { value: texture() }, many: { value: [texture(), texture()] } } })))
  scene.add(new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial(), 10))
  const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
  skinned.bind(new THREE.Skeleton([new THREE.Bone()]))
  scene.add(skinned)
  const other = new THREE.Scene()
  other.add(new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshBasicMaterial()))
  draw()
  renderer.render(other, null)
  scene.clear()
  scene.background = null
  await wait(2)
  draw()
  renderer.render(other, null)
  assert.deepEqual(kinds(watch), ['geometry', 'geometry', 'instances', 'material', 'material', 'material', 'skeleton', 'texture', 'texture', 'texture', 'texture'])
  watch.clean()
  assert.equal(watch.leaks.length, 0)
})

test('ignore, onLeak and stop', async () => {
  /** @type {string[]} */
  const told = []
  const { watch, scene, draw, renderer } = setup({ ignore: (/** @type {any} */ r) => r.name === 'cached', onLeak: (/** @type {any} */ l) => told.push(l.kind) })
  const original = Object.getOwnPropertyDescriptor(fakeRenderer(), 'render')
  const geometry = new THREE.BoxGeometry()
  geometry.name = 'cached'
  scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()))
  draw()
  scene.clear()
  await wait(2)
  draw()
  draw()
  assert.deepEqual(told, ['material'])
  watch.stop()
  assert.equal(renderer.render.toString(), original?.value.toString())
})

test('leaves out what never reached the GPU', async () => {
  const { watch, scene, draw, renderer } = setup()
  renderer.uploads = false
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()))
  draw()
  scene.clear()
  await wait(2)
  draw()
  assert.equal(watch.leaks.length, 0)
})

test('estimates sizes', () => {
  assert.equal(geometrySize(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(30), 3))), 120)
  const shared = new THREE.InterleavedBuffer(new Float32Array(60), 6)
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.InterleavedBufferAttribute(shared, 3, 0)).setAttribute('normal', new THREE.InterleavedBufferAttribute(shared, 3, 3))
  assert.equal(geometrySize(g), 240)
  assert.equal(textureSize(Object.assign(new THREE.Texture(), { image: { width: 1024, height: 1024 } })), Math.round(1024 * 1024 * 4 * 4 / 3))
})

test('sums up what it found', () => {
  const leak = (/** @type {any} */ o) => ({ kind: 'texture', name: '', type: '', where: 'Room', bytes: 2_000_000, resource: null, ...o })
  assert.equal(summary([leak({}), leak({}), leak({ kind: 'material', bytes: 0 })]), [
    'three-leaks: 3 things left the scene but not the GPU, about 4.0 MB', '  2 textures last seen in "Room", 4.0 MB', '  1 material last seen in "Room"', '  Call dispose() on them when you remove them.'].join('\n'))
})
