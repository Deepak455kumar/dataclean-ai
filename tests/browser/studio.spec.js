import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { syntheticOrders } from '../../src/engine/demo.js'

const csv = (name, contents) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(contents) })
const workflow = (page) => page.getByRole('navigation', { name: 'CSV workflow' })
const dataTable = (page, name = 'Original data') => page.getByRole('table', { name, exact: true })

async function upload(page, file, settings = {}) {
  await page.getByRole('button', { name: 'Replace file' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import a CSV' })
  if (settings.header) await dialog.getByLabel('Header row').selectOption(settings.header)
  if (settings.delimiter) await dialog.getByLabel('Delimiter').selectOption(settings.delimiter)
  await dialog.locator('input[type=file]').setInputFiles(file)
  return dialog
}

async function addStep(page, kind, configure) {
  await page.getByLabel('Add transformation').selectOption(kind)
  const dialog = page.getByRole('dialog')
  await configure?.(dialog)
  await dialog.getByRole('button', { name: 'Add step' }).click()
}

async function previewAndApply(page, destructive = true) {
  await page.getByRole('button', { name: 'Preview Changes' }).click()
  await expect(dataTable(page, 'Cleaned data')).toBeVisible()
  await page.getByRole('button', { name: 'Apply Changes' }).click()
  if (destructive) await page.getByRole('button', { name: 'Confirm and apply' }).click()
  await expect(page.getByRole('status')).toContainText('Changes applied')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'demo_orders.csv' })).toBeVisible()
  await expect(dataTable(page)).toBeVisible()
})

test('opens the file picker and profiles imported data', async ({ page }) => {
  await expect(dataTable(page).getByRole('row')).toHaveCount(9)
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByText('Showing 9–16 of 72')).toBeVisible()
  await page.getByRole('button', { name: 'Previous page' }).click()
  await expect(page.getByText('Showing 1–8 of 72')).toBeVisible()
  const dialog = await upload(page, csv('inventory.csv', 'Item;Price;Active\nCafé;0;false\n雪;2;true\nEmpty;;false'))
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'inventory.csv' })).toBeVisible()
  await expect(page.getByLabel('Dataset information')).toContainText('3 rows · 3 columns')
  await workflow(page).getByRole('button', { name: 'Diagnose' }).click()
  const profiles = page.getByRole('table', { name: 'Column profiles' })
  await expect(profiles.getByRole('row', { name: /^Price/ })).toContainText('numeric')
  await expect(profiles.getByRole('row', { name: /^Price/ })).toContainText('Min 0 · Max 2 · Mean 1 · Median 1')
  await expect(profiles.getByRole('row', { name: /^Active/ })).toContainText('boolean')
  await expect(page.getByRole('heading', { name: 'Cleaning suggestions' })).toBeVisible()
})

test('imports by dropping a CSV and renders markup as literal text', async ({ page }) => {
  const file = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['Name,Count\n"<b>literal</b>",1'], 'dropped.csv', { type: 'text/csv' }))
    return transfer
  })
  await page.getByRole('region', { name: 'Dataset information' }).dispatchEvent('drop', { dataTransfer: file })
  await expect(page.getByRole('heading', { name: 'dropped.csv' })).toBeVisible()
  await expect(dataTable(page).getByText('<b>literal</b>', { exact: true })).toBeVisible()
  await expect(dataTable(page).locator('b')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('1 data row profiled.')
})

test('previews, confirms and applies keyed cleanup, inspects removed rows, then undoes', async ({ page }) => {
  await upload(page, csv('orders.csv', 'ID,Product,Date\n1,"  A  ",20/04/2026\n1,Second,03/04/2026\n2,"  C  ",bad'))
  await expect(page.getByRole('heading', { name: 'orders.csv' })).toBeVisible()
  await workflow(page).getByRole('button', { name: 'Repair' }).click()
  await addStep(page, 'duplicates', async (dialog) => {
    await dialog.getByLabel('Match').selectOption('selected')
    await dialog.getByLabel('Keep').selectOption('last')
    await dialog.getByLabel('ID', { exact: true }).check()
  })
  await addStep(page, 'text', (dialog) => dialog.getByLabel('Product', { exact: true }).check())
  await addStep(page, 'dates', (dialog) => dialog.getByLabel('Date', { exact: true }).check())
  await page.getByRole('button', { name: 'Preview Changes' }).click()
  await expect(dataTable(page, 'Cleaned data').getByText('Second')).toBeVisible()
  await expect(dataTable(page, 'Cleaned data').getByRole('row')).toHaveCount(3)
  await expect(dataTable(page, 'Cleaned data').getByText('03/04/2026')).toBeVisible()
  await expect(page.getByText(/2 preserved/)).toBeVisible()
  await expect(page.getByText('1 row marked for removal.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'View 1 removed' }).click()
  await expect(dataTable(page, 'Removed rows').getByText('20/04/2026')).toBeVisible()
  await page.getByRole('button', { name: 'Apply Changes' }).click()
  await expect(page.getByRole('dialog', { name: 'Apply the cleaning recipe?' })).toBeVisible()
  await page.getByRole('button', { name: 'Confirm and apply' }).click()
  await expect(page.getByRole('status')).toContainText('Changes applied')
  await expect(dataTable(page, 'Cleaned data').getByRole('row')).toHaveCount(3)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Restored')
  await expect(dataTable(page, 'Cleaned data').getByRole('row')).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
})

test('undoes the last applied operation while retaining earlier recipe results', async ({ page }) => {
  await previewAndApply(page)
  await expect(dataTable(page, 'Cleaned data').getByText('2026-11-14')).toBeVisible()
  await page.getByRole('button', { name: 'Undo last applied step' }).click()
  await expect(page.getByRole('status')).toContainText('Reversed the last applied step')
  await expect(dataTable(page, 'Cleaned data').getByText('14/11/2026')).toBeVisible()
  await expect(page.getByText('Showing 1–8 of 64')).toBeVisible()
})

test('exports actual data with preserved quoting and formula-safe serialization', async ({ page }) => {
  await upload(page, csv('unicode.csv', 'Name,Note,Value\r\n"雪, Café","Line 1\r\nLine ""2"""," =1+1"'), { header: 'present' })
  await expect(page.getByRole('heading', { name: 'unicode.csv' })).toBeVisible()
  await addStep(page, 'rename', async (dialog) => {
    await dialog.getByLabel('Name', { exact: true }).check()
    await dialog.getByLabel('New column name').fill('Product')
  })
  await previewAndApply(page, false)
  await workflow(page).getByRole('button', { name: 'Export' }).click()
  await expect(page.getByRole('dialog', { name: 'Export cleaned CSV' }).getByText('unicode-cleaned.csv')).toBeVisible()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download CSV' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('unicode-cleaned.csv')
  const saved = await readFile(await download.path(), 'utf8')
  expect(saved).toBe('"Product","Note","Value"\r\n"雪, Café","Line 1\r\nLine ""2""","\' =1+1"')
  await expect(page.getByRole('status')).toContainText('1 formula-like field was escaped')
})

test('rejects unsupported and malformed files without losing the current dataset', async ({ page }) => {
  const dialog = await upload(page, csv('wrong.xlsx', 'x,y'))
  await expect(dialog.getByRole('alert')).toContainText('Choose a .csv file')
  await dialog.locator('input[type=file]').setInputFiles(csv('broken.csv', 'Name,Note\nKim,"open'))
  await expect(dialog.getByRole('alert')).toContainText('CSV record 2')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('heading', { name: 'demo_orders.csv' })).toBeVisible()
  await expect(dataTable(page)).toBeVisible()
})

test('requires explicit confirmation to download header-only data', async ({ page }) => {
  await upload(page, csv('headers.csv', 'ID,Note\n'), { header: 'present' })
  await expect(page.getByRole('heading', { name: 'headers.csv' })).toBeVisible()
  await workflow(page).getByRole('button', { name: 'Export' }).click()
  await expect(page.getByRole('button', { name: 'Download CSV' })).toBeDisabled()
  await page.getByLabel('Export headers only').check()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download CSV' }).click()
  expect(await readFile(await (await pending).path(), 'utf8')).toBe('"ID","Note"\r\n')
})

test('imports and previews a near-limit file inside the worker without sending data', async ({ page }) => {
  const external = []
  const outbound = []
  page.on('request', (request) => {
    if (!request.url().startsWith('http://localhost:4175/')) external.push(request.url())
    if (request.method() !== 'GET') outbound.push(request.method())
  })
  const file = csv('performance-near-limit.csv', syntheticOrders(38_000, 4))
  expect(file.buffer.length).toBeGreaterThan(9 * 1024 * 1024)
  expect(file.buffer.length).toBeLessThan(10 * 1024 * 1024)
  const start = performance.now()
  await upload(page, file)
  await expect(page.getByLabel('Dataset information')).toContainText('38,000 rows · 10 columns', { timeout: 20_000 })
  const imported = performance.now()
  await addStep(page, 'duplicates')
  const startPreview = performance.now()
  await page.getByRole('button', { name: 'Preview Changes' }).click()
  await expect(dataTable(page, 'Cleaned data')).toBeVisible({ timeout: 20_000 })
  console.log(`Browser near-limit sample: ${file.buffer.length} bytes, import UI ${Math.round(imported - start)} ms, preview UI ${Math.round(performance.now() - startPreview)} ms`)
  expect(external).toEqual([])
  expect(outbound).toEqual([])
})
