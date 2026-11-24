import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function expectAxeClean(page: Page, label: string) {
  // antd animates colour changes. Axe must read the settled colours.
  await page.waitForTimeout(500)
  const result = await new AxeBuilder({ page }).analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, `${label}: ${serious.map((item) => `${item.id} ${item.nodes[0]?.html ?? ''}`).join(', ')}`).toEqual([])
}

test('purchase order form in light', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=form&theme=light')
  await expect(page.getByRole('form', { name: 'Purchase order' })).toBeVisible()
  await expect(page.getByText('Method')).toBeVisible()
  await expect(page.getByText('US dollar')).toBeVisible()
  await expect(page.getByLabel('Address')).toBeVisible()
  await expect(page.getByText('PO-10482')).toBeVisible()
  await expect(page.locator('#host-copy')).toHaveCSS('color', 'rgb(1, 2, 3)')
  await expectAxeClean(page, 'form light')
})

test('submit mode, line items, and armed action in light', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=form&theme=light')
  const sku = page.getByLabel('SKU').first()
  await sku.fill('GL-999')
  await expect(sku).toHaveValue('GL-999')
  await page.getByRole('button', { name: 'Reject' }).click()
  await expect(page.getByText('Press Enter to confirm')).toBeVisible()
  await page.waitForTimeout(450)
  await page.getByRole('button', { name: 'Reject' }).press('Enter')
  await expect(page.getByText('Armed')).toBeVisible()
  await page.goto('/?view=form&theme=light&mode=submit')
  await expect(page.getByRole('form', { name: 'Purchase order' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit' })).toBeEnabled()
  await expectAxeClean(page, 'submit light')
})

test('submit mode, line items, and armed action in dark', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=form&theme=dark&mode=submit')
  await expect(page.locator('.lmtq-form')).toHaveAttribute('data-theme', 'dark')
  const sku = page.getByLabel('SKU').first()
  await sku.fill('GL-998')
  await expect(sku).toHaveValue('GL-998')
  await page.getByRole('button', { name: 'Reject' }).click()
  await page.waitForTimeout(450)
  await page.getByRole('button', { name: 'Reject' }).press('Enter')
  await expect(page.getByText('Armed')).toBeVisible()
  await expect(page.locator('#host-copy')).toHaveCSS('color', 'rgb(1, 2, 3)')
  await expectAxeClean(page, 'submit dark')
})

test('virtualised line rows scroll and focus row 121 from the summary', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=lines')
  await expect(page.getByRole('form', { name: 'Lines' })).toBeVisible()
  const inputs = page.locator('.lmtq-form-lines tbody input')
  expect(await inputs.count()).toBeLessThan(40)
  const scroller = page.locator('.lmtq-form-lines-virtual')
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight
    element.dispatchEvent(new Event('scroll'))
  })
  await expect.poll(async () => inputs.count()).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Submit' }).click()
  await page.getByRole('button', { name: 'Must be at least 1' }).click()
  await expect(page.locator('[data-pointer="/lines/120/qty"] input')).toBeFocused()
})

test('purchase order form in dark', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=form&theme=dark')
  await expect(page.getByRole('form', { name: 'Purchase order' })).toBeVisible()
  await expect(page.locator('.lmtq-form')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('#host-copy')).toHaveCSS('color', 'rgb(1, 2, 3)')
  await expectAxeClean(page, 'form dark')
})
