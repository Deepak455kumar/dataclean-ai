import { checkImportCancellation, parseCsv, readCsvFile } from './engine/csv.js'
import { syntheticOrders } from './engine/demo.js'
import { CleaningSession } from './engine/session.js'
import { validWorkerRequest } from './engine/worker-protocol.js'

let active
let loading

async function load(file, options, progress) {
  if (loading) throw new Error('An import is already in progress.')
  loading = new AbortController()
  const { signal } = loading
  try {
    const source = file ? null : syntheticOrders()
    const parsed = file
      ? await readCsvFile(file, { ...options, signal, onProgress: (value) => progress(value, 'Reading and parsing CSV') })
      : parseCsv(source, { header: 'present', delimiter: ',' })
    progress(86, 'Profiling columns')
    if (file) await new Promise((resolve) => setTimeout(resolve, 0))
    checkImportCancellation(signal)
    const session = new CleaningSession(parsed, {
      name: file?.name ?? 'demo_orders.csv',
      size: file?.size ?? new TextEncoder().encode(source).byteLength,
      demo: !file, delimiter: parsed.delimiter, hasHeader: parsed.hasHeader,
    })
    if (file) await new Promise((resolve) => setTimeout(resolve, 0))
    checkImportCancellation(signal)
    active = session
    progress(100, 'Dataset ready')
    return session.inspect()
  } finally {
    loading = null
  }
}

self.addEventListener('message', async ({ data: message }) => {
  const id = Number.isSafeInteger(message?.id) ? message.id : null
  if (!validWorkerRequest(message)) {
    self.postMessage({ id, error: 'Invalid data worker request.', code: 'invalid-request' })
    return
  }
  const { action, args } = message
  const progress = (value, stage) => self.postMessage({ id, progress: { value, stage } })
  try {
    let result
    if (action === 'load') {
      result = await load(...args, progress)
    } else if (action === 'cancel') {
      loading?.abort()
      result = Boolean(loading)
    } else {
      if (!active) throw new Error('Load a CSV dataset first.')
      result = active[action](...args)
    }
    if (action === 'export') {
      result = { blob: new Blob([result.csv], { type: 'text/csv;charset=utf-8' }), escaped: result.escaped }
    }
    self.postMessage({ id, result })
  } catch (error) {
    self.postMessage({ id, error: error.message, code: error.code, delimiter: error.delimiter })
  }
})
