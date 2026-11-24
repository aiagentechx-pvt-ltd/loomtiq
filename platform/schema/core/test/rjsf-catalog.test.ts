import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { RJSF_UI_KEYS, RJSF_WIDGETS, RJSF_WIDGET_COMPONENTS } from '../src/profile/rjsf-catalog.js'
import { extractRjsfCatalog, renderCatalogModule } from '../../scripts/rjsf-catalog.mjs'

describe('rjsf 6.11.0 catalog', () => {
  it('is generated from the installed rjsf packages', () => {
    const extracted = extractRjsfCatalog()
    expect([...RJSF_UI_KEYS]).toEqual(extracted.uiKeys)
    expect(RJSF_WIDGETS).toEqual(extracted.widgetMap)
    expect([...RJSF_WIDGET_COMPONENTS]).toEqual(extracted.components)
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/profile/rjsf-catalog.ts'), 'utf8')
    expect(source).toBe(renderCatalogModule(extracted))
  })
})
