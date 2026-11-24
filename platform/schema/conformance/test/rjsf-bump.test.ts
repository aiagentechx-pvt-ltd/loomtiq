import { describe, expect, it } from 'vitest'
import { checkBump, newestVersion } from '../../scripts/rjsf-bump-check.mjs'

describe('rjsf bump check', () => {
  it('picks the highest 6.x version', () => {
    expect(newestVersion(['6.11.0', '6.9.0', '6.20.1'])).toBe('6.20.1')
    expect(newestVersion('6.11.0')).toBe('6.11.0')
    expect(newestVersion([])).toBeUndefined()
  })

  it('does not run the suite when the pin is already newest', async () => {
    const lines: string[] = []
    let ran = false
    const pin = await checkBump({
      pin: '6.11.0',
      newest: '6.11.0',
      run: async () => {
        ran = true
      },
      write: (line: string) => lines.push(line),
    })
    expect(pin).toBe('6.11.0')
    expect(ran).toBe(false)
    expect(lines.join('')).not.toContain('::warning')
  })

  it('emits ::warning for a passing candidate and returns the same pin', async () => {
    const lines: string[] = []
    const calls: string[] = []
    const pin = await checkBump({
      pin: '6.11.0',
      newest: '6.12.0',
      run: async (version: string) => {
        calls.push(version)
      },
      write: (line: string) => lines.push(line),
    })
    expect(pin).toBe('6.11.0')
    expect(calls).toEqual(['6.12.0'])
    const text = lines.join('')
    expect(text).toContain('::warning title=rjsf bump candidate::')
    expect(text).toContain('@rjsf/core@6.12.0 passed the conformance suite, including Playwright')
    expect(text).toContain('The pin stays 6.11.0')
  })

  it('does not warn when the candidate suite fails', async () => {
    const lines: string[] = []
    await expect(
      checkBump({
        pin: '6.11.0',
        newest: '6.12.0',
        run: async () => {
          throw new Error('suite failed')
        },
        write: (line: string) => lines.push(line),
      }),
    ).rejects.toThrow('suite failed')
    expect(lines.join('')).not.toContain('::warning')
    expect(lines.join('')).toContain('The pin stays 6.11.0')
  })
})
