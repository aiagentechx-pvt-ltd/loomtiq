// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SchemaForm } from '../src/index.js'

afterEach(() => cleanup())

const schema = { type: 'object', properties: { title: { type: 'string', title: 'Title' } } }

describe('anti-abuse', () => {
  it('beforeSubmit returning false blocks the submit message', async () => {
    const messages: unknown[] = []
    const onWindow = (event: MessageEvent) => {
      messages.push(event.data)
    }
    window.addEventListener('message', onWindow)
    const beforeSubmit = vi.fn(async () => false as const)
    const onSubmit = vi.fn(() => {
      window.postMessage({ type: 'lmtq:submit', version: 1, id: 's1', payload: { record: { title: 'Hello' }, elapsedMs: 1 } }, window.location.origin)
    })
    render(
      <SchemaForm
        dataSchema={schema}
        uiSchema={{}}
        mode="submit"
        value={{ title: 'Hello' }}
        beforeSubmit={beforeSubmit}
        onSubmit={onSubmit}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(beforeSubmit).toHaveBeenCalled())
    expect(onSubmit).not.toHaveBeenCalled()
    expect(messages).toEqual([])
    window.removeEventListener('message', onWindow)
  })

  it('honeypot is not a tab stop and is not announced', async () => {
    const user = userEvent.setup()
    render(<SchemaForm dataSchema={schema} uiSchema={{}} mode="submit" value={{ title: 'Hello' }} honeypot />)
    expect(screen.queryByRole('textbox', { name: 'Company website' })).toBeNull()
    const input = document.querySelector('input[name="lmtq-company-website"]')
    if (!(input instanceof HTMLInputElement)) throw new Error('honeypot input missing')
    expect(input.tabIndex).toBe(-1)
    expect(input.closest('[aria-hidden="true"]')).not.toBeNull()
    for (let step = 0; step < 6; step += 1) {
      await user.tab()
      expect(document.activeElement).not.toBe(input)
    }
  })
})