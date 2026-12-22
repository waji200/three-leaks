import * as THREE from 'three'
import { summary, watchLeaks } from '../src/index.js'

const $ = (id) => document.getElementById(id)
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true })
renderer.setPixelRatio(Math.min(2, devicePixelRatio))
const scene = new THREE.Scene()
scene.background = new THREE.Color('#0b1026')
scene.fog = new THREE.Fog('#0b1026', 9, 24)
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60)
camera.position.set(0, 0, 13)

const watch = watchLeaks(renderer, { after: 700, every: 250, log: false })

const COLORS = ['#ff9a4d', '#ffc857', '#ff7461', '#ffe3a3', '#f56b8b']
/** Paper with ribs and light from inside, painted on a canvas. */
function paper(color) {
  const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 })
  const x = c.getContext('2d')
  const glow = x.createLinearGradient(0, 0, 0, 512)
  glow.addColorStop(0, '#5a2a1c'); glow.addColorStop(0.35, color); glow.addColorStop(0.7, '#fff3d6'); glow.addColorStop(1, color)
  x.fillStyle = glow
  x.fillRect(0, 0, 512, 512)
  x.strokeStyle = '#7a35202e'
  x.lineWidth = 5
  for (let y = 0; y < 512; y += 32) { x.beginPath(); x.moveTo(0, y); x.lineTo(512, y); x.stroke() }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
function lantern(i) {
  const color = COLORS[Math.floor(Math.random() * COLORS.length)]
  const profile = Array.from({ length: 24 }, (_, k) => { const a = (k / 23) * Math.PI; return new THREE.Vector2(0.18 + Math.sin(a) ** 0.6 * (0.55 + (i % 3) * 0.12), Math.cos(a) * -0.85) })
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), new THREE.MeshBasicMaterial({ map: paper(color), side: THREE.DoubleSide }))
  mesh.name = 'Lantern'
  const a = i * 2.4 + Math.random()
  mesh.position.set(Math.cos(a) * (2.5 + Math.random() * 5), -5 - Math.random() * 5, Math.sin(a) * 4 - 2)
  mesh.userData.speed = 0.7 + Math.random() * 0.6
  return mesh
}

const shelf = new THREE.Group()
shelf.name = 'Shop'
scene.add(shelf)
for (let i = 0; i < 22; i++) { const l = lantern(i); l.position.y = Math.random() * 9 - 4.5; shelf.add(l) }

let n = 22
function restock() {
  for (const old of shelf.children.slice(0, 3)) {
    shelf.remove(old)
    if ($('dispose').checked) {
      old.geometry.dispose()
      old.material.map.dispose()
      old.material.dispose()
    }
  }
  for (let i = 0; i < 3; i++) shelf.add(lantern(n++))
}
setInterval(restock, 1000)
$('clean').onclick = () => { watch.look(); watch.clean(); tell() }

function tell() {
  const { leaks } = watch
  $('used').textContent = `${shelf.children.length * 2} things`
  $('held').textContent = `${renderer.info.memory.geometries + renderer.info.memory.textures} things`
  document.body.classList.toggle('leaking', leaks.length > 0)
  $('said').textContent = leaks.length ? summary(leaks) : 'three-leaks: nothing left behind'
}
setInterval(tell, 300)

const size = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.position.x = innerWidth > 900 ? -2.4 : 0; camera.updateProjectionMatrix() }
addEventListener('resize', size)
size()
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
let before = performance.now()
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - before) / 1000)
  before = now
  if (!still) for (const l of shelf.children) { l.position.y += l.userData.speed * dt; l.rotation.y += dt * 0.2; if (l.position.y > 7) l.position.y = -7 }
  renderer.render(scene, camera)
})
