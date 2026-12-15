import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'vitest'
import { chunkFragment, chunkVertex } from '@studio/chunk'
import { fishingFragment, fishingVertex } from '@studio/fishing'
import { skyboxShaders } from '@studio/skybox'
import { defaultChunkFadeConfig, defaultFishingLineConfig, defaultSkyboxConfig } from '@studio/schema'

// Same opt-in as the selection tests. Expand client headers only in a temporary directory.
const headers = process.env.MCBE_GLSL_DIR
function expand(source: string): string {
  return source.replace(/^#include "(\w+\.h)"/gm, (_, name: string) =>
    expand(readFileSync(join(headers!, name), 'utf8')))
}

it.runIf(headers)('links P3 program variants against external GLES 100 and 300 headers', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'studio-gles-'))
  function link(name: string, vertex: string, fragment: string, variants: string[][]) {
    for (const version of ['100', '300 es']) {
      for (const defines of variants) {
        const macros = ['MCPE_NETEASE', ...defines].map(d => '#define ' + d).join('\n')
        const prefix = `#version ${version}\n${macros}\n`
        writeFileSync(join(cwd, name + '.vert'), prefix + expand(vertex))
        writeFileSync(join(cwd, name + '.frag'), prefix + expand(fragment))
        execFileSync('glslangValidator', ['-l', name + '.vert', name + '.frag'], { cwd, timeout: 5000 })
      }
    }
  }
  try {
    const msaa = [[], ['MSAA_FRAMEBUFFER_ENABLED']]
    for (const dualSky of [false, true]) {
      const sky = skyboxShaders({ ...defaultSkyboxConfig(), dualSky }, 128)
      for (const [name, { vertex, fragment }] of Object.entries(sky)) link(name, vertex, fragment, msaa)
    }
    for (const palette of ['solid', 'gradient', 'rainbow', 'breathe', 'flow'] as const) {
      const config = { ...defaultFishingLineConfig(), palette }
      link(palette, fishingVertex(config), fishingFragment(config), msaa)
    }
    for (const mode of ['rise', 'fade', 'tint'] as const) {
      const config = { ...defaultChunkFadeConfig(), enabled: true, mode }
      link(mode, chunkVertex(config), chunkFragment(config), [
        [], ['FOG'], ['FOG', 'ALWAYS_LIT'], ['FOG', 'ALLOW_FADE', 'MSAA_FRAMEBUFFER_ENABLED'],
        ['AS_ENTITY_RENDERER'], ['AS_ENTITY_RENDERER', 'FOG', 'ALLOW_FADE'],
      ])
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}, 30_000)
