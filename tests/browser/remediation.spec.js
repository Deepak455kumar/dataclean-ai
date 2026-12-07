import { readFile, readdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { syntheticOrders } from '../../src/engine/demo.js'

const file = (name, contents) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(contents) })
const original = (page) => page.getByRole('table', { name: 'Original data', exact: true })
const cleaned = (page) => page.getByRole('table', { name: 'Cleaned data', exact: true })

async function openImport(page) {
  await page.getByRole('button', { name: 'Replace file' }).click()
  return page.getByRole('dialog', { name: 'Import a CSV' })
}

async function begin(page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'demo_orders.csv' })).toBeVisible()
}

test('retains an ambiguous file for explicit header confirmation and shows the chosen interpretation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await begin(page)
  const dialog = await openImport(page)
  await dialog.locator('input[type=file]').setInputFiles(file('all-text.csv', 'Alice,Red\r\nBob,Blue\nZoe,Green'))
  await expect(dialog.getByRole('alert')).toContainText('The header is ambiguous')
  await expect(dialog.getByRole('button', { name: 'Retry import' })).toBeDisabled()
  await dialog.getByLabel('Header row').selectOption('absent')
  await dialog.getByRole('button', { name: 'Retry import' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel('Dataset information')).toContainText('No header · Comma')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await expect(original(page).getByRole('columnheader', { name: 'Column 1' })).toBeVisible()
  await expect(original(page).getByRole('cell', { name: 'Alice' })).toBeVisible()
  await expect(original(page).getByRole('cell', { name: 'Zoe' })).toBeVisible()
})

test('blocks a duplicate wire header after protection', async ({ page }) => {
  await begin(page)
  const dialog = await openImport(page)
  await dialog.locator('input[type=file]').setInputFiles(file('headers-collision.csv', "-Amount,'-amount,Id\n2,3,4"))
  await expect(page.getByRole('heading', { name: 'headers-collision.csv' })).toBeVisible()
  await page.getByRole('button', { name: 'Export Clean CSV' }).click()
  const exportDialog = page.getByRole('dialog', { name: 'Export cleaned CSV' })
  await expect(exportDialog.getByRole('alert')).toContainText('spreadsheet protection would make two column headers identical')
  await expect(exportDialog.getByRole('button', { name: 'Download CSV' })).toBeDisabled()
})

test('preserves exact source text in numeric preview, requires confirmation, and checks wire export', async ({ page }) => {
  await begin(page)
  const dialog = await openImport(page)
  await dialog.locator('input[type=file]').setInputFiles(file('decimal.csv', 'Value,Id\n0.1234567890123456789,1\n-0.500,2\n1.25e2,3'))
  await expect(page.getByRole('heading', { name: 'decimal.csv' })).toBeVisible()
  await page.getByLabel('Add transformation').selectOption('convert')
  const conversion = page.getByRole('dialog', { name: 'Convert types' })
  await conversion.getByLabel('Value', { exact: true }).check()
  await conversion.getByRole('button', { name: 'Add step' }).click()
  await page.getByRole('button', { name: 'Preview Changes' }).click()
  await expect(cleaned(page).getByRole('cell', { name: '0.1234567890123456789', exact: true })).toBeVisible()
  await expect(cleaned(page).getByText('125', { exact: true })).toBeVisible()
  await expect(page.getByText('1 cell was left unchanged to preserve numeric precision.')).toBeVisible()
  await page.getByRole('button', { name: 'Apply Changes' }).click()
  const apply = page.getByRole('dialog', { name: 'Apply the cleaning recipe?' })
  await expect(apply.getByText(/exact precision cannot be preserved/)).toBeVisible()
  await apply.getByRole('button', { name: 'Confirm and apply' }).click()
  await expect(apply).toBeHidden()
  await page.getByRole('button', { name: 'Export Clean CSV' }).click()
  const exportDialog = page.getByRole('dialog', { name: 'Export cleaned CSV' })
  await expect(exportDialog.getByText('1 field will receive a protective apostrophe.')).toBeVisible()
  const pending = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: 'Download CSV' }).click()
  const output = await readFile(await (await pending).path(), 'utf8')
  expect(output).toBe('"Value","Id"\r\n"0.1234567890123456789","1"\r\n"\'-0.5","2"\r\n"125","3"')
})

test('cancels a near-limit read and keeps the last successful dataset', async ({ page }) => {
  await begin(page)
  const dialog = await openImport(page)
  await dialog.evaluate((element) => {
    const observer = new MutationObserver(() => {
      const cancel = Array.from(element.querySelectorAll('button')).find((button) => button.textContent === 'Cancel import')
      if (cancel) { observer.disconnect(); cancel.click() }
    })
    observer.observe(element, { childList: true, subtree: true })
  })
  await dialog.locator('input[type=file]').setInputFiles(file('cancelled.csv', syntheticOrders(38_000, 4)))
  await expect(dialog.getByRole('status')).toContainText('Import cancelled')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('heading', { name: 'demo_orders.csv' })).toBeVisible()
  await expect(original(page)).toBeVisible()
})

test('recovers from a worker error on the next import', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = globalThis.Worker
    globalThis.Worker = class extends NativeWorker {
      postMessage(message, ...args) {
        if (message.action === 'load' && message.args[0]?.name === 'test-worker-error.csv') {
          queueMicrotask(() => this.dispatchEvent(new ErrorEvent('error', { cancelable: true })))
        } else {
          super.postMessage(message, ...args)
        }
      }
    }
  })
  await begin(page)
  const dialog = await openImport(page)
  await dialog.locator('input[type=file]').setInputFiles(file('test-worker-error.csv', 'Name,Count\nA,1'))
  await expect(dialog.getByRole('alert')).toContainText('The data worker stopped')
  await dialog.locator('input[type=file]').setInputFiles(file('recovered.csv', 'Name,Count\nA,1'))
  await expect(page.getByRole('heading', { name: 'recovered.csv' })).toBeVisible()
  await expect(original(page).getByRole('cell', { name: 'A', exact: true })).toBeVisible()
})

test('rejects a malformed message and still handles valid worker requests', async ({ page }) => {
  await begin(page)
  const asset = (await readdir(new URL('../../dist/assets', import.meta.url))).find((name) => /^worker-.*\.js$/.test(name))
  expect(asset).toBeTruthy()
  const result = await page.evaluate(async (name) => {
    const worker = new Worker('/assets/' + name, { type: 'module' })
    function call(value) {
      return new Promise((resolve, reject) => {
        worker.onerror = reject
        worker.onmessage = ({ data }) => { if (!data.progress) resolve(data) }
        worker.postMessage(value)
      })
    }
    try {
      const malformed = await call(null)
      const valid = await call({ id: 1, action: 'load', args: [null, { header: 'present', delimiter: ',' }] })
      return [malformed.code, valid.result.before.totalRows]
    } finally {
      worker.terminate()
    }
  }, asset)
  expect(result).toEqual(['invalid-request', 72])
})
