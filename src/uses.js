/**
 * @typedef {'geometry' | 'material' | 'texture' | 'instances' | 'skeleton'} Kind
 * @typedef {(resource: any, kind: Kind, where: string) => void} Visit
 */

/** Every texture that a material holds, also the ones in uniforms. @param {any} material @returns {[string, any][]} */
export function texturesOf(material) {
  /** @type {[string, any][]} */
  const out = []
  for (const [key, value] of Object.entries(material)) if (value?.isTexture) out.push([key, value])
  for (const [key, uniform] of Object.entries(material.uniforms ?? {})) {
    for (const value of [uniform?.value].flat()) if (value?.isTexture) out.push([key, value])
  }
  return out
}

/** A name that you would recognise: "House / Door", or the kind of thing it is. @param {any} object */
export function pathOf(object) {
  /** @type {string[]} */
  const names = []
  for (let o = object; o && !o.isScene; o = o.parent) if (o.name || o === object) names.unshift(o.name || o.type)
  return names.slice(-4).join(' / ')
}

/** Call `visit` for everything on the GPU that this scene uses. @param {any} scene @param {Visit} visit */
export function eachUse(scene, visit) {
  const textures = (/** @type {any} */ material, /** @type {string} */ where) => { for (const [key, t] of texturesOf(material)) visit(t, 'texture', `${where}, ${key}`) }
  if (scene.background?.isTexture) visit(scene.background, 'texture', 'the background')
  if (scene.environment?.isTexture) visit(scene.environment, 'texture', 'the environment')
  if (scene.overrideMaterial) visit(scene.overrideMaterial, 'material', 'overrideMaterial')
  scene.traverse((/** @type {any} */ o) => {
    if (!o.geometry && !o.material) return
    const where = pathOf(o)
    if (o.geometry) visit(o.geometry, 'geometry', where)
    for (const m of [o.material, o.customDepthMaterial, o.customDistanceMaterial].flat()) {
      if (!m) continue
      visit(m, 'material', where)
      textures(m, where)
    }
    if (o.isInstancedMesh) visit(o, 'instances', where)
    if (o.skeleton) visit(o.skeleton, 'skeleton', where)
  })
}
