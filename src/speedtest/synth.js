// Synthetic test media for the device speed test: photos drawn on a canvas and a short
// generated music track. No real photos or music are used.

function canvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

async function toJpeg(c) {
  if (c.convertToBlob) return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.9))
}

/** `count` detailed test photos (alternating landscape and portrait, like a phone gallery). */
export async function makeTestPhotos(count = 8) {
  const photos = []
  for (let i = 0; i < count; i += 1) {
    const portrait = i % 3 === 1
    const width = portrait ? 1800 : 2400
    const height = portrait ? 2400 : 1600
    const c = canvas(width, height)
    const ctx = c.getContext('2d')
    const hue = (i * 47) % 360
    const gradient = ctx.createLinearGradient(0, 0, width, height)
    gradient.addColorStop(0, `hsl(${hue}, 70%, 55%)`)
    gradient.addColorStop(1, `hsl(${(hue + 90) % 360}, 60%, 25%)`)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, height)
    // Detail, so the encoder has real work to do.
    for (let k = 0; k < 60; k += 1) {
      ctx.fillStyle = `hsla(${(hue + k * 13) % 360}, 80%, ${40 + (k % 5) * 10}%, 0.35)`
      ctx.beginPath()
      ctx.arc(((k * 397) % width), ((k * 211 + i * 97) % height), 40 + ((k * 53) % 180), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'
    ctx.lineWidth = 3
    for (let x = 0; x < width; x += 120) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x + height / 3, height)
      ctx.stroke()
    }
    ctx.fillStyle = 'white'
    ctx.font = `bold ${Math.round(height / 5)}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(i + 1), width / 2, height / 2)
    photos.push({ blob: await toJpeg(c), width, height })
  }
  return photos
}

/** A `seconds`-long WAV with a 120 BPM beat and a simple chord (44.1 kHz, 16-bit, mono). */
export function makeTestMusic(seconds = 20) {
  const rate = 44100
  const n = rate * seconds
  const buffer = new ArrayBuffer(44 + n * 2)
  const view = new DataView(buffer)
  const text = (offset, s) => [...s].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + n * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i += 1) {
    const t = i / rate
    const beat = t % 0.5
    const kick = Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-beat * 30)) * beat) * Math.exp(-beat * 12)
    const chord = 0.12 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t))
    const sample = Math.max(-1, Math.min(1, 0.6 * kick + chord))
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}
