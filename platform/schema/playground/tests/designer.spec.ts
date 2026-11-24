import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

async function expectAxeClean(page: Page, label: string) {
  // antd animates colour changes. Axe must read the settled colours.
  await page.waitForTimeout(500)
  const result = await new AxeBuilder({ page }).analyze()
  const serious = result.violations.filter((item) => item.impact === 'serious' || item.impact === 'critical')
  expect(serious, `${label}: ${serious.map((item) => `${item.id} ${item.nodes[0]?.html ?? ''}`).join(', ')}`).toEqual([])
}

test('designer keyboard, modal, iframe, and host styles', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/?view=designer&frame=1')
  await page.getByLabel('Field name').fill('city')
  await page.getByLabel('Title').fill('City')
  await page.getByRole('button', { name: 'Add field' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'City', exact: true })).toHaveCount(2)
  await page.getByRole('button', { name: 'City', exact: true }).first().press('Control+z')
  await expect(page.getByRole('button', { name: 'City', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Redo' }).press('Control+Shift+Z')
  await expect(page.getByRole('button', { name: 'City', exact: true })).toHaveCount(2)
  await expectAxeClean(page, 'designer light')

  await page.goto('/?view=designer&frame=1&theme=dark')
  await expect(page.getByRole('region', { name: 'Form designer' })).toHaveAttribute('data-theme', 'dark')
  await expectAxeClean(page, 'designer dark')

  await page.goto('/?view=designer')
  await expect(page.locator('#host-copy')).toHaveCSS('color', 'rgb(1, 2, 3)')
  await expect(page.locator('#host-copy')).toHaveCSS('font-size', '19px')
  const dialog = page.getByRole('dialog', { name: 'Designer dialog' })
  await expect(dialog.getByLabel('Field name')).toBeVisible()
  await dialog.getByLabel('Field name').fill('city')
  await dialog.getByLabel('Title').fill('City')
  await dialog.getByRole('button', { name: 'Add field' }).click()
  await dialog.getByLabel('Field name').fill('code')
  await dialog.getByLabel('Title').fill('Code')
  await dialog.getByRole('button', { name: 'Add field' }).click()
  await dialog.getByRole('button', { name: 'Move', exact: true }).first().click()
  const menu = dialog.getByRole('menu')
  await expect(menu).toHaveCSS('background-color', 'rgb(255, 255, 255)')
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
  const order = await dialog.locator('li[data-lmtq-sort]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-lmtq-sort')))
  expect(order).toEqual(['/code', '/city'])
  const frame = page.frameLocator('iframe[title="Designer frame"]')
  await expect(frame.getByLabel('Field name')).toBeVisible()
  await expect(page.locator('#host-copy')).toHaveCSS('color', 'rgb(1, 2, 3)')

  await page.goto('/?view=designer&narrow=1')
  await expect(page.getByText('The designer needs a container at least 1200 px wide.')).toBeVisible()
})

test('unstyled host elements keep their styles, and classPrefix still uses the stylesheet', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/?view=marks')
  const bare = await plainStyles(page)
  await page.goto('/?view=designer')
  expect(await plainStyles(page)).toEqual(bare)
  await page.goto('/?view=form&theme=dark')
  expect(await plainStyles(page)).toEqual(bare)
  const form = page.getByRole('form', { name: 'Purchase order' })
  await expect(form).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark')
  await expect(form).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await page.goto('/?view=designer&frame=1&prefix=host')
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
