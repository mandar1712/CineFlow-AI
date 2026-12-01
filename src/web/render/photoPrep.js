// Prepares photos for the in-browser renderer. The browser's own image decoder (fast, and it
// applies EXIF orientation) cover-crops each photo to exactly the size FFmpeg would scale it to,
// so FFmpeg.wasm never has to decode a full 12-megapixel photo. That saves a lot of memory and
// time on phones, and gives the same framing as the desktop renderer (centred cover crop).

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

async function canvasToJpeg(canvas, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: 'image/jpeg', quality })
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo.'))), 'image/jpeg', quality))
}

/**
 * Decodes a photo and cover-crops it (centred) to width × height.
 * @returns {Promise<Uint8Array>} JPEG bytes
 */
export async function preparePhoto(blob, width, height, quality = 0.9) {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  try {
    const scale = Math.max(width / bitmap.width, height / bitmap.height)
    const sw = width / scale
    const sh = height / scale
    const canvas = makeCanvas(width, height)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, width, height)
    const jpeg = await canvasToJpeg(canvas, quality)
    return new Uint8Array(await jpeg.arrayBuffer())
  } finally {
    bitmap.close()
  }
}
