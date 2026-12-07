// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { validateDefinition } from '@loomtiq/schema-core'
import { SchemaForm } from '../src/index.js'
import { clearFormModelCache } from '../src/model.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

const schema = {
  type: 'object',
  properties: { animal: { type: 'string', title: 'Animal', enum: ['Cat', 'Fish'] } },
  allOf: [
    {
      if: { properties: { animal: { const: 'Cat' } } },
      then: { properties: { food: { type: 'string', title: 'Food', enum: ['meat', 'grass'] } }, required: ['food'] },
    },
    {
      if: { properties: { animal: { const: 'Fish' } } },
      then: { properties: { food: { type: 'string', title: 'Food', enum: ['worms'] }, water: { type: 'string', title: 'Water', enum: ['lake'] } } },
    },
  ],
}

describe('then adds properties', () => {
  it('shows the matching branch and hides the other', () => {
    const view = render(<SchemaForm dataSchema={schema} uiSchema={{}} value={{ animal: 'Cat', food: 'meat' }} />)
    expect(screen.getByLabelText(/^Food/)).toBeTruthy()
    expect(screen.queryByLabelText('Water')).toBeNull()
    view.unmount()
    render(<SchemaForm dataSchema={schema} uiSchema={{}} value={{ animal: 'Fish', food: 'worms', water: 'lake' }} />)
    expect(screen.getByLabelText('Water')).toBeTruthy()
    expect(screen.getByText('worms')).toBeTruthy()
    expect(screen.queryByText('meat')).toBeNull()
  })

  it('shows a visible warning when two arms disagree', () => {
    render(<SchemaForm dataSchema={schema} uiSchema={{}} value={{}} />)
    expect(screen.getByText('These conditions disagree on the allowed values')).toBeTruthy()
  })

  it('warns when a line hides a conditional field', () => {
    const line = {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          title: 'Lines',
          items: {
            type: 'object',
            properties: { kind: { type: 'string', title: 'Kind', enum: ['a', 'b'] } },
            allOf: [
              {
                if: { properties: { kind: { const: 'a' } }, required: ['kind'] },
                then: { properties: { extra: { type: 'string', title: 'Extra' } } },
              },
            ],
          },
        },
      },
    }
    const value = { lines: [{ kind: 'a', extra: 'E1' }] }
    expect(validateDefinition({ dataSchema: line, uiSchema: {} }).warnings).toContainEqual({
      level: 'warning',
      code: 'LINE_CONDITIONAL',
      pointer: '/lines',
      message: 'Conditional fields inside a line are not shown',
    })
    const block = render(<SchemaForm dataSchema={line} uiSchema={{}} value={value} />)
    expect(screen.getByText('Conditional fields inside a line are not shown')).toBeTruthy()
    expect(screen.queryByLabelText('Extra')).toBeNull()
    block.unmount()
    render(
      <SchemaForm
        dataSchema={line}
        uiSchema={{ lines: { 'ui:loomtiq': { grid: { columns: [{ field: 'kind' }, { field: 'extra' }] } } } }}
        value={value}
      />,
    )
    expect(screen.getByText('Conditional fields inside a line are not shown')).toBeTruthy()
    expect(screen.queryByText('Unknown column "extra"')).toBeNull()
    expect(screen.queryByText(/Unknown column/)).toBeNull()
  })

  it('passes the host regExp into a conditional pattern', () => {
    const patterned = {
      type: 'object',
      properties: { code: { type: 'string', title: 'Code' } },
      allOf: [
        {
          if: { properties: { code: { type: 'string', pattern: '^[0-9]+$' } }, required: ['code'] },
          then: { properties: { extra: { type: 'string', title: 'Extra' } } },
        },
      ],
    }
    const bad = () => new RegExp('$a')
    const view = render(<SchemaForm dataSchema={patterned} uiSchema={{}} value={{ code: '12' }} regExp={bad} />)
    expect(screen.queryByLabelText('Extra')).toBeNull()
    view.unmount()
    render(<SchemaForm dataSchema={patterned} uiSchema={{}} value={{ code: '12' }} regExp={(pattern, flags) => new RegExp(pattern, flags)} />)
    expect(screen.getByLabelText('Extra')).toBeTruthy()
  })

  it('shows a warning when allOf defines the same property twice', () => {
    const duplicated = {
      type: 'object',
      additionalProperties: false,
      allOf: [
        { properties: { name: { type: 'string', title: 'Name' } } },
        { properties: { name: { type: 'string', minLength: 1 }, note: { type: 'string', title: 'Note' } } },
      ],
    }
    render(<SchemaForm dataSchema={duplicated} uiSchema={{}} value={{}} />)
    expect(screen.getByText('Property "name" is defined more than once. Only the first definition is shown')).toBeTruthy()
    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect(screen.getByLabelText('Note')).toBeTruthy()
  })
})
