import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { queueProps } from './support/fixture.js'
import { SchemaGrid } from '../src/index.js'

describe('server markup', () => {
  it('renders no style attributes', () => {
    const html = renderToString(<SchemaGrid {...queueProps} hasMore={false} />)
    expect(html.includes('style=')).toBe(false)
    expect(html).toContain('PO-10001')
  })
})
