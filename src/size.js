// Roughly how much memory something takes on the GPU, in bytes.

/** @param {any} geometry */
export function geometrySize(geometry) {
  const buffers = new Set()
  const add = (/** @type {any} */ a) => { if (a) buffers.add(a.isInterleavedBufferAttribute ? a.data.array : a.array) }
  for (const a of Object.values(geometry.attributes ?? {})) add(a)
  for (const list of Object.values(geometry.morphAttributes ?? {})) for (const a of /** @type {any[]} */ (list)) add(a)
  add(geometry.index)
  let bytes = 0
  for (const b of buffers) bytes += b?.byteLength ?? 0
  return bytes
}

/** @param {any} texture */
export function textureSize(texture) {
  if (texture.isCompressedTexture && texture.mipmaps?.length) return texture.mipmaps.reduce((/** @type {number} */ n, /** @type {any} */ m) => n + (m.data?.byteLength ?? 0), 0)
  const images = Array.isArray(texture.image) ? texture.image : [texture.image]
  let bytes = 0
  for (const image of images) {
    if (!image) continue
    if (image.data?.byteLength) { bytes += image.data.byteLength; continue }
    const width = image.videoWidth ?? image.naturalWidth ?? image.width ?? 0
    const height = image.videoHeight ?? image.naturalHeight ?? image.height ?? 0
    bytes += width * height * (image.depth ?? 1) * 4 * (texture.type === 1015 ? 4 : texture.type === 1016 ? 2 : 1) // float, half float
  }
  // the smaller copies for far away add a third
  const mips = texture.generateMipmaps && texture.minFilter !== 1003 && texture.minFilter !== 1006
  return Math.round(mips ? bytes * (4 / 3) : bytes)
}

/** @param {number} bytes */
export const say = (bytes) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : bytes >= 1e3 ? `${Math.round(bytes / 1e3)} KB` : `${bytes} bytes`)
