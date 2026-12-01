// Built-in editing templates. A template pre-fills the editing style, the
// director instructions and a suggested output format for a new project.

export const BUILT_IN_TEMPLATES = [
  {
    id: 'cinematic-drop',
    name: 'Cinematic Beat Drop',
    tagline: 'Slow, moody opening that explodes into rapid cuts on the drop.',
    director: {
      style: 'cinematic',
      speed: 'fast',
      transitions: 'dynamic',
      syncMode: 'relaxed',
      instructions: 'Start slowly, then create a powerful beat drop with fast photo transitions.',
    },
    output: { durationPreset: 30, aspectRatio: '9:16' },
    palette: ['#3a2416', '#d99a5b'],
  },
  {
    id: 'wedding-story',
    name: 'Wedding Story',
    tagline: 'Soft fades and gentle pacing for the moments that matter.',
    director: {
      style: 'wedding',
      speed: 'slow',
      transitions: 'fade',
      syncMode: 'cinematic',
      instructions: 'Open with soft fades, keep a gentle pace throughout, and end with a slow fade to black.',
    },
    output: { durationPreset: 60, aspectRatio: '16:9' },
    palette: ['#2b2326', '#e8c9b8'],
  },
  {
    id: 'travel-reel',
    name: 'Travel Reel',
    tagline: 'Punchy, beat-locked cuts with motion that feels like movement.',
    director: {
      style: 'travel',
      speed: 'fast',
      transitions: 'slide',
      syncMode: 'strict',
      instructions: 'Cut on the beat with zoom motion on every photo, then end on a slow fade out.',
    },
    output: { durationPreset: 30, aspectRatio: '9:16' },
    palette: ['#11272b', '#6fc0c4'],
  },
  {
    id: 'luxury-showcase',
    name: 'Luxury Showcase',
    tagline: 'Long, elegant holds with slow push-ins and letterboxing.',
    director: {
      style: 'luxury',
      speed: 'slow',
      transitions: 'zoom',
      syncMode: 'cinematic',
      instructions: 'Use slow, elegant zooms with long holds. Add cinematic letterboxing and finish on a fade out.',
    },
    output: { durationPreset: 45, aspectRatio: '16:9' },
    palette: ['#17161b', '#c9b07a'],
  },
  {
    id: 'emotional-memories',
    name: 'Emotional Memories',
    tagline: 'Builds gradually and lingers on the final photo.',
    director: {
      style: 'emotional',
      speed: 'medium',
      transitions: 'blur',
      syncMode: 'cinematic',
      instructions: 'Start softly, build gradually toward the chorus, and hold the last photo for 3 seconds before fading out.',
    },
    output: { durationPreset: 45, aspectRatio: '1:1' },
    palette: ['#1d1a2b', '#a99be0'],
  },
  {
    id: 'hype-montage',
    name: 'Hype Montage',
    tagline: 'Relentless energy from the first frame to the last.',
    director: {
      style: 'fast-paced',
      speed: 'dynamic',
      transitions: 'dynamic',
      syncMode: 'strict',
      instructions: 'Fast cuts on every beat from the start, speed up even more in the last 10 seconds, and end on a hard cut.',
    },
    output: { durationPreset: 15, aspectRatio: '9:16' },
    palette: ['#2b1414', '#e5776f'],
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    tagline: 'Warm, sunlit tones and soft crossfades with a gentle vignette.',
    director: {
      style: 'travel',
      speed: 'medium',
      transitions: 'fade',
      syncMode: 'relaxed',
      instructions: 'Warm golden tones with a soft vignette. Use slow zooms and smooth crossfades, and end with a slow fade out.',
    },
    output: { durationPreset: 30, aspectRatio: '9:16' },
    palette: ['#3b2412', '#f0b45e'],
  },
  {
    id: 'retro-film',
    name: 'Retro Film',
    tagline: 'Faded vintage colours, film grain and dips to black.',
    director: {
      style: 'emotional',
      speed: 'slow',
      transitions: 'fade',
      syncMode: 'cinematic',
      instructions: 'Vintage film look with film grain and a vignette. Use fades through black between photos and finish on a slow fade out.',
    },
    output: { durationPreset: 45, aspectRatio: '1:1' },
    palette: ['#2a2219', '#c9a66b'],
  },
  {
    id: 'noir-story',
    name: 'Noir Story',
    tagline: 'High-contrast black and white, letterboxed, with slow push-ins.',
    director: {
      style: 'cinematic',
      speed: 'slow',
      transitions: 'fade',
      syncMode: 'cinematic',
      instructions: 'Film noir look with heavy grain and a strong vignette. Add cinematic letterboxing, slow zooms and end with a slow fade to black.',
    },
    output: { durationPreset: 30, aspectRatio: '16:9' },
    palette: ['#111111', '#d8d8d8'],
  },
  {
    id: 'blockbuster-trailer',
    name: 'Blockbuster Trailer',
    tagline: 'Teal and orange grade, wipes in the build-up and white flashes on the drop.',
    director: {
      style: 'cinematic',
      speed: 'fast',
      transitions: 'dynamic',
      syncMode: 'strict',
      instructions: 'Teal and orange colour grade with cinematic letterboxing. Build up with wipe transitions, then flash to white on the beat drop with fast cuts.',
    },
    output: { durationPreset: 30, aspectRatio: '16:9' },
    palette: ['#10262b', '#e08a3c'],
  },
]

export function findTemplate(id) {
  return BUILT_IN_TEMPLATES.find((template) => template.id === id) ?? null
}
