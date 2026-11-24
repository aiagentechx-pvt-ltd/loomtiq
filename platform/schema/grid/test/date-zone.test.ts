import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { presentCell } from '../src/format.js'
import type { ColumnModel } from '../src/columns.js'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const vitestBin = join(packageRoot, '../../../node_modules/vitest/vitest.mjs')

const row = { when: '2026-10-28T23:30:00Z' }
const model = {
  id: 'when',
  pointer: '/when',
  label: 'When',
  width: 160,
  pin: null,
  hidden: false,
  align: 'start',
  sortable: false,
  filterable: false,
  display: 'date',
  kind: 'field',
  tagRules: [],
  tagFallback: 'neutral',
  dateStyle: 'iso',
  thresholds: { low: 0.7, mid: 0.85 },
} satisfies ColumnModel

if (process.env.LMTQ_DATE_ZONE === '1') {
  describe('viewer zone', () => {
    it('viewer zone child', () => {
      expect(presentCell(row, model)).toEqual({ kind: 'date', text: '2026-10-29 05:00 GMT+5:30' })
    })
  })
} else {
  describe('iso date-time', () => {
    it('iso date-time uses the viewer time zone', () => {
      const view = presentCell(row, model)
      expect(view.kind).toBe('date')
      if (view.kind === 'date') expect(view.text).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/)
      const result = spawnSync(
        process.execPath,
        [vitestBin, 'run', '--coverage.enabled=false', 'test/date-zone.test.ts', '-t', 'viewer zone child'],
        {
          cwd: packageRoot,
          env: { ...process.env, TZ: 'Asia/Kolkata', LMTQ_DATE_ZONE: '1' },
          encoding: 'utf8',
        },
      )
      expect(`${result.stdout}\n${result.stderr}`).toContain('1 passed')
      expect(result.status).toBe(0)
    }, 60_000)
  })
}
