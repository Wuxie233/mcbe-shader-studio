import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'vitest'
import { builtInPresets, type BlockSelectionConfig } from '@studio/schema'
import { selectionModule } from '../src'

// Opt in with MCBE_GLSL_DIR pointing at the external NetEase shaders/glsl
// directory and glslangValidator on PATH. Never store client headers in Git.
const headers = process.env.MCBE_GLSL_DIR
function expandIncludes(source: string): string {
  return source.replace(/^#include "(\w+\.h)"/gm, (_, name: string) =>
    expandIncludes(readFileSync(join(headers!, name), 'utf8')))
}

const patterns: Partial<BlockSelectionConfig>[] = [
  { overlayPattern: 'checker', mode: 'cover' },
  { overlayPattern: 'grid', mode: 'border' },
  { overlayPattern: 'corner_brackets' },
  ...([8, 16] as const).map(size => ({
    overlayPattern: 'custom_pixel' as const, coverBlend: 'multiply' as const,
    customPixelArt: {
      size,
      palette: Array.from('0123456789abcdef', c => '#' + c.repeat(6)),
      pixels: '0123456789abcdef'.repeat(size * size / 16),
    },
  })),
]

it.runIf(headers)('links overlays with external GLES 100/300 headers for solid and cutout faces', () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-selection-'))
  const preset = builtInPresets['neon-cyan-pro']
  try {
    for (const options of patterns) {
      const selection = { ...preset.modules.selection, ...options }
      const patches = selectionModule.patches({ ...preset, modules: { selection } })
      const stages = patches.filter(p => p.kind === 'shader').filter(p => p.path.includes('_overlay.'))
      for (const version of ['100', '300 es']) {
        for (const define of ['', '#define STUDIO_OPAQUE', '#define USE_SKINNING']) {
          const prefix = `#version ${version}\n#define MCPE_NETEASE\n${define}\n`
          for (const { path, source } of stages) {
            const file = path.endsWith('.vertex') ? 'overlay.vert' : 'overlay.frag'
            writeFileSync(join(dir, file), prefix + expandIncludes(source))
          }
          execFileSync('glslangValidator', ['-l', 'overlay.vert', 'overlay.frag'], { cwd: dir, timeout: 5000 })
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 30_000)
