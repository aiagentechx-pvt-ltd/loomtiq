// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmbedGuest } from '../src/embed-guest.js'
import { openHostBridge } from '../src/embed.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const init = {
  type: 'lmtq:init',
  version: 1,
  id: 'init',
  payload: {
    role: 'form' as const,
    engine: 'interpreter' as const,
    dataSchema: {
      type: 'object',
      properties: { name: { type: 'string', title: 'Name' } },
    },
  },
}

describe('embed guest', () => {
  it('posts lmtq:submit from onSubmit and not when beforeSubmit blocks', async () => {
    const posted: { data: { type?: string; payload?: { token?: string } }; origin: string }[] = []
    vi.spyOn(window.parent, 'postMessage').mockImplementation(((data: unknown, targetOrigin?: string) => {
      posted.push({ data: data as { type?: string; payload?: { token?: string } }, origin: String(targetOrigin) })
    }) as never)
    const origin = window.location.origin
    const blocked = render(
      <EmbedGuest parentOrigin={origin} allowOrigins={[origin]} beforeSubmit={async () => false} />,
    )
    await waitFor(() => expect(posted.some((item) => item.data.type === 'lmtq:ready')).toBe(true))
    window.dispatchEvent(new MessageEvent('message', { origin, source: window.parent, data: init }))
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.queryByText('Waiting for the host')).toBeNull())
    expect(posted.filter((item) => item.data.type === 'lmtq:submit')).toEqual([])
    blocked.unmount()

    posted.length = 0
    render(
      <EmbedGuest parentOrigin={origin} allowOrigins={[origin]} beforeSubmit={async () => ({ token: 'captcha' })} />,
    )
    await waitFor(() => expect(posted.some((item) => item.data.type === 'lmtq:ready')).toBe(true))
    window.dispatchEvent(new MessageEvent('message', { origin, source: window.parent, data: init }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Alpha' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(posted.some((item) => item.data.type === 'lmtq:submit')).toBe(true))
    const submit = posted.find((item) => item.data.type === 'lmtq:submit')
    expect(submit?.origin).toBe(origin)
    expect(submit?.origin).not.toBe('*')
    expect(submit?.data.payload?.token).toBe('captcha')
  })

  it('posts from the host helper to the iframe window', () => {
    const iframe = document.createElement('iframe')
    document.body.append(iframe)
    const target = iframe.contentWindow
    if (!target) throw new Error('iframe has no window')
    const posted: [unknown, string][] = []
    vi.spyOn(target, 'postMessage').mockImplementation(((data: unknown, targetOrigin?: string) => {
      posted.push([data, String(targetOrigin)])
    }) as never)
    const bridge = openHostBridge(iframe, {
      targetOrigin: window.location.origin,
      allowOrigins: [window.location.origin],
      onMessage() {},
    })
    bridge.send({ type: 'lmtq:ready', version: 1, id: 'ready', payload: { role: 'form' } })
    expect(posted[0]?.[1]).toBe(window.location.origin)
    bridge.dispose()
    iframe.remove()
  })
})