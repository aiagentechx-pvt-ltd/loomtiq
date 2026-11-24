import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function paste(page: Page, text: string) {
  await page.locator('.lmtq-form-lines').evaluate((element, value) => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  }, text)
}

test('server mode shows the host row count', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?mode=server&total=500')
  await expect(page.getByRole('status', { name: 'Row count' })).toHaveText('500 rows')
  await expect(page.getByText('5 rows')).toHaveCount(0)
  await expect(page.getByText('PO-10001').first()).toBeVisible()
  const result = await new AxeBuilder({ page }).analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, serious.map((item) => item.id).join(', ')).toEqual([])
})

test('input sheet paste lists errors and keeps formula text', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=sheet')
  await expect(page.getByRole('form', { name: 'Input sheet' })).toBeVisible()
  await paste(page, 'sku\tqty\tnote\nBAD\t=SUM(A1)\tn')
  await expect(page.getByRole('alert')).toContainText('=SUM(A1)')
  await expect(page.getByRole('button', { name: 'Add rows' })).toHaveCount(0)
  await expect(page.getByLabel('SKU')).toHaveValue('OLD')

  const markup = '<img src=x onerror=alert(1)>'
  await paste(page, `sku\tqty\tnote\nNEW\t2\t${markup}`)
  await expect(page.getByRole('status')).toHaveText('1 rows ready')
  await page.getByRole('button', { name: 'Add rows' }).click()
  await expect(page.getByLabel('Note').last()).toHaveValue(markup)
  await expect(page.locator('img')).toHaveCount(0)
  await expect(page.getByLabel('SKU').last()).toHaveValue('NEW')
})
