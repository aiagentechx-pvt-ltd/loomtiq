// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queueProps } from './support/fixture.js'
import { SchemaGrid } from '../src/index.js'
import { mockViewport } from './dom.js'

const here = dirname(fileURLToPath(import.meta.url))

function installStyles() {
  const tokens = readFileSync(join(here, '../../core/src/theme/tokens.css'), 'utf8')
  const grid = readFileSync(join(here, '../src/grid.css'), 'utf8')
  const style = document.createElement('style')
  style.textContent = `${tokens}\n${grid}`
  document.head.append(style)
}

afterEach(() => {
  document.head.querySelectorAll('style').forEach((node) => node.remove())
  document.body.innerHTML = ''
})

describe('axe', () => {
  it('has no serious or critical violations in light, dark, and cards', async () => {
    installStyles()
    for (const theme of ['light', 'dark'] as const) {
      const view = render(<SchemaGrid {...queueProps} theme={theme} />)
      const result = await axe.run(view.container, { resultTypes: ['violations'] })
      const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
      expect(serious, `${theme} ${serious.map((item) => item.id).join(',')}`).toEqual([])
      view.unmount()
    }
    mockViewport(390)
    const cards = render(<SchemaGrid {...queueProps} theme="light" />)
    const cardResult = await axe.run(cards.container, { resultTypes: ['violations'] })
    const cardSerious = cardResult.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
    expect(cardSerious, cardSerious.map((item) => item.id).join(',')).toEqual([])
    vi.unstubAllGlobals()
  })
})
