import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function expectAxeClean(page: Page, label: string) {
  // antd animates colour changes. Axe must read the settled colours.
  await page.waitForTimeout(500)
  const result = await new AxeBuilder({ page }).include('.lmtq-designer').analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, `${label}: ${serious.map((item) => `${item.id} ${item.nodes[0]?.html ?? ''}`).join(', ')}`).toEqual([])
}

test('grid designer keyboard, cards, dark preview, and modal menu', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/?view=grid-designer&frame=1')
  await page.getByRole('button', { name: 'Add City' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Add Code' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('grid', { name: 'Preview' })).toContainText('sample')
  await page.getByRole('button', { name: 'Move', exact: true }).first().focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Move down' }).press('Enter')
  const order = await page.locator('li[data-lmtq-sort]').evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''))
  expect(order[0]).toContain('Code')
  expect(order[1]).toContain('City')
  await page.getByRole('button', { name: 'City', exact: true }).press('Control+z')
  await expect(page.locator('li[data-lmtq-sort]').first()).toContainText('City')
  await page.getByRole('button', { name: 'Redo' }).press('Control+Shift+Z')
  await expect(page.locator('li[data-lmtq-sort]').first()).toContainText('Code')
  await expectAxeClean(page, 'grid designer light')

  await page.getByRole('button', { name: 'Dark' }).click()
  await expect(page.locator('.lmtq-grid')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Mobile' }).click()
  await expect(page.getByRole('list', { name: 'Cards' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Cards' })).toContainText('sample')
  await expect(page.getByRole('grid', { name: 'Preview' })).toHaveCount(0)
  await expectAxeClean(page, 'grid designer dark cards')

  await page.goto('/?view=marks')
  const bare = await plainStyles(page)
  await page.goto('/?view=grid-designer&theme=dark')
  expect(await plainStyles(page)).toEqual(bare)
  const dialog = page.getByRole('dialog', { name: 'Grid designer dialog' })
  await expect(dialog.getByRole('region', { name: 'Grid designer' })).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark')
  await dialog.getByRole('button', { name: 'Add City' }).click()
  await dialog.getByRole('button', { name: 'Add Code' }).click()
  await dialog.getByRole('button', { name: 'Move', exact: true }).first().click()
  const menu = dialog.getByRole('menu')
  await expect(menu).toHaveCSS('background-color', 'rgb(31, 31, 31)')
  const dialogBox = await dialog.boundingBox()
  const menuBox = await menu.boundingBox()
  expect(dialogBox).toBeTruthy()
  expect(menuBox).toBeTruthy()
  if (dialogBox && menuBox) {
    expect(menuBox.x).toBeGreaterThanOrEqual(dialogBox.x - 1)
    expect(menuBox.y).toBeGreaterThanOrEqual(dialogBox.y - 1)
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width + 1)
  }
  await menu.getByRole('menuitem', { name: 'Move down' }).click()
  const moved = await dialog.locator('li[data-lmtq-sort]').evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''))
  expect(moved[0]).toContain('Code')
  const frame = page.frameLocator('iframe[title="Grid designer frame"]')
  await expect(frame.getByRole('button', { name: 'Add City' })).toBeVisible()
  await expect(page.locator('#host-copy')).toHaveCSS('color', 'rgb(1, 2, 3)')

  await page.goto('/?view=grid-designer&narrow=1')
  await expect(page.getByText('The designer needs a container at least 1200 px wide.')).toBeVisible()

  await page.goto('/?view=grid-designer&frame=1&prefix=host')
  const root = page.locator('.host-root.lmtq-root')
  await expect(root).toHaveCSS('padding-top', '12px')
  await expect(root).toHaveCSS('background-color', 'rgb(245, 245, 245)')
})

async function plainStyles(page: Page) {
  const read = (selector: string) =>
    page.locator(selector).evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        color: style.color,
        fontSize: style.fontSize,
        marginTop: style.marginTop,
        paddingTop: style.paddingTop,
        backgroundColor: style.backgroundColor,
        display: style.display,
        listStyleType: style.listStyleType,
      }
    })
  return {
    p: await read('p.host-plain'),
    button: await read('button.host-plain'),
    ul: await read('ul.host-plain'),
  }
}
