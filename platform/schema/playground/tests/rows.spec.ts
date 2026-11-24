import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function expectAxeClean(page: Page, label: string) {
  // antd animates colour changes. Axe must read the settled colours.
  await page.waitForTimeout(500)
  const result = await new AxeBuilder({ page }).analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, `${label}: ${serious.map((item) => item.id).join(', ')}`).toEqual([])
}

test('row actions, detail rows, and axe', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?view=rows&controlled=1')
  await expect(page.getByRole('grid', { name: 'Row features' })).toBeVisible()
  await page.getByRole('button', { name: 'Approve' }).first().click()
  await expect(page.locator('#action-log')).toHaveText('approve:r0')
  const blocked = page.getByRole('button', { name: 'Approve' }).nth(1)
  await expect(blocked).toHaveAttribute('title', 'Needs a reviewer')
  await expect(blocked).toHaveAttribute('aria-disabled', 'true')
  const described = await blocked.getAttribute('aria-describedby')
  expect(described).toBeTruthy()
  await expect(page.locator(`[id="${described ?? ''}"]`)).toHaveText('Needs a reviewer')
  await page.getByRole('button', { name: 'Reject' }).first().click()
  await expect(page.getByRole('alertdialog')).toContainText('Reject this row?')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reject' }).click()
  await expect(page.locator('#action-log')).toHaveText('reject:r0')
  await expect(page.getByRole('row', { name: /Row 0/ })).toContainText('Rejected by host')

  await page.locator('[data-lmtq-active="true"]').focus()
  await page.keyboard.press('a')
  await expect(page.getByRole('button', { name: 'Approve' }).first()).toBeFocused()

  await page.getByRole('button', { name: 'Expand row r0' }).click()
  await expect(page.getByRole('button', { name: 'Collapse row r0' })).toHaveAttribute('aria-expanded', 'true')
  const detail = page.getByText('Detail r0')
  await expect(detail).toBeVisible()
  await expect(page.locator('tr.lmtq-grid-detail')).toContainText('Detail r0')
  await page.locator('[data-lmtq-active="true"]').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(detail).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText('Detail r0')).toBeVisible()
  await expectAxeClean(page, 'row features')
})

test('a 1000-row detail is measured and stays with its row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?view=rows&count=1000')
  const scroller = page.locator('.lmtq-grid-scroll')
  await expect(page.getByRole('grid', { name: 'Row features' })).toBeVisible()
  const before = await scroller.evaluate((element) => element.scrollHeight)
  const collapsed = await page.locator('tbody .lmtq-grid-row').count()
  expect(collapsed).toBeGreaterThan(0)
  expect(collapsed).toBeLessThan(80)
  await page.getByRole('button', { name: 'Expand row r0' }).click()
  await expect(page.getByText('Detail r0')).toBeVisible()
  await expect.poll(async () => scroller.evaluate((element) => element.scrollHeight)).toBeGreaterThan(before + 100)
  const together = await page.evaluate(() => {
    const detail = document.querySelector('tr.lmtq-grid-detail')
    return Boolean(detail?.parentElement?.querySelector('.lmtq-grid-row'))
  })
  expect(together).toBe(true)
  expect(await page.locator('tbody .lmtq-grid-row').count()).toBeLessThan(80)
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect(page.getByText('Detail r0')).toHaveCount(0)
  await scroller.evaluate((element) => {
    element.scrollTop = 0
  })
  await expect(page.getByText('Detail r0')).toBeVisible()
})
