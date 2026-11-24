import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function expectAxeClean(page: Page, label: string) {
  // antd animates colour changes. Axe must read the settled colours.
  await page.waitForTimeout(500)
  const result = await new AxeBuilder({ page }).analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, `${label}: ${serious.map((item) => `${item.id} ${item.nodes[0]?.html ?? ''}`).join(', ')}`).toEqual([])
}

test('lookup stores the key, shows the label, and follows a rename', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=lookup')
  const box = page.getByRole('combobox', { name: 'Supplier' })
  await box.fill('nor')
  await page.getByRole('option', { name: /Northwind Glass/ }).click()
  await expect(page.getByText('Stored key: NWG-001')).toBeVisible()
  const grid = page.getByRole('grid', { name: 'Supplier grid' })
  await expect(grid).toContainText('Northwind Glass')
  await expect(grid).toContainText('not found')
  await page.getByRole('button', { name: 'Rename label' }).click()
  await expect(grid).toContainText('Northwind Renamed')
  await expect(page.getByText('Stored key: NWG-001')).toBeVisible()
  await expectAxeClean(page, 'lookup')
})
