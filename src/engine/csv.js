import Papa from 'papaparse'
import { isMissing, valueType } from './values.js'

export const limits = Object.freeze({
  bytes: 10 * 1024 * 1024,
  rows: 100_000,
  columns: 100,
  cells: 1_000_000,
  field: 32_768,
})

const CHUNK_BYTES = 64 * 1024
const SAMPLE_SIZE = CHUNK_BYTES * 2
export const delimiters = Object.freeze([',', ';', '\t', '|'])
export const headerModes = Object.freeze(['auto', 'present', 'absent'])

export class CsvError extends Error {
  constructor(message, code, delimiter) {
    super(message)
    this.code = code
    this.delimiter = delimiter
  }
}

export function validateFile(file) {
  if (!/\.csv$/i.test(file.name)) throw new Error('Choose a .csv file. Excel and other file types are unsupported.')
  if (!file.size) throw new Error('This CSV file is empty.')
  if (file.size > limits.bytes) throw new Error('This CSV exceeds the 10 MiB file limit.')
}

function validateOptions({ header, delimiter }) {
  if (delimiter && !delimiters.includes(delimiter)) throw new Error('Choose a supported delimiter.')
  if (!headerModes.includes(header)) throw new Error('Choose a header setting.')
}

function detectHeader(rows, delimiter) {
  const [first, ...sample] = rows.slice(0, 21).map(({ cells }) => cells)
  const firstTypes = first.map(valueType)
  const observed = first.map((_, column) => new Set(sample
    .map((row) => row[column]).filter((value) => !isMissing(value)).map(valueType)))
  if (firstTypes.every((type) => type === 'text') && observed.some((types) => types.size === 1 && !types.has('text'))) return true
  if (firstTypes.some((type) => type !== 'text')
    && firstTypes.every((type, i) => type === 'text' || (observed[i].size === 1 && observed[i].has(type)))) return false
  throw new CsvError(
    'The header is ambiguous. Choose First row is a header or No header, then retry this file.',
    'header-choice', delimiter,
  )
}

function detectDelimiter(text, complete) {
  const counts = []
  let current = [0, 0, 0, 0]
  let quoted = false
  let fieldStart = true
  let hasContent = false
  for (let i = 0; i < text.length && counts.length < 16; i++) {
    const character = text[i]
    if (character === '"' && (quoted || fieldStart)) {
      if (quoted && text[i + 1] === '"') i++
      else quoted = !quoted
      fieldStart = false
      hasContent = true
    } else if (!quoted && (character === '\r' || character === '\n')) {
      if (character === '\r' && text[i + 1] === '\n') i++
      if (hasContent) counts.push(current)
      current = [0, 0, 0, 0]
      hasContent = false
      fieldStart = true
    } else if (!quoted) {
      const column = delimiters.indexOf(character)
      if (column >= 0) current[column]++
      fieldStart = column >= 0
      hasContent = true
    }
  }
  if (hasContent && (complete || !counts.length)) counts.push(current)
  const candidates = delimiters.map((separator, index) => ({
    separator,
    present: counts.some((record) => record[index] > 0),
    consistent: counts[0]?.[index] > 0 && counts.every((record) => record[index] === counts[0][index]),
  }))
  const consistent = candidates.filter((candidate) => candidate.consistent)
  if (consistent.length === 1) return consistent[0].separator
  const present = candidates.filter((candidate) => candidate.present)
  if (present.length === 1) return present[0].separator
  if (present.length > 1) {
    throw new CsvError('More than one delimiter fits this CSV sample. Choose the delimiter, then retry this file.', 'delimiter-choice')
  }
  return ','
}

// Only retained records and the current bounded field survive between writes.
class CsvParser {
  rows = []
  width = 0
  row = []
  field = ''
  fieldLength = 0
  fragments = null
  state = 'start'
  record = 1
  leadingBlanks = 0
  skipLf = false

  constructor(delimiter, header) {
    this.delimiter = delimiter
    this.header = header
  }

  fail(message) {
    throw new Error(`CSV record ${this.record}: ${message}`)
  }

  append(text, start = 0, end = text.length) {
    const length = end - start
    if (!length) return
    if (this.fieldLength + length > limits.field) this.fail('a field exceeds 32,768 characters.')
    const part = text.slice(start, end)
    if (!this.fieldLength) this.field = part
    else if (this.fragments) this.fragments.push(part)
    else this.fragments = [this.field, part]
    this.fieldLength += length
  }

  endField() {
    this.row.push(this.fragments ? this.fragments.join('') : this.field)
    this.field = ''
    this.fieldLength = 0
    this.fragments = null
    this.state = 'start'
  }

  addRow(cells) {
    const count = this.rows.length + 1
    const possibleHeader = this.header === 'absent' ? 0 : 1
    if (count > limits.rows + possibleHeader || count * this.width > limits.cells + possibleHeader * this.width) {
      this.fail('the CSV exceeds 100,000 data rows or 1,000,000 data cells.')
    }
    this.rows.push({ id: count - 1, cells })
  }

  addLeadingBlanks() {
    if (this.header === 'absent' && this.width === 1) {
      if (this.leadingBlanks > limits.rows) this.fail('the CSV exceeds 100,000 data rows.')
      for (let i = 0; i < this.leadingBlanks; i++) this.addRow([''])
    }
    this.leadingBlanks = 0
  }

  endRecord() {
    const blank = this.state === 'start' && !this.row.length
    if (blank && !this.width) this.leadingBlanks++
    if (!blank || this.width === 1) {
      this.endField()
      if (!this.width) {
        this.width = this.row.length
        this.addLeadingBlanks()
      }
      if (this.row.length !== this.width) {
        this.fail(`has ${this.row.length} fields. Expected ${this.width}. Check the delimiter and quotes.`)
      }
      this.addRow(this.row)
      this.row = []
    }
    this.record++
  }

  write(text) {
    if (text.includes('\0')) throw new Error('The CSV contains a null character. Check its encoding and file format.')
    let i = 0
    while (i < text.length) {
      const character = text[i]
      if (this.skipLf) {
        this.skipLf = false
        if (character === '\n') { i++; continue }
      }
      if (this.state === 'quoted') {
        const quote = text.indexOf('"', i)
        const end = quote === -1 ? text.length : quote
        this.append(text, i, end)
        i = end
        if (quote !== -1) { this.state = 'after-quote'; i++ }
        continue
      }
      if (character === this.delimiter) {
        this.endField()
        if (this.row.length >= limits.columns) this.fail('the CSV exceeds 100 columns.')
        if (this.width && this.row.length >= this.width) this.fail(`has more than ${this.width} fields. Check the delimiter and quotes.`)
      } else if (character === '\r' || character === '\n') {
        this.endRecord()
        this.skipLf = character === '\r'
      } else if (character === '"' && this.state !== 'plain') {
        if (this.state === 'after-quote') this.append('"')
        this.state = 'quoted'
      } else {
        if (character === '"' || this.state === 'after-quote') this.fail('a quoted field has an invalid closing quote or a quote appears inside an unquoted field.')
        this.state = 'plain'
        let end = i + 1
        while (end < text.length && text[end] !== this.delimiter && text[end] !== '"' && text[end] !== '\r' && text[end] !== '\n') end++
        this.append(text, i, end)
        i = end
        continue
      }
      i++
    }
  }

  finish() {
    if (this.state === 'quoted') this.fail('a quoted field is not closed.')
    if (this.row.length || this.state !== 'start') this.endRecord()
    if (!this.rows.length && this.leadingBlanks && this.header === 'absent') {
      this.width = 1
      this.addLeadingBlanks()
    }
    if (!this.rows.length) throw new Error('The CSV has no records.')
    const hasHeader = this.header === 'auto' ? detectHeader(this.rows, this.delimiter) : this.header === 'present'
    const names = hasHeader ? this.rows.shift().cells : Array.from({ length: this.width }, (_, i) => `Column ${i + 1}`)
    checkHeaders(names)
    if (this.rows.length > limits.rows || this.rows.length * this.width > limits.cells) {
      this.fail('the CSV exceeds 100,000 data rows or 1,000,000 data cells.')
    }
    if (hasHeader) for (const row of this.rows) row.id--
    return {
      columns: names.map((name, index) => ({ id: `c${index}`, name })),
      rows: this.rows,
      delimiter: this.delimiter,
      hasHeader,
    }
  }
}

export function parseCsv(text, { header = 'auto', delimiter = '' } = {}) {
  validateOptions({ header, delimiter })
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const parser = new CsvParser(delimiter || detectDelimiter(text.slice(0, SAMPLE_SIZE), text.length <= SAMPLE_SIZE), header)
  for (let offset = 0; offset < text.length; offset += CHUNK_BYTES) parser.write(text.slice(offset, offset + CHUNK_BYTES))
  return parser.finish()
}

export function checkImportCancellation(signal) {
  if (signal?.aborted) throw new CsvError('Import cancelled. The current dataset is unchanged.', 'cancelled')
}

export async function readCsvFile(file, { header = 'auto', delimiter = '', signal, onProgress } = {}) {
  validateFile(file)
  validateOptions({ header, delimiter })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let parser = delimiter ? new CsvParser(delimiter, header) : null
  let prefix = ''
  function decode(bytes, stream) {
    try { return decoder.decode(bytes, { stream }) }
    catch { throw new Error('This file could not be read as UTF-8 CSV.') }
  }
  for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
    checkImportCancellation(signal)
    const end = Math.min(file.size, offset + CHUNK_BYTES)
    let bytes
    try { bytes = await file.slice(offset, end).arrayBuffer() }
    catch { throw new Error('This CSV file could not be read.') }
    checkImportCancellation(signal)
    const text = decode(bytes, end < file.size)
    if (parser) {
      parser.write(text)
    } else {
      prefix += text
      if (end >= SAMPLE_SIZE || end === file.size) {
        parser = new CsvParser(detectDelimiter(prefix, end === file.size), header)
        parser.write(prefix)
        prefix = ''
      }
    }
    onProgress?.(Math.round(82 * end / file.size))
  }
  checkImportCancellation(signal)
  return parser.finish()
}

const FORMULA = /^(?:[\t\r\n]|[\s\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]*[=+\-@＝＋－＠])/u
const protect = (value) => FORMULA.test(value) ? "'" + value : value

function checkHeaders(names, exporting = false) {
  if (names.some(isMissing)) throw new Error('A header is blank. Give every column a name or choose No header.')
  if (new Set(names.map((name) => name.trim().toLowerCase())).size !== names.length) {
    if (exporting) {
      throw new CsvError('Export blocked: spreadsheet protection would make two column headers identical. Rename one of the columns and apply the recipe before exporting.', 'export-headers')
    }
    throw new Error('Column names must be unique, ignoring case. Rename repeated headers or choose No header.')
  }
}

function exportHeaders(data) {
  const fields = data.columns.map(({ name }) => protect(name))
  checkHeaders(fields, true)
  return fields
}

export function inspectCsvExport(data) {
  exportHeaders(data)
  let escaped = data.columns.filter(({ name }) => FORMULA.test(name)).length
  for (const { cells } of data.rows) for (const value of cells) if (FORMULA.test(value)) escaped++
  return { escaped }
}

export function serializeCsv(data) {
  const fields = exportHeaders(data)
  let escaped = fields.filter((field, index) => field !== data.columns[index].name).length
  const csv = Papa.unparse({
    fields,
    data: data.rows.map(({ cells }) => cells.map((value) => {
      const safe = protect(value)
      if (safe !== value) escaped++
      return safe
    })),
  }, { newline: '\r\n', quotes: true })
  return { csv, escaped }
}
