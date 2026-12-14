import { describe, expect, it } from 'vitest'
import { normalizeDefinitions } from './moduleCatalog'

describe('module catalogue', () => {
  it('preserves connection and item identifiers while sorting display labels', () => {
    expect(normalizeDefinitions({ obs: { a: { label: 'Zulu' }, b: { name: 'b', description: 'Alpha' } } }).obs)
      .toEqual([{ id: 'b', label: 'Alpha', description: 'Alpha' }, { id: 'a', label: 'Zulu', description: undefined }])
  })
  it('preserves module-supplied parameter schemas and typed defaults', () => {
    const options = [{ id: 'input', type: 'dropdown', default: 1, choices: [{ id: 1, label: 'Camera 1' }] }]
    expect(normalizeDefinitions({ atem: { select: { label: 'Select input', options } } }).atem[0].options).toEqual(options)
  })
  it('supports empty definitions', () => {
    expect(normalizeDefinitions({})).toEqual({})
  })
})
