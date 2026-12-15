import type { BlockSelectionConfig } from '@studio/schema'

export function rgb(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error('Expected #RRGGBB')
  return 'vec3(' + hex.slice(1).match(/../g)!.map(c => (parseInt(c, 16) / 255).toFixed(7)).join(', ') + ')'
}

export function palette(config: Pick<BlockSelectionConfig, 'palette' | 'primaryColor' | 'secondaryColor' | 'speed'>) {
  const primary = rgb(config.primaryColor)
  const secondary = rgb(config.secondaryColor)
  const phase = 'dot(p, vec3(0.31, 0.47, 0.23))'
  const clock = '(t * ' + config.speed.toFixed(7) + ')'
  const mixWave = (x: string) => `mix(${primary}, ${secondary}, 0.5 - 0.5 * cos(6.2831853 * (${x})))`
  const colors = {
    solid: primary,
    gradient: mixWave(phase),
    breathe: mixWave(clock),
    flow: mixWave(`${phase} - ${clock}`),
    rainbow: `0.5 + 0.5 * cos(6.2831853 * (${phase} + ${clock} + vec3(0.0, 0.666667, 0.333333)))`,
  }
  return `vec3 studio_palette(vec3 p, float t) {
    return ${colors[config.palette]};
}`
}

const derivativeGuard = '#if __VERSION__ >= 300 || defined(GL_OES_standard_derivatives)'

// Project onto the dominant plane. Keep coordinates continuous until *after*
// differentiation so a quad spanning a block seam still has the right scale.
export const faceCoordFromPosition = `vec2 studio_faceCoordFromPosition(vec3 p) {
${derivativeGuard}
    vec3 normalWeight = abs(cross(dFdx(p), dFdy(p)));
#else
    // On an axis-aligned unit block the constant component lies on the grid.
    vec3 normalWeight = abs(fract(p) - 0.5);
#endif
    if (normalWeight.x >= max(normalWeight.y, normalWeight.z)) return p.yz;
    if (normalWeight.y >= normalWeight.z) return p.xz;
    return p.xy;
}`

// Artwork needs +Y up on vertical faces and a consistent handedness.
// Without screen derivatives use a fixed orientation for each pair of faces.
export const orientedFaceCoordFromPosition = `vec2 studio_faceCoordFromPosition(vec3 p) {
${derivativeGuard}
    vec3 normal = cross(dFdx(p), dFdy(p));
    vec3 weight = abs(normal);
#else
    vec3 normal = vec3(1.0);
    vec3 weight = abs(fract(p) - 0.5);
#endif
    if (weight.x >= max(weight.y, weight.z)) return vec2(normal.x < 0.0 ? p.z : -p.z, p.y);
    if (weight.y >= weight.z) return vec2(p.x, normal.y < 0.0 ? p.z : -p.z);
    return vec2(normal.z < 0.0 ? -p.x : p.x, p.y);
}`

export const borderMask = `float studio_borderMask(vec2 p, float widthPx, float softness) {
    vec2 distanceToEdge = 0.5 - abs(fract(p) - 0.5);
${derivativeGuard}
    vec2 dx = dFdx(p);
    vec2 dy = dFdy(p);
    vec2 pixels = distanceToEdge / max(sqrt(dx * dx + dy * dy), vec2(0.00001));
#else
    // No screen derivatives: use a reference scale of 64 pixels per block.
    vec2 pixels = distanceToEdge * 64.0;
#endif
    float feather = max(0.001, softness * widthPx);
    return 1.0 - smoothstep(widthPx - feather, widthPx + feather, min(pixels.x, pixels.y));
}`
