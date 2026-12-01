import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { generatePlan, setTransition } from '../../shared/director/index.js'
import { createProject, normalizeProject } from '../../shared/project.js'
import {
  CHUNK_SIZE,
  XFADE_TRANSITIONS,
  chunkArgs,
  chunkGraph,
  chunkTimeline,
  finalArgs,
  finalGraph,
  frameTimeline,
  joinSegments,
  letterboxBar,
  motionExpressions,
  parseProgressFrame,
} from '../../shared/render/graph.js'
import { PLAN_TRANSITIONS } from '../../shared/plan.js'

function makeProject({ photos = 20, duration = 30, instructions = 'Start slowly, then a fast beat drop with mixed transitions. Add letterboxing. Add the title "Goa: it\'s on" at the start.', aspectRatio = '9:16', resolution = '1080p' } = {}) {
  const base = createProject({ id: 'p1', now: 1, name: 'Render' })
  return normalizeProject({
    ...base,
    output: { ...base.output, durationPreset: 'custom', customDuration: duration, aspectRatio, resolution },
    director: { ...base.director, instructions, transitions: 'dynamic' },
    photos: Array.from({ length: photos }, (_, i) => ({ id: `photo-${i}`, name: `${i}.jpg`, size: 1, width: 4000, height: 3000 })),
    music: { id: 'music-1', name: 'song.mp3', size: 1, duration: 400 },
  })
}

describe('frameTimeline', () => {
  it('covers exactly duration × fps frames, with overlaps equal to the transitions', () => {
    const plan = generatePlan(makeProject(), { now: 0 })
    const timeline = frameTimeline(plan)
    assert.equal(timeline.total, 900)
    assert.equal(timeline.clips[0].startFrame, 0)
    assert.equal(timeline.clips.at(-1).endFrame, 900)
    let covered = timeline.clips[0].frames
    timeline.clips.slice(1).forEach((item) => {
      assert.equal(item.startFrame, timeline.clips[item.index - 1].endFrame - item.overlap)
      if (item.clip.transition.type === 'cut') assert.equal(item.overlap, 0)
      else assert.ok(Math.abs(item.overlap - item.clip.transition.duration * 30) <= 1, `overlap ${item.overlap} vs ${item.clip.transition.duration}s`)
      covered += item.frames - item.overlap
    })
    assert.equal(covered, 900)
  })

  it('works for every duration, ratio and resolution the app offers', () => {
    for (const duration of [5, 15, 30, 61, 300]) for (const aspectRatio of ['9:16', '16:9', '1:1']) {
      const plan = generatePlan(makeProject({ duration, aspectRatio, photos: 30 }), { now: 0 })
      const timeline = frameTimeline(plan)
      assert.equal(timeline.total, duration * 30)
      const chunks = chunkTimeline(timeline)
      assert.doesNotThrow(() => finalGraph(plan, timeline, chunks, { hasMusic: true }))
      chunks.forEach((chunk) => assert.doesNotThrow(() => chunkGraph(timeline, chunk, plan.output)))
    }
  })
})

describe('chunking', () => {
  it('splits into chunks of at most CHUNK_SIZE clips that rebuild the full length', () => {
    const plan = generatePlan(makeProject({ photos: 30 }), { now: 0 })
    const timeline = frameTimeline(plan)
    const chunks = chunkTimeline(timeline)
    assert.equal(chunks.length, Math.ceil(30 / CHUNK_SIZE))
    assert.ok(chunks.every((c) => c.items.length <= CHUNK_SIZE))
    const rebuilt = chunks.reduce((sum, c, i) => sum + c.frames - (i === 0 ? 0 : c.overlap), 0)
    assert.equal(rebuilt, timeline.total)
    chunks.slice(1).forEach((c, i) => assert.equal(c.startFrame, chunks[i].endFrame - c.overlap))
  })
})

describe('graphs', () => {
  const project = makeProject()
  const plan = generatePlan(project, { now: 0 })
  const timeline = frameTimeline(plan)
  const chunks = chunkTimeline(timeline)

  it('animates each photo with zoompan and joins clips with xfade or concat', () => {
    const graph = chunkGraph(timeline, chunks[1], plan.output)
    const items = chunks[1].items
    assert.equal((graph.match(/zoompan=/g) ?? []).length, items.length)
    const xfades = (graph.match(/xfade=/g) ?? []).length
    const concats = (graph.match(/concat=/g) ?? []).length
    assert.equal(xfades + concats, items.length - 1)
    assert.equal(xfades, items.slice(1).filter((i) => i.overlap > 0).length)
    assert.match(graph, /\[v\]$/)
    assert.match(graph, /s=1080x1920:fps=30/)
  })

  it('maps every plan transition to an xfade transition', () => {
    for (const t of PLAN_TRANSITIONS) if (t.id !== 'cut') assert.ok(XFADE_TRANSITIONS[t.id], t.id)
    let edited = plan
    const types = PLAN_TRANSITIONS.filter((t) => t.id !== 'cut').map((t) => t.id)
    for (let i = 1; i < edited.clips.length && i <= types.length; i += 1) {
      try {
        edited = setTransition(edited, i, { type: types[i - 1], duration: 0.2 }, project)
      } catch {
        // some clips are too short for 0.2 s; ignore
      }
    }
    const t2 = frameTimeline(edited)
    const all = chunkTimeline(t2).map((c) => chunkGraph(t2, c, edited.output)).join('\n') + finalGraph(edited, t2, chunkTimeline(t2), {})
    for (const name of Object.values(XFADE_TRANSITIONS)) {
      if (edited.clips.some((c) => XFADE_TRANSITIONS[c.transition.type] === name)) assert.ok(all.includes(`transition=${name}:`), name)
    }
  })

  it('applies letterbox, titles, fades, colour and trimmed, faded music in the final pass', () => {
    const graph = finalGraph(plan, timeline, chunks, { textFiles: ['title-0.txt'], hasMusic: true })
    assert.match(graph, /drawbox=x=0:y=0:w=iw:h=\d+:color=black:t=fill/)
    assert.match(graph, /drawtext=fontfile=font\.ttf:textfile=title-0\.txt:expansion=none/, 'titles are literal text ("100%" must not break the render)')
    assert.ok(!graph.includes("it's on"), 'user text never appears inside the filter graph')
    assert.match(graph, /fade=t=in:st=0:d=/)
    assert.match(graph, new RegExp(`atrim=start=${plan.audio.startOffset}:end=${plan.audio.startOffset + 30}`))
    assert.match(graph, /afade=t=out:st=/)
    assert.match(graph, /\[\d+:a\]/)
  })

  it('applies look, vignette and grain after colour and before letterbox, titles and fades', () => {
    const styled = { ...plan, video: { ...plan.video, adjustments: { brightness: 0.05, contrast: 1, saturation: 1 }, look: 'teal-orange', vignette: 0.5, grain: 0.5 } }
    const graph = finalGraph(styled, timeline, chunks, { textFiles: ['title-0.txt'], hasMusic: true })
    const order = ['eq=brightness', 'colorbalance=', 'format=yuv420p,vignette', 'vignette=angle=', 'noise=c0s=', 'drawbox=', 'drawtext=', 'fade=t=in'].map((part) => graph.indexOf(part))
    assert.ok(order.every((i) => i >= 0), `all present ${order}`)
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'in order')
    const plain = finalGraph({ ...plan, video: { ...plan.video, look: undefined, vignette: undefined, grain: undefined } }, timeline, chunks, {})
    assert.ok(!/colorbalance|curves|vignette|noise=/.test(plain), 'plans saved before Phase 7 render as before')
  })

  it('skips titles when no font is available and audio when there is no music', () => {
    const graph = finalGraph(plan, timeline, chunks, { textFiles: [null], hasMusic: false })
    assert.ok(!graph.includes('drawtext'))
    assert.ok(!graph.includes(':a]'))
  })

  it('builds argument arrays without a shell', () => {
    const args = chunkArgs(['C:\\photos\\a b.jpg', 'x.png'], 'chunk-0.txt', 'chunk-0.mp4', 30)
    assert.ok(args.includes('C:\\photos\\a b.jpg'), 'paths are passed as single arguments')
    assert.deepEqual(args.slice(args.indexOf('-/filter_complex'), args.indexOf('-/filter_complex') + 2), ['-/filter_complex', 'chunk-0.txt'])
    const final = finalArgs(['chunk-0.mp4'], 'music.mp3', 'final.txt', 'out.mp4', { fps: 30, duration: 30 })
    assert.ok(final.includes('libx264') && final.includes('aac') && final.includes('+faststart'))
    assert.ok(finalArgs(['chunk-0.mp4'], null, 'final.txt', 'out.mp4', { fps: 30, duration: 30 }).includes('-an'))
  })
})

describe('helpers', () => {
  it('produces motion expressions for every motion type', () => {
    for (const type of ['none', 'zoom-in', 'zoom-out', 'ken-burns', 'pan-left', 'pan-right', 'pan-up', 'pan-down']) {
      const m = motionExpressions({ type, intensity: 0.5 }, 60)
      assert.ok(m.z && m.x && m.y, type)
      assert.ok(!/[,;]/.test(`${m.z}${m.x}${m.y}`), 'no characters that would split the filter graph')
    }
    assert.deepEqual(motionExpressions({ type: 'none', intensity: 0 }, 30), { z: '1', x: '0', y: '0' })
  })

  it('sizes letterbox bars', () => {
    assert.equal(letterboxBar(1920, 1080), 138) // 2.39:1 inside 16:9
    assert.equal(letterboxBar(1080, 1920), 154) // 8% bars on vertical video
  })

  it('joins segments with exact offsets', () => {
    const { lines, frames } = joinSegments(
      [
        { label: 'a', frames: 60, overlap: 0, transition: { type: 'cut' } },
        { label: 'b', frames: 60, overlap: 15, transition: { type: 'crossfade' } },
        { label: 'c', frames: 30, overlap: 0, transition: { type: 'cut' } },
      ],
      30,
      'j',
    )
    assert.equal(frames, 135)
    assert.match(lines[0], /xfade=transition=fade:duration=0\.5:offset=1\.5/)
    assert.match(lines[1], /concat=n=2/)
  })

  it('reads progress frames', () => {
    assert.equal(parseProgressFrame('frame=10\nfps=30\nprogress=continue\nframe=42\nprogress=continue\n'), 42)
    assert.equal(parseProgressFrame('nothing'), null)
  })
})

describe('previews', async () => {
  const { previewPlan, previewKey } = await import('../../shared/render/graph.js')
  const project = makeProject({ photos: 10 })
  const plan = generatePlan(project, { now: 0 })

  it('scales the frame to a 360 px short edge without changing timing', () => {
    const small = previewPlan(plan)
    assert.deepEqual([small.output.width, small.output.height], [360, 640])
    assert.equal(small.output.duration, plan.output.duration)
    assert.equal(frameTimeline(small).total, frameTimeline(plan).total)
    assert.deepEqual(previewPlan({ ...plan, output: { ...plan.output, width: 1920, height: 1080 } }).output.width, 640)
  })

  it('keys previews by rendered content, not by save time', () => {
    const key = previewKey(plan, project)
    assert.equal(previewKey({ ...plan, savedAt: 123, editedAt: 456 }, project), key)
    assert.notEqual(previewKey({ ...plan, video: { ...plan.video, letterbox: !plan.video.letterbox } }, project), key)
    const relinked = { ...project, photos: project.photos.map((p, i) => (i === 0 ? { ...p, hash: 'new-content' } : p)) }
    assert.notEqual(previewKey(plan, relinked), key, 'a replaced photo file changes the key')
  })
})
