import { expect, test, type Locator, type Page } from '@playwright/test'

async function selectBelowHeader(page: Page): Promise<Locator> {
  const selects = page.locator('tr.lmtq-grid-row .ant-select')
  await expect(selects.first()).toBeVisible()
  const count = await selects.count()
  for (let index = 0; index < count; index += 1) {
    const box = await selects.nth(index).boundingBox()
    if (box && box.y > 180 && box.y + box.height < 700) return selects.nth(index)
  }
  return selects.last()
}

test('antd Select and DatePicker in a 1,000-row grid do not clip, steal focus, or change row height', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?view=editors&rows=1000')
  const grid = page.getByRole('grid', { name: 'Editor proof' })
  await expect(grid).toBeVisible()
  const select = await selectBelowHeader(page)
  const row = select.locator('xpath=ancestor::tr[1]')
  const before = await row.boundingBox()
  expect(before).toBeTruthy()
  expect(before!.height).toBeGreaterThan(24)
  expect(before!.height).toBeLessThanOrEqual(40)

  await select.click()
  const dropdown = page.locator('.ant-select-dropdown:visible').last()
  await expect(dropdown).toBeVisible()
  const popup = await dropdown.boundingBox()
  const viewport = page.viewportSize()
  expect(popup).toBeTruthy()
  expect(viewport).toBeTruthy()
  expect(popup!.height).toBeGreaterThan(20)
  expect(popup!.y).toBeGreaterThanOrEqual(0)
  expect(popup!.y + popup!.height).toBeLessThanOrEqual(viewport!.height + 1)
  expect(popup!.x).toBeGreaterThanOrEqual(-1)
  expect(popup!.x + popup!.width).toBeLessThanOrEqual(viewport!.width + 1)
  const selectFocused = await page.evaluate(() => Boolean(document.activeElement?.closest('.ant-select, .ant-select-dropdown')))
  expect(selectFocused).toBe(true)
  await page.keyboard.press('Escape')

  const date = row.locator('.ant-picker').first()
  await date.click()
  const panel = page.locator('.ant-picker-dropdown:visible').last()
  await expect(panel).toBeVisible()
  const panelBox = await panel.boundingBox()
  expect(panelBox).toBeTruthy()
  expect(panelBox!.height).toBeGreaterThan(20)
  expect(panelBox!.y).toBeGreaterThanOrEqual(0)
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1)
  const dateFocused = await page.evaluate(() => Boolean(document.activeElement?.closest('.ant-picker, .ant-picker-dropdown')))
  expect(dateFocused).toBe(true)

  const after = await row.boundingBox()
  expect(after).toBeTruthy()
  expect(Math.abs(after!.height - before!.height)).toBeLessThan(1)

  const scroll = page.locator('.lmtq-grid-scroll')
  await scroll.evaluate((node) => {
    node.scrollTop = 36 * 800
  })
  await expect(page.locator('tr.lmtq-grid-row .ant-select').first()).toBeVisible()
  const deep = await selectBelowHeader(page)
  const deepRow = deep.locator('xpath=ancestor::tr[1]')
  const deepBox = await deepRow.boundingBox()
  expect(deepBox).toBeTruthy()
  expect(deepBox!.height).toBeLessThanOrEqual(40)
  await deep.click()
  const deepPopup = page.locator('.ant-select-dropdown:visible').last()
  await expect(deepPopup).toBeVisible()
  const deepPopupBox = await deepPopup.boundingBox()
  expect(deepPopupBox).toBeTruthy()
  expect(deepPopupBox!.y).toBeGreaterThanOrEqual(0)
  expect(deepPopupBox!.y + deepPopupBox!.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1)
})

test('antd Select and DatePicker commit the edited value onto the row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?view=editors&rows=1000')
  const select = page.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: /^Supplier / }) }).first()
  await expect(select).toBeVisible()
  const current = (await select.locator('.ant-select-content').innerText()).trim()
  const next = current === 'Lumen Freight' ? 'Harbour and Co' : 'Lumen Freight'
  const label = await select.getByRole('combobox').getAttribute('aria-label')
  const id = label?.slice('Supplier '.length) ?? ''
  await select.click()
  await page.locator('.ant-select-dropdown:visible').getByTitle(next).click()
  const status = page.getByRole('status', { name: 'Committed row' })
  await expect(status).toHaveText(`${id} ${next} 2026-10-28`)
  await expect(select.locator('.ant-select-content')).toHaveText(next)

  const date = page.getByRole('textbox', { name: `Ordered ${id}` })
  await date.click()
  await page.locator('.ant-picker-dropdown:visible td[title="2026-10-15"]').click()
  await expect(status).toHaveText(`${id} ${next} 2026-10-15`)
  await expect(date).toHaveValue('2026-10-15')

  const scroll = page.locator('.lmtq-grid-scroll')
  await scroll.evaluate((node) => {
    node.scrollTop = 36 * 400
  })
  await expect(page.getByRole('combobox', { name: `Supplier ${id}` })).toHaveCount(0)
  await scroll.evaluate((node) => {
    node.scrollTop = 0
  })
  await expect(select.locator('.ant-select-content')).toHaveText(next)
  await expect(date).toHaveValue('2026-10-15')
})