import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// A bold font for title overlays. System fonts are preferred; otherwise the bundled Inter Bold
// (SIL Open Font License, public/fonts/) is used, so titles render on any system. If no font
// is found at all, titles are skipped and the render reports it (drawtext needs a font file).
const CANDIDATES = {
  win32: ['C:\\Windows\\Fonts\\segoeuib.ttf', 'C:\\Windows\\Fonts\\arialbd.ttf', 'C:\\Windows\\Fonts\\segoeui.ttf', 'C:\\Windows\\Fonts\\arial.ttf'],
  darwin: ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf', '/System/Library/Fonts/Helvetica.ttc'],
  linux: ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'],
}

export const BUNDLED_FONT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'fonts', 'Inter-Bold.ttf')

export function findTitleFont(platform = process.platform, env = process.env, exists = existsSync) {
  if (env.CINEFLOW_FONT_FILE && exists(env.CINEFLOW_FONT_FILE)) return env.CINEFLOW_FONT_FILE
  const system = (CANDIDATES[platform] ?? CANDIDATES.linux).find((file) => exists(file))
  if (system) return system
  return exists(BUNDLED_FONT) ? BUNDLED_FONT : null
}
