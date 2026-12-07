import { expect, test } from '@playwright/test'

const sizes = [[1920, 1080], [1600, 900], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 700]]

for (const [width, height] of sizes) {
  test(`renders a usable dashboard at ${width}×${height}`, async ({ page }, info) => {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'demo_orders.csv' })).toBeVisible()
    await expect(page.getByRole('table', { name: 'Original data' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (width > 670) {
      const hero = await page.locator('.hero h1').boundingBox()
      const firstStep = await page.getByRole('button', { name: 'Import', exact: true }).boundingBox()
      expect(hero.x + hero.width).toBeLessThanOrEqual(firstStep.x + 1)
    }
    const geometry = await page.locator('.data-scroll').evaluate((element) => ({
      width: element.clientWidth, tableWidth: element.scrollWidth,
    }))
    if (width <= 390) expect(geometry.tableWidth).toBeGreaterThan(geometry.width)
    await expect(page.getByRole('heading', { name: 'Data Health' })).toBeVisible()
    await expect(page.getByRole('figure', { name: 'Data issue counts before and after cleaning' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Export Clean CSV' })).toBeEnabled()
    await expect(page.locator('.result-summary dl')).toBeVisible()
    expect((await page.locator('.result-summary dl').boundingBox()).width).toBeGreaterThan(width > 670 ? 150 : 200)
    await page.screenshot({ path: info.outputPath(`dashboard-${width}x${height}.png`), fullPage: true })
    await page.getByRole('button', { name: 'Export Clean CSV' }).click()
    await expect(page.getByRole('dialog', { name: 'Export cleaned CSV' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Export Clean CSV' })).toBeFocused()
    expect(errors).toEqual([])
  })
}
