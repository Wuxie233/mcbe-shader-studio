type Stage = 'vertex' | 'fragment'

// Recognize the version and extension conditions used by the controlled templates.
// Unknown material defines must be safe on either branch.
function condition(expr: string, es300: boolean, derivatives: boolean): boolean | undefined {
  const clauses = expr.split('||').map(term => {
    const parts = term.split('&&').map(atom => {
      switch (atom.replace(/\s/g, '')) {
        case '__VERSION__>=300': return es300
        case '__VERSION__<300': return !es300
        case 'defined(GL_OES_standard_derivatives)':
        case 'GL_OES_standard_derivatives': return derivatives
      }
    })
    return parts.includes(false) ? false : parts.includes(undefined) ? undefined : true
  })
  return clauses.includes(true) ? true : clauses.includes(undefined) ? undefined : false
}

function preprocess(source: string, es300: boolean, derivatives: boolean) {
  const stack: { active: boolean; taken: boolean; hasElse: boolean }[] = []
  const lines: string[] = []
  for (const line of source.split('\n')) {
    const directive = /^\s*#\s*(if|ifdef|ifndef|else|elif|endif)\b(.*)/.exec(line)
    if (!directive) {
      if (stack.every(frame => frame.active)) lines.push(line)
      continue
    }
    const [, kind, expr] = directive
    const value = condition(expr, es300, derivatives)
    if (kind.startsWith('if')) {
      const result = kind === 'ifndef' && value !== undefined ? !value : value
      stack.push({ active: result !== false, taken: result === true, hasElse: false })
      continue
    }
    const frame = stack.at(-1)
    if (!frame) throw new Error('Unmatched #' + kind)
    if (kind === 'endif') {
      stack.pop()
    } else {
      if (frame.hasElse) throw new Error('Unexpected #' + kind + ' after #else')
      frame.hasElse = kind === 'else'
      frame.active = !frame.taken && value !== false
      frame.taken ||= value === true
    }
  }
  if (stack.length) throw new Error('Missing #endif')
  return lines.join('\n')
}

function checkSource(source: string, stage: Stage) {
  if (!/^\/\/ __multiversion__\r?\n/.test(source)) throw new Error('Missing multiversion marker')
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ')
  if (/^\s*#\s*version\b/m.test(code)) throw new Error('Engine provides #version')
  if (/gl_FragDepth|gl_DepthRange|stencil|DisableDepthTest|FORCE_DEPTH|##|\\\r?\n/i.test(code))
    throw new Error('Forbidden depth/stencil operation')
  // Preserve only the baseline projections and selection_box z-fighting offset.
  const remainder = stage === 'vertex' ? code
    .replace(/\bgl_Position\s*=\s*(?:WORLDVIEWPROJ\s*\*\s*POSITION|PROJ\s*\*\s*\w+)\s*;/g, '')
    .replace(/\bgl_Position\s*\.\s*z\s*-=\s*0\.0001\s*;/, '') : code
  if (/\bgl_Position\b/.test(remainder)) throw new Error('Forbidden depth or projection change')
  for (const [, path] of code.matchAll(/^\s*#\s*include\b(.*)$/gm)) {
    if (!/^"\w+\.h"$/.test(path.trim())) throw new Error('Invalid shader include')
  }
  if (/^\s*#\s*(?:define|undef)\s+(?:gl_\w+|main|WORLDVIEWPROJ|POSITION|PROJ|WORLDVIEW)\b/m.test(code))
    throw new Error('Forbidden shader macro override')
  return code
}

function declarations(code: string, stage: Stage, es300: boolean, derivatives: boolean) {
  const source = preprocess(code, es300, derivatives)
  if (source.match(/\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{/g)?.length !== 1)
    throw new Error(`${stage}: expected a single main()`)
  let braces = 0
  for (const token of source.match(/[{}]/g) ?? []) {
    braces += token === '{' ? 1 : -1
    if (braces < 0) throw new Error('Unexpected closing brace')
  }
  if (braces) throw new Error('Missing closing brace')
  const hasDerivatives = /\b(?:dFdx|dFdy|fwidth)\s*\(/.test(source)
  if (hasDerivatives && (stage === 'vertex' || (!es300 && (!derivatives ||
      !/#extension\s+GL_OES_standard_derivatives\s*:\s*enable/.test(source)))))
    throw new Error('Unguarded screen derivatives')

  const bridge = new RegExp(`#include\\s+"${stage}Version(?:Simple|CentroidUV|Centroid)\\.h"`)
  if (es300 && !bridge.test(source) && /\b(attribute|varying|texture2D|gl_FragColor)\b/.test(source))
    throw new Error(`${stage}: missing ES 300 compatibility header`)
  if (!es300 && /\b(?:in|out|uint|uvec[234]|layout|flat|centroid|textureSize|texelFetch)\b|\btexture\s*\(/.test(source))
    throw new Error(`${stage}: unguarded ES 300 syntax`)

  const varyings = new Map<string, string>()
  // The CentroidUV header supplies an implicit varying in both versions.
  if (/VersionCentroidUV\.h"/.test(source)) varyings.set('uv', 'highp vec2')
  const qualifier = stage === 'vertex' ? 'out' : 'in'
  const pattern = new RegExp(String.raw`\b(?:varying|${qualifier})\s+((?:(?:highp|mediump|lowp)\s+)?\w+)\s+([^;]+);`, 'g')
  for (const [, type, names] of source.matchAll(pattern)) {
    for (const name of names.split(',')) {
      const key = name.replace(/\s/g, '')
      if (varyings.has(key)) throw new Error('Duplicate varying ' + key)
      varyings.set(key, type.replace(/\s+/g, ' '))
    }
  }
  return varyings
}

/** Static checks for Studio's generated subset, without invoking a graphics driver. */
export function validateShaderPair(vertex: string, fragment: string): void {
  const v = checkSource(vertex, 'vertex')
  const f = checkSource(fragment, 'fragment')
  for (const [es300, derivatives] of [[false, false], [false, true], [true, true]]) {
    const outputs = declarations(v, 'vertex', es300, derivatives)
    const inputs = declarations(f, 'fragment', es300, derivatives)
    for (const name of new Set([...outputs.keys(), ...inputs.keys()])) {
      if (outputs.get(name) !== inputs.get(name)) throw new Error('Mismatched varying ' + name)
    }
  }
}
