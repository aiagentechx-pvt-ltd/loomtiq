import { expect, test } from '@playwright/test'

test('CSP script-src self runs the designer and form on the interpreter', async ({ page }) => {
  const consoleViolations: string[] = []
  page.on('console', (message) => {
    if (/content security policy|refused to evaluate|unsafe-eval/i.test(message.text())) consoleViolations.push(message.text())
  })
  await page.setViewportSize({ width: 1400, height: 900 })
  const response = await page.goto('/?view=csp')
  expect(response?.headers()['content-security-policy'] ?? '').toContain("script-src 'self'")
  await expect(page.getByRole('form', { name: 'CSP form' })).toBeVisible()
  await page.getByRole('form', { name: 'CSP form' }).getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByRole('form', { name: 'CSP form' }).getByRole('button', { name: 'Required' })).toBeVisible()
  await expect(page.getByText('Saved')).toHaveCount(0)
  await expect(page.getByRole('form', { name: 'Preview' })).toBeVisible()
  await page.getByRole('form', { name: 'Preview' }).getByRole('button', { name: 'Submit' }).click()
  await expect(page.getByText('Preview accepted')).toBeVisible()
  const reported = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])
  expect(consoleViolations).toEqual([])
  expect(reported).toEqual([])
})
