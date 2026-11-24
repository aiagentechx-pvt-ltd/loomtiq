// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaForm } from '../src/index.js'
import { clearFormModelCache } from '../src/model.js'
import { colorCommitText } from '../src/widgets.js'

afterEach(() => {
  cleanup()
  clearFormModelCache()
})

describe('antd value preservation', () => {
  it('shows a stored select value that is not in the options until another is picked', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { choice: { type: 'string', title: 'Choice', enum: ['a', 'b'] } } }}
        uiSchema={{ choice: { 'ui:widget': 'select' } }}
        value={{ choice: 'legacy' }}
        onChange={onChange}
      />,
    )
    expect(await screen.findByTitle('legacy')).toBeTruthy()
    expect(onChange.mock.calls.every((call) => call[0].choice === 'legacy')).toBe(true)
    await user.click(screen.getByRole('combobox', { name: 'Choice' }))
    const option = await screen.findByTitle('a')
    await user.click(option)
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].choice).toBe('a'))
  })

  it('keeps a stored checkbox value that is not in the options when a listed box is toggled', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: { tags: { type: 'array', title: 'Tags', items: { type: 'string', enum: ['red', 'blue'] } } },
        }}
        uiSchema={{ tags: { 'ui:widget': 'checkboxes' } }}
        value={{ tags: ['red', 'legacy'] }}
        onChange={onChange}
      />,
    )
    await user.click(await screen.findByRole('checkbox', { name: 'blue' }))
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].tags).toEqual(['red', 'legacy', 'blue']))
  })

  it('does not present an empty or non-numeric range as its minimum until the user moves it', async () => {
    const onChange = vi.fn()
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            score: { type: 'integer', title: 'Score', minimum: 0, maximum: 10 },
            rank: { type: 'integer', title: 'Rank', minimum: 0, maximum: 10 },
          },
        }}
        uiSchema={{ score: { 'ui:widget': 'range' }, rank: { 'ui:widget': 'range' } }}
        value={{ score: '', rank: 'nope' }}
        onChange={onChange}
      />,
    )
    expect(await screen.findAllByText('Not set')).toHaveLength(2)
    const score = document.querySelector('[data-pointer="/score"]')
    if (!(score instanceof HTMLElement)) throw new Error('missing score')
    const slider = within(score).getByRole('slider')
    expect(slider).toHaveAttribute('aria-valuetext', 'Not set')
    expect(onChange.mock.calls.every((call) => call[0].score === '' && call[0].rank === 'nope')).toBe(true)
    fireEvent.keyDown(slider, { key: 'ArrowRight', keyCode: 39, which: 39 })
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].score).toBe(1))
    expect(onChange.mock.calls.at(-1)?.[0].rank).toBe('nope')
    expect(within(score).queryByText('Not set')).toBeNull()
  })

  it('parses HH:mm and HH:mm:ss and keeps seconds when the stored time had them', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SchemaForm
        dataSchema={{
          type: 'object',
          properties: {
            clock: { type: 'string', title: 'Clock', format: 'time' },
            plain: { type: 'string', title: 'Plain', format: 'time' },
          },
        }}
        uiSchema={{}}
        value={{ clock: '14:30:05', plain: '09:15' }}
        onChange={onChange}
      />,
    )
    const clock = await screen.findByLabelText('Clock')
    expect(clock).toHaveValue('14:30:05')
    expect(screen.getByLabelText('Plain')).toHaveValue('09:15')
    await user.clear(clock)
    await user.type(clock, '16:30:05')
    await user.tab()
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].clock).toBe('16:30:05'))
    expect(onChange.mock.calls.at(-1)?.[0].plain).toBe('09:15')
  })

  it('keeps a short hex colour and emits six digits without alpha unless alpha is chosen', async () => {
    const onChange = vi.fn()
    render(
      <SchemaForm
        dataSchema={{ type: 'object', properties: { ink: { type: 'string', title: 'Ink' } } }}
        uiSchema={{ ink: { 'ui:widget': 'color' } }}
        value={{ ink: '#abc' }}
        onChange={onChange}
      />,
    )
    const trigger = await waitFor(() => {
      const node = document.querySelector('.ant-color-picker-trigger')
      if (!(node instanceof HTMLElement)) throw new Error('missing color trigger')
      return node
    })
    expect(onChange.mock.calls.every((call) => call[0].ink === '#abc')).toBe(true)
    fireEvent.click(trigger)
    const hexInput = await screen.findByDisplayValue(/aabbcc/i)
    fireEvent.change(hexInput, { target: { value: 'ff0000' } })
    await waitFor(() => expect(onChange.mock.calls.at(-1)?.[0].ink).toBe('#ff0000'))
    expect(colorCommitText('#abc', { toHexString: () => '#aabbcc', toRgb: () => ({ a: 1 }) })).toBe('#abc')
    expect(colorCommitText('#abc', { toHexString: () => '#ff0000', toRgb: () => ({ a: 1 }) })).toBe('#ff0000')
    expect(colorCommitText('#abc', { toHexString: () => '#ff000080', toRgb: () => ({ a: 0.5 }) })).toBe('#ff000080')
    expect(colorCommitText('#AABBCC', { toHexString: () => '#112233', toRgb: () => ({ a: 1 }) })).toBe('#112233')
  })
})
