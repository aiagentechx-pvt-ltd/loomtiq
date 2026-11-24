import { expect, test } from '@playwright/test'
import { paritySets } from '../../core/test/support/parity-sets.ts'

test('schema fixtures render in real rjsf in the browser without React warnings', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'warning' || message.type() === 'error') warnings.push(message.text())
  })
  page.on('pageerror', (error) => warnings.push(error.message))
  await page.goto('/')
  await expect(page.getByLabel('City').first()).toBeVisible()
  await expect(page.getByText('PO number').first()).toBeVisible()
  await expect(page.getByText('Invoice number').first()).toBeVisible()
  await expect(page.getByRole('option', { name: 'US dollar' }).first()).toBeAttached()
  await expect(page.getByLabel('Name').first()).toBeVisible()
  await expect(page.getByText('Supplier').first()).toBeVisible()
  const reactWarnings = warnings.filter((line) => /Warning|Invalid/i.test(line))
  expect(reactWarnings).toEqual([])
})

test('parity.json browserErrors in Chromium match the pinned errors', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#lmtq-parity')).toHaveAttribute('data-ready', 'true')
  const raw = await page.evaluate(() => (window as unknown as { __lmtqParity?: string }).__lmtqParity ?? '')
  const actual = JSON.parse(raw) as { name: string; errors: unknown }[]
  const expected = paritySets().flatMap((set) => set.records.map((row) => ({ name: set.name, errors: row.errors })))
  expect(actual).toEqual(expected)
})
