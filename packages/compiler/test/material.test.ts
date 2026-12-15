import { describe, expect, it } from 'vitest'
import { mergeMaterial, type MaterialPatch } from '../src'

const source = `{
  "materials": {
    "version": "1.0.0",
    "parent": { "+states": ["Blending"] },
    // inherited shader
    "child:parent": {
      "vertexFields": [{"field": "Position"}],
      "+defines": ["A"], "-defines": ["B"], "+states": ["DisableCulling"],
      "variants": [
        { "skin": { "+defines": ["BONE"], "vertexFields": [{"field": "BoneId0"}] },
          "color": { "+defines": ["COLOR"] } },
      ],
    },
  }
}`

function patch(changes: Record<string, unknown>): MaterialPatch {
  return { kind: 'material', path: 'materials/ui3D.material', node: 'child', changes }
}

describe('material merge', () => {
  it('preserves inherited IDs, base fields, ordered overrides and variant groups', () => {
    const merged = mergeMaterial(source, [patch({
      '+defines': ['A', 'C'], '-defines': ['D'], '+states': ['Blending'],
      variants: [{ skin: { '+defines': ['LIGHT'] } }, { custom: { '+defines': ['NEW'] } }],
    })])
    expect(merged.materials).toEqual({
      version: '1.0.0',
      parent: { '+states': ['Blending'] },
      'child:parent': {
        vertexFields: [{ field: 'Position' }],
        '+defines': ['A', 'C'], '-defines': ['B', 'D'], '+states': ['DisableCulling', 'Blending'],
        variants: [
          {
            skin: { '+defines': ['BONE', 'LIGHT'], vertexFields: [{ field: 'BoneId0' }] },
            color: { '+defines': ['COLOR'] },
          },
          { custom: { '+defines': ['NEW'] } },
        ],
      },
    })
  })

  it('rejects ambiguous parents, invalid JSONC, unknown IDs and competing writes', () => {
    expect(() => mergeMaterial(source.replace('child:parent', 'parent:other'), [])).toThrow(/Ambiguous/)
    expect(() => mergeMaterial(source + 'oops', [])).toThrow(/JSONC/)
    expect(() => mergeMaterial(source, [{ ...patch({}), node: 'new' }])).toThrow(/Unknown/)
    expect(() => mergeMaterial(source, [patch({}), patch({})])).toThrow(/Conflicting/)
  })
})
