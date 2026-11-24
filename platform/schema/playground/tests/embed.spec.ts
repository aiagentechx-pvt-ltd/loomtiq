import { expect, test } from '@playwright/test'

test('a parent outside the static allow-list never receives lmtq:ready', async ({ page }) => {
  await page.addInitScript(() => {
    const posted: unknown[] = []
    ;(window as unknown as { __lmtqPosted?: unknown[] }).__lmtqPosted = posted
    const parent = window.parent
    const send = parent.postMessage.bind(parent)
    parent.postMessage = ((data: unknown, origin?: string) => {
      posted.push(data)
      send(data, origin ?? window.location.origin)
    }) as typeof parent.postMessage
  })
  await page.goto('/?view=embed-guest&parent=https://evil.example')
  await page.waitForTimeout(350)
  const types = await page.evaluate(() =>
    ((window as unknown as { __lmtqPosted?: { type?: string }[] }).__lmtqPosted ?? []).map((item) => item?.type),
  )
  expect(types).not.toContain('lmtq:ready')
  await expect(page.getByRole('alert')).toHaveText('This parent origin is not allowed to embed the form.')
})

test('an iframe submit is delivered and a forged message is ignored', async ({ page }) => {
  await page.goto('/?view=embed')
  await expect(page.locator('#embed-status')).toHaveText('ready')
  await page.evaluate(() => {
    window.postMessage(
      { type: 'lmtq:submit', version: 1, id: 'forged', payload: { record: { name: 'evil' }, elapsedMs: 1 } },
      window.location.origin,
    )
  })
  await expect(page.locator('#embed-status')).toHaveText('ready')
  const frame = page.frameLocator('iframe[title="lmtq embed"]')
  await frame.getByLabel('Name').fill('Alpha')
  await frame.getByRole('button', { name: 'Submit' }).click()
  await expect(page.locator('#embed-status')).toHaveText('Alpha')
})
