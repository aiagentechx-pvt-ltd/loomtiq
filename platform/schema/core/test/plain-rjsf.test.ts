import { describe, expect, it } from 'vitest'
import { validateDefinition } from '../src/index.js'
import { purchaseOrder, stripExtensions } from './fixture.js'

describe('plain rjsf pair', () => {
  it('passes validateDefinition after x-loomtiq and ui:loomtiq are removed', () => {
    const po = purchaseOrder()
    const result = validateDefinition({
      dataSchema: stripExtensions(po.dataSchema),
      uiSchema: stripExtensions(po.uiSchema),
    })
    expect(result.errors).toEqual([])
    expect(result.tier).toBe('A')
  })
})
