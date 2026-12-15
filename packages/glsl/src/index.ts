export { palette, rgb, faceCoordFromPosition, orientedFaceCoordFromPosition, borderMask } from './effects'
export { validateShaderPair } from './validate'

type ShaderTemplate = {
  namespace: string
  includes?: readonly string[]
  declarations: string
} & (
  | {
      stage: 'vertex'
      hooks: { afterLocalPosition?: string; beforeProjection?: string; afterProjection?: string }
    }
  | {
      stage: 'fragment'
      derivatives?: boolean
      hooks: { afterBaseSample?: string; beforeOutput?: string }
    }
)

const fragmentPrecision = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`
const extension = `#if __VERSION__ < 300 && defined(GL_OES_standard_derivatives)
#extension GL_OES_standard_derivatives : enable
#endif`

/** $ident placeholders share the same namespace across both stages. */
export function synthesizeShader(template: ShaderTemplate): string {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(template.namespace)) throw new Error('Invalid shader namespace')
  const includes = template.includes?.map(header => {
    if (!/^\w+\.h$/.test(header)) throw new Error('Invalid shader include')
    return `#include "${header}"`
  }) ?? []
  const body = template.stage === 'vertex'
    ? [template.hooks.afterLocalPosition, template.hooks.beforeProjection, template.hooks.afterProjection]
    : [template.hooks.afterBaseSample, template.hooks.beforeOutput]

  const source = [
    '// __multiversion__',
    template.stage === 'fragment' && template.derivatives && extension,
    template.stage === 'fragment' ? fragmentPrecision : 'precision highp float;',
    ...includes,
    template.declarations,
    'void main() {',
    ...body,
    '}',
  ].filter(Boolean).join('\n')
  return source.replace(/\$(\w+)/g, `studio_${template.namespace}_$1`) + '\n'
}
