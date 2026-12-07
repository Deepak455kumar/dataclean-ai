import { dateLike, hasWhitespace, isMissing, numeric, numericStats, valueType } from './values.js'

export const weights = Object.freeze({ missing: 35, duplicates: 25, types: 20, formatting: 20 })
const rate = (count, total) => total ? count / total : 0
export const percent = (count, total) => rate(count, total) * 100

export function duplicateIds(data, indices = data.columns.map((_, i) => i), keep = 'first') {
  const seen = new Set()
  const duplicates = new Set()
  const { rows } = data
  for (let offset = 0; offset < rows.length; offset++) {
    const { id, cells } = rows[keep === 'last' ? rows.length - offset - 1 : offset]
    const key = JSON.stringify(indices.map((index) => cells[index]))
    if (seen.has(key)) duplicates.add(id)
    else seen.add(key)
  }
  return duplicates
}

export function assess(data) {
  const totalRows = data.rows.length
  const totalColumns = data.columns.length
  const totalCells = totalRows * totalColumns
  let missing = 0
  let whitespace = 0
  let dates = 0
  let types = 0
  let formatting = 0
  const duplicateRows = duplicateIds(data)
  const columns = data.columns.map((column, index) => {
    let blanks = 0
    let spaceCount = 0
    let dateShapes = 0
    let dateCount = 0
    const unique = new Set()
    const samples = []
    const counts = { text: 0, numeric: 0, boolean: 0, date: 0 }
    const numbers = []
    for (const { cells } of data.rows) {
      const value = cells[index]
      if (isMissing(value)) { blanks++; continue }
      if (!unique.has(value) && samples.length < 3) samples.push(value.slice(0, 120))
      unique.add(value)
      const typ = valueType(value)
      counts[typ]++
      if (typ === 'numeric') numbers.push(numeric(value))
      if (typ === 'date' || (typ === 'text' && dateLike(value))) dateShapes++
      if (hasWhitespace(value)) spaceCount++
    }
    const present = totalRows - blanks
    const inferred = Object.keys(counts).filter((key) => counts[key])
    const isDateColumn = present > 0 && dateShapes >= present * 0.6 && dateShapes > counts.numeric
    let formatted = spaceCount
    if (isDateColumn) {
      for (const { cells } of data.rows) {
        const value = cells[index]
        if (isMissing(value) || (/^\d{4}-\d{2}-\d{2}$/.test(value) && valueType(value) === 'date')) continue
        dateCount++
        if (!hasWhitespace(value)) formatted++
      }
    }
    const inconsistent = present - Math.max(...Object.values(counts))
    const type = !present ? 'empty' : inferred.length === 1 ? inferred[0] : 'mixed'
    missing += blanks
    whitespace += spaceCount
    dates += dateCount
    formatting += formatted
    types += inconsistent
    return {
      ...column, type, missing: blanks, missingPercent: percent(blanks, totalRows), unique: unique.size,
      completeness: present ? percent(present, totalRows) : 0, samples, whitespace: spaceCount, dates: dateCount,
      isDateColumn, stats: type === 'numeric' ? numericStats(numbers) : null,
    }
  })
  const penalties = {
    missing: rate(missing, totalCells) * weights.missing,
    duplicates: rate(duplicateRows.size, totalRows) * weights.duplicates,
    types: rate(types, totalCells - missing) * weights.types,
    formatting: rate(formatting, totalCells) * weights.formatting,
  }
  const score = totalRows ? Math.round(100 - Object.values(penalties).reduce((sum, weight) => sum + weight, 0)) : null
  return {
    columns, duplicateRows,
    summary: {
      totalRows, totalColumns, totalCells, missing, missingPercent: percent(missing, totalCells),
      duplicates: duplicateRows.size, duplicatePercent: percent(duplicateRows.size, totalRows),
      whitespace, dates, types, formatting, penalties, score,
    },
  }
}
