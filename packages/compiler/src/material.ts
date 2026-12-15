import { parse, type ParseError } from 'jsonc-parser'
import type { MaterialPatch } from './ir'

type Table = Record<string, unknown>

function object(value: unknown): Table {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Expected material object')
  return value as Table
}

function mergeVariants(base: unknown[], changes: unknown[]) {
  // A group can contain several named variants. Keep their original grouping.
  const groups = base.map(group => ({ ...object(group) }))
  for (const group of changes) {
    const added: Table = {}
    for (const [name, value] of Object.entries(object(group))) {
      const existing = groups.find(entry => Object.hasOwn(entry, name))
      if (existing) existing[name] = mergeNode(object(existing[name]), object(value))
      else added[name] = object(value)
    }
    if (Object.keys(added).length) groups.push(added)
  }
  return groups
}

function mergeNode(base: Table, changes: Table): Table {
  const node = { ...base }
  for (const [key, value] of Object.entries(changes)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid material key')
    if (Array.isArray(value) && /^(?:[+-]?(?:states|defines))$/.test(key)) {
      node[key] = [...new Set([...(node[key] as string[] ?? []), ...value])]
    } else if (Array.isArray(value) && /^[+-]?variants$/.test(key)) {
      node[key] = mergeVariants(node[key] as unknown[] ?? [], value)
    } else {
      node[key] = value
    }
  }
  return node
}

/** Overlay edits on a JSONC document or an in-memory profile, without renaming inherited keys. */
export function mergeMaterial(base: string | Table, patches: readonly MaterialPatch[]) {
  const errors: ParseError[] = []
  const document = typeof base === 'string'
    ? object(parse(base, errors, { allowTrailingComma: true }))
    : base
  if (errors.length) throw new Error('Invalid material JSONC at offset ' + errors[0].offset)
  const materials = { ...object(document.materials) }
  const nodes = new Map<string, string>()
  for (const key of Object.keys(materials)) {
    const id = key.split(':')[0]
    if (nodes.has(id)) throw new Error('Ambiguous material parent for ' + id)
    nodes.set(id, key)
  }
  const written = new Set<string>()
  for (const { node, changes } of patches) {
    const key = nodes.get(node)
    if (!key || key === 'version') throw new Error('Unknown material node ' + node)
    if (written.has(node)) throw new Error('Conflicting material writes to ' + node)
    written.add(node)
    materials[key] = mergeNode(object(materials[key]), changes)
  }
  return { ...document, materials }
}
