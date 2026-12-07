import { cpus, platform } from 'node:os'
import { readCsvFile, serializeCsv } from '../src/engine/csv.js'
import { syntheticOrders } from '../src/engine/demo.js'
import { assess } from '../src/engine/profile.js'
import { newStep, runRecipe } from '../src/engine/recipe.js'

const cases = [
  { label: 'Demo', rows: 72, extraColumns: 0 },
  { label: 'Medium', rows: 10_000, extraColumns: 0 },
  { label: 'Near byte limit', rows: 38_000, extraColumns: 4 },
  { label: 'Near cell limit', rows: 10_000, width: 100 },
]
const steps = [
  newStep('duplicates', 'dup'),
  { ...newStep('text', 'text'), columns: ['c1'], spaces: true },
  { ...newStep('dates', 'dates'), columns: ['c3'] },
]
const names = ['Read + parse', 'Analyze', 'Clean + reprofile', 'Serialize']
const report = []
for (const { label, rows, extraColumns, width } of cases) {
  const columns = width ?? 6 + extraColumns
  const source = width
    ? `${Array.from({ length: width }, (_, i) => `Column ${i + 1}`).join(',')}\n${'2,'.repeat(width - 1).concat('2\n').repeat(rows)}`
    : syntheticOrders(rows, extraColumns)
  const file = new File([source], 'benchmark.csv', { type: 'text/csv' })
  const runs = []
  for (let run = 0; run < 6; run++) {
    const t0 = performance.now()
    const original = await readCsvFile(file, { header: 'present', delimiter: ',' })
    const t1 = performance.now()
    const profile = assess(original)
    const t2 = performance.now()
    const cleaned = runRecipe(original, width ? steps.slice(0, 1) : steps)
    const t3 = performance.now()
    const output = serializeCsv(cleaned.data)
    const t4 = performance.now()
    if (profile.summary.totalRows !== rows || !output.csv.length) throw new Error('Benchmark output failed validation.')
    if (run > 0) runs.push([t1 - t0, t2 - t1, t3 - t2, t4 - t3])
  }
  const timings = Object.fromEntries(names.map((name, i) => [name, runs.map((run) => run[i]).sort((a, b) => a - b)[2].toFixed(1)]))
  report.push({ sample: label, rows, columns, bytes: file.size, ...timings })
}
console.log(`Node ${process.version} · ${platform()} · ${cpus()[0].model} · Median of five runs, ms`)
console.table(report)
