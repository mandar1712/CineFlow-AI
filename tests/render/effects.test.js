// Colour looks, vignette and film grain: the filter strings are checked by running them
// through FFmpeg on synthetic frames and measuring the pixels (not just the text).

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { LOOKS } from '../../shared/plan.js'
import { LOOK_FILTERS, effectFilters } from '../../shared/render/graph.js'
import { createMediaTools, runTool } from '../../server/services/ffmpeg.js'

const status = await createMediaTools({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' }).getStatus()
const hasFfmpeg = status.ffmpeg.available
const W = 160
const H = 120

/** Renders 2 frames of a flat colour through the filters; returns RGB bytes of each frame. */
async function frames(colour, filters) {
  const chain = ['format=yuv420p', ...filters, 'format=rgb24'].join(',')
  const { stdout } = await runTool('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${colour}:s=${W}x${H}:r=30`, '-frames:v', '2', '-vf', chain, '-f', 'rawvideo', 'pipe:1'], { timeoutMs: 30_000, binary: true })
  const bytes = stdout
  const size = W * H * 3
  return [bytes.subarray(0, size), bytes.subarray(size, size * 2)]
}

/** Average RGB of a w×h box at (x, y). */
function average(frame, x, y, w, h) {
  const sum = [0, 0, 0]
  for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) for (let c = 0; c < 3; c += 1) sum[c] += frame[(j * W + i) * 3 + c]
  return sum.map((v) => v / (w * h))
}

function stddev(frame) {
  let sum = 0
  let sq = 0
  const n = frame.length / 3
  for (let p = 0; p < n; p += 1) {
    const g = frame[p * 3 + 1]
    sum += g
    sq += g * g
  }
  return Math.sqrt(sq / n - (sum / n) ** 2)
}

const centre = (frame) => average(frame, W / 2 - 8, H / 2 - 8, 16, 16)

describe('effect filter strings', () => {
  it('maps every look, and only bounded numbers, to filters', () => {
    for (const look of LOOKS) assert.ok(Array.isArray(LOOK_FILTERS[look.id]), look.id)
    assert.deepEqual(effectFilters({}), [])
    assert.deepEqual(effectFilters({ look: 'none', vignette: 0, grain: 0 }), [])
    assert.deepEqual(effectFilters({ look: 'drawtext=text=x', vignette: 'max', grain: -1 }), [], 'unknown or invalid values add nothing')
    assert.deepEqual(effectFilters({ vignette: 7, grain: 9 }), ['vignette=angle=0.8', 'noise=c0s=18:c0f=t'], 'strengths are clamped to 1')
    assert.deepEqual(effectFilters({ vignette: 0.5, grain: 0.5 }), ['vignette=angle=0.525', 'noise=c0s=11:c0f=t'])
  })
})

describe('effects as rendered by FFmpeg', { skip: !hasFfmpeg && 'FFmpeg not available' }, () => {
  it('warm and cool shift the colour balance in opposite directions', async () => {
    const [base] = await frames('0x808080', [])
    const [warm] = await frames('0x808080', effectFilters({ look: 'warm' }))
    const [cool] = await frames('0x808080', effectFilters({ look: 'cool' }))
    const [r0, , b0] = centre(base)
    const [rw, , bw] = centre(warm)
    const [rc, , bc] = centre(cool)
    assert.ok(Math.abs(r0 - b0) < 3, 'grey starts neutral')
    assert.ok(rw - bw > 15, `warm: red above blue (${rw.toFixed(0)} vs ${bw.toFixed(0)})`)
    assert.ok(bc - rc > 15, `cool: blue above red (${bc.toFixed(0)} vs ${rc.toFixed(0)})`)
  })

  it('noir removes colour and raises contrast', async () => {
    const [colour] = await frames('0xc05030', effectFilters({ look: 'noir' }))
    const [r, g, b] = centre(colour)
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 4, `no colour left (${[r, g, b].map(Math.round)})`)
    const [dark] = await frames('0x404040', effectFilters({ look: 'noir' }))
    const [light] = await frames('0xc0c0c0', effectFilters({ look: 'noir' }))
    assert.ok(centre(light)[1] - centre(dark)[1] > 0xc0 - 0x40, 'wider spread between dark and light greys')
  })

  it('teal & orange makes shadows teal and highlights orange; vintage changes the colours', async () => {
    const [shadow] = await frames('0x303030', effectFilters({ look: 'teal-orange' }))
    const [highlight] = await frames('0xd0d0d0', effectFilters({ look: 'teal-orange' }))
    assert.ok(centre(shadow)[2] > centre(shadow)[0] + 5, `shadows lean blue ${centre(shadow).map(Math.round)}`)
    assert.ok(centre(highlight)[0] > centre(highlight)[2] + 5, `highlights lean orange ${centre(highlight).map(Math.round)}`)
    const [plain] = await frames('0x808080', [])
    const [vintage] = await frames('0x808080', effectFilters({ look: 'vintage' }))
    const difference = centre(vintage).reduce((sum, v, i) => sum + Math.abs(v - centre(plain)[i]), 0)
    assert.ok(difference > 15, `vintage changes the colours (${difference.toFixed(0)})`)
  })

  it('vignette darkens the corners, more when stronger', async () => {
    const corner = (frame) => average(frame, 0, 0, 12, 12)[1]
    const [soft] = await frames('0xb0b0b0', effectFilters({ vignette: 0.3 }))
    const [strong] = await frames('0xb0b0b0', effectFilters({ vignette: 1 }))
    assert.ok(centre(soft)[1] - corner(soft) > 10, `soft vignette (${centre(soft)[1].toFixed(0)} vs ${corner(soft).toFixed(0)})`)
    assert.ok(corner(strong) < corner(soft) - 10, 'a stronger vignette is darker in the corners')
    assert.ok(Math.abs(centre(strong)[1] - 0xb0) < 8, 'the centre is unchanged')
  })

  it('film grain adds noise that changes from frame to frame', async () => {
    const [flat] = await frames('0x808080', [])
    const [a, b] = await frames('0x808080', effectFilters({ grain: 0.5 }))
    const [heavy] = await frames('0x808080', effectFilters({ grain: 1 }))
    assert.ok(stddev(flat) < 0.5)
    assert.ok(stddev(a) > 2, `grain visible (σ=${stddev(a).toFixed(1)})`)
    assert.ok(stddev(heavy) > stddev(a), 'heavier grain is stronger')
    assert.ok(!a.equals(b), 'temporal: each frame has new grain')
  })

  it('grain is brightness noise, not colour noise, and keeps the look', async () => {
    const tint = (frame) => {
      let total = 0
      for (let p = 0; p < frame.length; p += 3) total += Math.abs(frame[p] - frame[p + 1]) + Math.abs(frame[p + 2] - frame[p + 1])
      return total / (frame.length / 3)
    }
    const [grey] = await frames('0x808080', effectFilters({ grain: 1 }))
    assert.ok(tint(grey) < 3, `no colour speckles (${tint(grey).toFixed(1)})`)
    const [all] = await frames('0x808080', effectFilters({ look: 'warm', vignette: 0.5, grain: 1 }))
    const [r, , b] = centre(all)
    assert.ok(r - b > 15, `the warm look survives vignette and grain (${Math.round(r)} vs ${Math.round(b)})`)
  })
})
