import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test('line commit keeps a failed row and saves the other row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=line-commit')
  await expect(page.getByRole('form', { name: 'Line commit' })).toBeVisible()
  const batches = page.getByLabel('Batch')
  await batches.nth(0).fill('BAD')
  await page.getByRole('button', { name: 'Save row a' }).click()
  await expect(page.getByText('Batch was refused')).toBeVisible()
  await expect(page.getByText('Batch is taken')).toBeVisible()
  await expect(batches.nth(0)).toHaveValue('BAD')

  await batches.nth(1).fill('B9')
  await page.getByRole('button', { name: 'Save row b' }).click()
  await expect(page.getByLabel('Version').nth(1)).toHaveValue('2')
  await expect(batches.nth(0)).toHaveValue('BAD')
  await expect(page.getByText('Batch was refused')).toBeVisible()
  await expect(batches.nth(1)).toHaveValue('B9')

  await page.getByRole('button', { name: 'Discard row a' }).click()
  await expect(batches.nth(0)).toHaveValue('S1')
  await expect(page.getByText('Batch was refused')).toHaveCount(0)

  const note = page.getByRole('button', { name: /Check the mill/ })
  await expect(batches.nth(0)).toHaveAttribute('aria-describedby', new RegExp(await note.getAttribute('id') ?? 'missing'))
  await note.press('Enter')
  await expect(page.locator('#note-activation')).toHaveText('Check the mill')

  const result = await new AxeBuilder({ page }).analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, serious.map((item) => `${item.id} ${item.nodes[0]?.html ?? ''}`).join(', ')).toEqual([])
})
