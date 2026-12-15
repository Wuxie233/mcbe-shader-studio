import { rgb } from '@studio/glsl'
import type { BlockSelectionConfig } from '@studio/schema'

export function overlayPattern(config: BlockSelectionConfig) {
  switch (config.overlayPattern) {
    case 'checker':
      return `vec4 $pattern(vec2 face, vec3 tint) {
    vec2 cell = floor(fract(face) * 8.0);
    return vec4(tint, mod(cell.x + cell.y, 2.0));
}`
    case 'grid':
      return `vec4 $pattern(vec2 face, vec3 tint) {
    vec2 cell = fract(face * 4.0);
    return vec4(tint, 1.0 - step(0.125, min(cell.x, cell.y)));
}`
    case 'corner_brackets':
      return `vec4 $pattern(vec2 face, vec3 tint) {
    vec2 inset = floor((0.5 - abs(fract(face) - 0.5)) * 16.0);
    float corner = 1.0 - step(1.0, abs(min(inset.x, inset.y) - 2.0));
    return vec4(tint, corner * (1.0 - step(6.0, max(inset.x, inset.y))));
}`
    case 'custom_pixel':
      if (!config.customPixelArt) throw new Error('Missing pixel art')
      return customPattern(config.customPixelArt)
    default:
      return ''
  }
}

// ES 1.00 has no integer bit operations or portable dynamic array indexing.
// Each vec4 holds eight pixels. Two base-32 digits per component use at
// most 528, exact even at mediump precision. Zero is transparent.
function customPattern({ size, pixels, palette }: NonNullable<BlockSelectionConfig['customPixelArt']>) {
  const digits = Array.from(pixels, p => p === '.' ? 0 : parseInt(p, 16) + 1)
  const groups: string[] = []
  for (let i = 0; i < digits.length; i += 8) {
    const values = [0, 2, 4, 6].map(j => (digits[i + j] + 32 * digits[i + j + 1]).toFixed(1))
    groups.push(`    if (group == ${i / 8}.0) slots = vec4(${values.join(', ')});`)
  }
  const colors = palette.map((color, i) =>
    `    if (index == ${i + 1}.0) return vec4(${rgb(color)}, 1.0);`)
  return `vec4 $pattern(vec2 face, vec3 tint) {
    vec2 cell = floor(fract(face) * ${size}.0);
    float group = (${size - 1}.0 - cell.y) * ${size / 8}.0 + floor(cell.x / 8.0);
    vec4 slots = vec4(0.0);
${groups.join('\n')}
    float x = mod(cell.x, 8.0);
    vec2 halves = x < 4.0 ? slots.xy : slots.zw;
    float pair = mod(x, 4.0) < 2.0 ? halves.x : halves.y;
    float index = mod(x, 2.0) < 1.0 ? mod(pair, 32.0) : floor(pair / 32.0);
${colors.join('\n')}
    return vec4(0.0);
}`
}
