import { describe, expect, it } from 'vitest'
import { inspectCsvExport, limits, parseCsv, readCsvFile, serializeCsv } from '../../src/engine/csv.js'
import { newStep, runRecipe } from '../../src/engine/recipe.js'
import { CleaningSession } from '../../src/engine/session.js'
import { exactNumeric } from '../../src/engine/values.js'
import { validWorkerRequest } from '../../src/engine/worker-protocol.js'

const withHeader = (text) => parseCsv(text, { header: 'present', delimiter: ',' })
const file = (text) => new File([text], 'test.csv')
const values = (data) => data.rows.map(({ cells }) => cells)
const operation = (kind, columns = ['c0'], rest = {}) => ({ ...newStep(kind, kind), columns, ...rest })

describe('CSV export preflight', () => {
  it('serializes protected headers and preserves existing apostrophes and Unicode', () => {
    const source = withHeader("=成分,'Already,雪\nvalue,second,third")
    const { csv, escaped } = serializeCsv(source)
    expect(escaped).toBe(1)
    expect(inspectCsvExport(source).escaped).toBe(escaped)
    expect(withHeader(csv).columns.map(({ name }) => name)).toEqual(["'=成分", "'Already", '雪'])
    expect(values(withHeader(csv))).toEqual(values(source))
  })

  it('blocks collisions introduced by protection and leaves the original intact', () => {
    const source = withHeader("-Amount,'-amount,Id\n2,3,雪")
    expect(() => inspectCsvExport(source)).toThrow(/Export blocked.*headers identical/)
    expect(() => serializeCsv(source)).toThrow(/Rename one of the columns/)
    expect(source.columns.map(({ name }) => name)).toEqual(['-Amount', "'-amount", 'Id'])
    expect(() => withHeader('Name,name\nA,B')).toThrow(/unique/)
    const cleaned = runRecipe(source, [operation('rename', ['c1'], { name: 'Related amount' })]).data
    expect(withHeader(serializeCsv(cleaned).csv).columns.map(({ name }) => name))
      .toEqual(["'-Amount", 'Related amount', 'Id'])
  })
})

describe('precision-preserving numeric recipes', () => {
  it('normalizes equivalent decimals, signed values, and scientific notation', () => {
    expect(exactNumeric('0.1000').text).toBe('0.1')
    expect(exactNumeric('-0.00').text).toBe('-0')
    expect(exactNumeric('-12.50').text).toBe('-12.5')
    expect(exactNumeric('+1.25e2').text).toBe('125')
    expect(exactNumeric('1.25e-7').text).toBe('1.25e-7')
    for (const raw of ['0.1234567890123456789', '9007199254740993', '1.00000000000000001', '-2e-999']) {
      expect(exactNumeric(raw)).toMatchObject({ precision: true, text: null })
    }
  })

  it('keeps unsafe values intact through preview, apply and serialized round-trip', () => {
    const source = withHeader('Value,Id\n0.1234567890123456789,1\n9007199254740993,2\n-0.5000,3\n1.25e2,4')
    const steps = [operation('convert')]
    const session = new CleaningSession(source, {})
    expect(session.preview(steps).projected.results[0]).toMatchObject({ precision: 2, changed: 2 })
    expect(() => session.apply(steps)).toThrow(/Confirm/)
    session.apply(steps, true)
    expect(session.page('cleaned', 0).rows.map((row) => row.cells[0].value))
      .toEqual(['0.1234567890123456789', '9007199254740993', '-0.5', '125'])
    expect(values(withHeader(session.export().csv)).map(([value]) => value))
      .toEqual(['0.1234567890123456789', '9007199254740993', "'-0.5", '125'])
  })

  it.each(['mean', 'median'])('requires confirmation for %s and skips columns with lossy operands', (method) => {
    const source = withHeader('Safe,Precise\n-1.5,0.1234567890123456789\n2.5,1\n,')
    const steps = [operation('missing', ['c0', 'c1'], { method })]
    const session = new CleaningSession(source, {})
    expect(session.preview(steps).projected.results[0]).toMatchObject({ precision: 1, changed: 1, failures: 1 })
    expect(() => session.apply(steps)).toThrow(/Confirm/)
    session.apply(steps, true)
    expect(values(withHeader(session.export().csv)).at(-1)).toEqual(['0.5', ''])
    expect(values(source).at(-1)).toEqual(['', ''])
  })
})

describe('bounded CSV imports', () => {
  it('requires a choice for uncertain headers or delimiters and supports explicit interpretations', async () => {
    const source = file('Alice,Red\nBob,Blue')
    await expect(readCsvFile(source)).rejects.toMatchObject({ code: 'header-choice', delimiter: ',' })
    expect(values(await readCsvFile(source, { header: 'absent' }))).toEqual([['Alice', 'Red'], ['Bob', 'Blue']])
    expect(values(await readCsvFile(source, { header: 'present' }))).toEqual([['Bob', 'Blue']])
    await expect(readCsvFile(file('A,B;C\nD,E;F'))).rejects.toMatchObject({ code: 'delimiter-choice' })
    expect(values(await readCsvFile(file('A,B;C\nD,E;F'), { header: 'present', delimiter: ';' }))).toEqual([['D,E', 'F']])
  })

  it('handles mixed record endings and preserves quoted line endings exactly', async () => {
    const input = 'Name,Note\r\nA,"first\r\nsecond\nthird"\nB,"say ""hi"""\rC,last\r\n'
    expect(values(await readCsvFile(file(input), { header: 'present' })))
      .toEqual([['A', 'first\r\nsecond\nthird'], ['B', 'say "hi"'], ['C', 'last']])
    const prefix = 'Name,Note\n' + 'a,b\n'.repeat(16_380)
    const padding = 'z'.repeat(65_535 - prefix.length - 2)
    const acrossChunk = `${prefix}${padding},x\r\nfinal,end`
    expect(values(await readCsvFile(file(acrossChunk), { header: 'present' })).slice(-2))
      .toEqual([[padding, 'x'], ['final', 'end']])
  })

  it('rejects malformed quotes and excessive width or field length during chunked import', async () => {
    const options = { header: 'absent', delimiter: ',' }
    await expect(readCsvFile(file('a,b\nplain"bad,x'), options)).rejects.toThrow(/quote/)
    await expect(readCsvFile(file('a,"unfinished'), options)).rejects.toThrow(/not closed/)
    await expect(readCsvFile(file('x,'.repeat(100) + 'x'), options)).rejects.toThrow(/100 columns/)
    await expect(readCsvFile(file('"' + '雪'.repeat(limits.field + 1) + '"'), options)).rejects.toThrow(/32,768/)
    await expect(readCsvFile(file('a,'), { header: 'present' })).rejects.toThrow(/header is blank/)
  })

  it('accepts tall and wide files at their limits and rejects the next row or cell', async () => {
    const options = { header: 'absent', delimiter: ',' }
    const tall = 'x\n'.repeat(limits.rows)
    expect((await readCsvFile(file(tall), options)).rows).toHaveLength(limits.rows)
    await expect(readCsvFile(file(tall + 'x'), options)).rejects.toThrow(/100,000/)
    const wide = ('x,'.repeat(99) + 'x\n').repeat(limits.cells / 100)
    const dataset = await readCsvFile(file(wide), options)
    expect(dataset.rows.length * dataset.columns.length).toBe(limits.cells)
    await expect(readCsvFile(file(wide + 'x,'.repeat(99) + 'x'), options)).rejects.toThrow(/1,000,000/)
  })

  it('cancels a multi-chunk read early and accepts the next import', async () => {
    const input = file('A,B\n' + '1,2\n'.repeat(32_000))
    const controller = new AbortController()
    let last = 0
    await expect(readCsvFile(input, {
      header: 'present', delimiter: ',', signal: controller.signal,
      onProgress: (value) => { last = value; controller.abort() },
    })).rejects.toMatchObject({ code: 'cancelled' })
    expect(last).toBeGreaterThan(0)
    expect(last).toBeLessThan(82)
    expect((await readCsvFile(input, { header: 'present' })).rows).toHaveLength(32_000)
  })
})

describe('worker request validation', () => {
  it('rejects malformed messages without dispatching them', () => {
    expect(validWorkerRequest(null)).toBe(false)
    expect(validWorkerRequest({ id: 1, action: 'constructor', args: [] })).toBe(false)
    expect(validWorkerRequest({ id: 1, action: 'apply', args: [[{ ...operation('text'), columns: ['bad'] }], true] })).toBe(false)
    expect(validWorkerRequest({ id: 1, action: 'preview', args: [Array(1)] })).toBe(false)
    expect(validWorkerRequest({ id: 1, action: 'export', args: ['true'] })).toBe(false)
    expect(validWorkerRequest({ id: 1, action: 'load', args: [file('A,B'), { header: 'present', delimiter: ',' }] })).toBe(true)
    expect(validWorkerRequest({ id: 2, action: 'cancel', args: [] })).toBe(true)
  })
})
