import { assess, duplicateIds } from './profile.js'
import { exactNumeric, isMissing, normalizeText, numeric, numericStats, numericText, readDate } from './values.js'

export const stepTypes = {
  missing: { label: 'Fill blanks', description: 'Handle missing values' },
  duplicates: { label: 'Remove duplicates', description: 'Match exact cell values' },
  text: { label: 'Normalize text', description: 'Trim spaces or change case' },
  dates: { label: 'Standardize dates', description: 'Convert valid dates to ISO' },
  rename: { label: 'Rename column', description: 'Change a column header' },
  remove: { label: 'Remove columns', description: 'Drop fields from the output' },
  reorder: { label: 'Reorder column', description: 'Move a column to a new position' },
  convert: { label: 'Convert types', description: 'Convert supported representations' },
}

export const MAX_STEPS = 24
export const HISTORY_LIMIT = 20
const MAX_OUTPUT_CHARACTERS = 12 * 1024 * 1024

export const isDestructive = (step) => step.enabled !== false && (
  ['duplicates', 'remove', 'dates'].includes(step.kind)
  || (step.kind === 'missing' && ['drop', 'mean', 'median'].includes(step.method))
  || (step.kind === 'text' && (step.leading || step.trailing || step.spaces || step.casing !== 'keep'))
  || (step.kind === 'convert' && step.target !== 'text')
)

export function newStep(kind, id) {
  return {
    kind, id, enabled: true, columns: [],
    ...{
      missing: { method: 'mean', value: '' },
      duplicates: { match: 'all', keep: 'first' },
      text: { leading: true, trailing: true, spaces: false, casing: 'keep' },
      dates: { format: 'auto' },
      rename: { name: '' },
      reorder: { position: 1 },
      convert: { target: 'numeric', format: 'auto' },
    }[kind],
  }
}

function getIndices(columns, selected) {
  return selected.map((id) => {
    const index = columns.findIndex((column) => column.id === id)
    if (index < 0) throw new Error('A selected column was removed by an earlier step. Adjust the recipe order or selection.')
    return index
  })
}

function mode(values) {
  const frequencies = new Map()
  for (const value of values) frequencies.set(value, (frequencies.get(value) ?? 0) + 1)
  let best
  let count = 0
  for (const [value, frequency] of frequencies) {
    if (frequency > count) { best = value; count = frequency }
  }
  return best
}

function replaceCells(data, indices, transform, result) {
  let size = 0
  const rows = data.rows.map((row) => {
    let cells = row.cells
    for (const index of indices) {
      const old = cells[index]
      const value = transform(old, index)
      if (value === old) continue
      if (cells === row.cells) cells = row.cells.slice()
      cells[index] = value
      result.changed++
    }
    for (const cell of cells) size += cell.length
    if (size > MAX_OUTPUT_CHARACTERS) {
      throw new Error('This transformation would exceed the 12 Mi character output limit.')
    }
    return cells === row.cells ? row : { ...row, cells }
  })
  return { ...data, rows }
}

function fillValues(data, indices, step, result) {
  const replacements = new Map()
  const precisionColumns = new Set()
  for (const i of indices) {
    const present = data.rows.map(({ cells }) => cells[i]).filter((value) => !isMissing(value))
    if (step.method === 'constant') {
      if (isMissing(step.value) || step.value.length > 256) throw new Error('Enter a fill value between 1 and 256 characters.')
      if (present.some((value) => numeric(value) !== null || /^(true|false)$/i.test(value.trim()) || readDate(value).value || readDate(value).ambiguous)) {
        throw new Error('Custom text fill requires a text or empty column.')
      }
      replacements.set(i, step.value)
    } else if (step.method === 'mode') {
      replacements.set(i, mode(present))
    } else {
      const values = []
      for (const value of present) {
        const parsed = exactNumeric(value)
        if (parsed.precision) precisionColumns.add(i)
        else if (parsed.number === null) throw new Error('Mean and median require numeric values. Choose a numeric column or use mode.')
        else values.push(parsed.number)
      }
      if (precisionColumns.has(i)) continue
      const stats = numericStats(values)
      if (stats) replacements.set(i, numericText(stats[step.method]))
    }
  }
  return replaceCells(data, indices, (value, index) => {
    if (!isMissing(value)) return value
    const replacement = replacements.get(index)
    if (replacement == null) result.failures++
    if (precisionColumns.has(index)) result.precision++
    return replacement ?? value
  }, result)
}

function convert(value, step, result) {
  if (isMissing(value) || step.target === 'text') return value
  const type = step.kind === 'dates' ? 'date' : step.target
  if (type === 'numeric') {
    const parsed = exactNumeric(value)
    if (parsed.text !== null) return parsed.text
    if (parsed.precision) result.precision++
  }
  if (type === 'boolean') {
    const text = value.trim().toLowerCase()
    if (['true', 'yes', '1'].includes(text)) return 'true'
    if (['false', 'no', '0'].includes(text)) return 'false'
  }
  if (type === 'date') {
    const parsed = readDate(value, step.format)
    if (parsed.value) return parsed.value
    if (parsed.ambiguous) result.ambiguous++
  }
  result.failures++
  return value
}

function updateColumns(data, indices, step, result) {
  const columns = [...data.columns]
  const [index] = indices
  if (step.kind === 'rename') {
    const name = step.name.trim()
    if (!name || name.length > 128) throw new Error('Enter a column name between 1 and 128 characters.')
    if (columns.some((column, i) => i !== index && column.name.trim().toLowerCase() === name.toLowerCase())) {
      throw new Error('That column name already exists.')
    }
    result.columnsChanged = Number(columns[index].name !== name)
    columns[index] = { ...columns[index], name }
    return { ...data, columns }
  }
  const order = columns.map((_, position) => position)
  if (step.kind === 'remove') {
    if (indices.length === columns.length) throw new Error('Keep at least one column in the output.')
  } else {
    const destination = Number(step.position) - 1
    if (!Number.isInteger(destination) || destination < 0 || destination >= columns.length) {
      throw new Error(`Choose a position from 1 to ${columns.length}.`)
    }
    order.splice(index, 1)
    order.splice(destination, 0, index)
    result.columnsChanged = Number(index !== destination)
  }
  const kept = order.filter((i) => step.kind !== 'remove' || !indices.includes(i))
  if (step.kind === 'remove') result.columnsChanged = indices.length
  return {
    ...data, columns: kept.map((i) => columns[i]),
    rows: data.rows.map((row) => ({ ...row, cells: kept.map((i) => row.cells[i]) })),
  }
}

export function runRecipe(original, recipe) {
  if (recipe.length > MAX_STEPS) throw new Error(`A recipe can have up to ${MAX_STEPS} steps.`)
  let data = original
  const results = []
  const removedDuplicates = new Set()
  const removedRows = new Set()
  for (const step of recipe) {
    if (!step.enabled) continue
    const result = { id: step.id, changed: 0, removed: 0, failures: 0, precision: 0, ambiguous: 0, columnsChanged: 0 }
    try {
      const allColumns = step.kind === 'duplicates' && step.match === 'all'
      const indices = allColumns ? data.columns.map((_, i) => i) : getIndices(data.columns, step.columns)
      if (!indices.length) throw new Error('Select at least one column.')
      if (step.kind === 'duplicates' || (step.kind === 'missing' && step.method === 'drop')) {
        const dropped = step.kind === 'duplicates'
          ? duplicateIds(data, indices, step.keep)
          : new Set(data.rows.filter(({ cells }) => indices.some((i) => isMissing(cells[i]))).map(({ id }) => id))
        for (const id of dropped) {
          removedRows.add(id)
          if (step.kind === 'duplicates') removedDuplicates.add(id)
        }
        result.removed = dropped.size
        data = { ...data, rows: data.rows.filter(({ id }) => !dropped.has(id)) }
      } else if (step.kind === 'missing' && step.method !== 'leave') {
        data = fillValues(data, indices, step, result)
      } else if (step.kind === 'text') {
        data = replaceCells(data, indices, (value) => normalizeText(value, step), result)
      } else if (step.kind === 'dates' || step.kind === 'convert') {
        data = replaceCells(data, indices, (value) => convert(value, step, result), result)
        if (step.kind === 'convert' && step.target === 'text') {
          data = { ...data, columns: data.columns.map((column, i) =>
            indices.includes(i) ? { ...column, declaredType: 'text' } : column,
          ) }
          result.columnsChanged = indices.length
        }
      } else if (['rename', 'remove', 'reorder'].includes(step.kind)) {
        data = updateColumns(data, indices, step, result)
      }
    } catch (error) {
      throw new Error(`${stepTypes[step.kind].label}: ${error.message}`)
    }
    results.push(result)
  }
  return { data, profile: assess(data), results, removedDuplicates, removedRows }
}
