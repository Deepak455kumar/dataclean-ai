import { describe, expect, it } from 'vitest'
import { readCsvFile, limits, parseCsv, serializeCsv, validateFile } from '../../src/engine/csv.js'
import { assess, duplicateIds } from '../../src/engine/profile.js'
import { newStep, runRecipe } from '../../src/engine/recipe.js'
import { CleaningSession } from '../../src/engine/session.js'
import { isMissing, normalizeText, numericStats, readDate } from '../../src/engine/values.js'

const data = (text) => parseCsv(text, { header: 'present' })
const step = (kind, id, columns, props = {}) => ({ ...newStep(kind, id), columns, ...props })
const cells = (dataset) => dataset.rows.map((row) => row.cells)

describe('CSV input', () => {
  it('decodes UTF-8 and BOM across byte chunks with progress', async () => {
    const prefix = '\uFEFFname;id\n' + 'a;1\n'.repeat(16_380)
    const padding = 'a'.repeat(65_535 - new TextEncoder().encode(prefix).length)
    const value = new File([prefix, padding, '雪;2'], 'unicode.CSV')
    const updates = []
    const parsed = await readCsvFile(value, { onProgress: (percent) => updates.push(percent) })
    expect(cells(parsed).at(-1)).toEqual([padding + '雪', '2'])
    expect(parsed.delimiter).toBe(';')
    expect(updates.at(-1)).toBe(82)
  })

  it('handles delimiters, quoting, literal quotes and multiline values', () => {
    const value = data('Name;Note\r\n"Café;雪";"He said ""hi""\r\nNext line"\r\n')
    expect(value.columns.map(({ name }) => name)).toEqual(['Name', 'Note'])
    expect(cells(value)).toEqual([['Café;雪', 'He said "hi"\r\nNext line']])
    expect(cells(parseCsv('name\trole\nKim\tEditor', { header: 'present', delimiter: '\t' }))).toEqual([['Kim', 'Editor']])
    expect(cells(parseCsv('name|role\nKim|Editor', { header: 'present', delimiter: '|' }))).toEqual([['Kim', 'Editor']])
  })

  it('supports header detection, explicit overrides, and one-column files', () => {
    expect(parseCsv('1,2\n3,4').hasHeader).toBe(false)
    expect(parseCsv('x,y\nred,blue', { header: 'present' }).hasHeader).toBe(true)
    expect(() => parseCsv('x,y\nred,blue')).toThrow(/header is ambiguous/i)
    expect(cells(parseCsv('red,blue\norange,green', { header: 'absent' }))).toHaveLength(2)
    expect(cells(data('Name\nAlice\nBob\n'))).toEqual([['Alice'], ['Bob']])
    expect(cells(data('Name\n""\nAlice\n""\n'))).toEqual([[''], ['Alice'], ['']])
    expect(data('name,age\n').rows).toHaveLength(0)
  })

  it('keeps source header whitespace and validates names after trimming', () => {
    expect(data(' Name ,Price\nA,2').columns[0].name).toBe(' Name ')
    expect(() => data('Name, name \nA,B')).toThrow(/unique/)
  })

  it('reports malformed records without including private cell contents', () => {
    expect(() => data('Name,Note\nName,"secret')).toThrow(/record 2.*quoted field/i)
    expect(() => data('Name,Note\nName,ok\n"secret"junk,ok')).toThrow(/invalid closing quote/)
    expect(() => data('Name,Note\nOne,Two\nsecret')).toThrow(/record 3: has 1 fields/i)
    expect(() => data('Name,name\na,b')).toThrow(/unique/)
    expect(() => data('Name,\na,b')).toThrow(/header is blank/)
    expect(() => data('Name\n\0')).toThrow(/null character/)
  })

  it('checks file type, byte size, field boundaries, column limits and UTF-8', async () => {
    expect(() => validateFile(new File(['test'], 'data.xlsx'))).toThrow(/\.csv/)
    expect(() => validateFile(new File([], 'data.csv'))).toThrow(/empty/)
    expect(() => validateFile({ name: 'huge.csv', size: limits.bytes + 1 })).toThrow(/10 MiB/)
    expect(() => data(`name\n${'x'.repeat(limits.field + 1)}`)).toThrow(/characters/)
    expect(() => data(Array.from({ length: 101 }, (_, i) => `c${i}`).join(','))).toThrow(/100 columns/)
    await expect(readCsvFile(new File([Uint8Array.of(0xc0, 0xaf)], 'bad.csv'))).rejects.toThrow(/UTF-8/)
  })
})

describe('profiling', () => {
  it('preserves real zero and false and counts exact missing rates and samples', () => {
    expect(['0', 'false', '', ' \t'].map(isMissing)).toEqual([false, false, true, true])
    const { columns, summary } = assess(data('N,B,T\n0,false, \n1,true,word\n4,FALSE,word\n,true,other'))
    expect(columns.map((column) => column.type)).toEqual(['numeric', 'boolean', 'text'])
    expect(columns[0].stats).toEqual({ min: 0, max: 4, mean: 5 / 3, median: 1 })
    expect(columns[2]).toMatchObject({ missing: 1, missingPercent: 25, unique: 2, completeness: 75, samples: ['word', 'other'] })
    expect(summary).toMatchObject({ missing: 2, totalRows: 4, totalColumns: 3 })
    expect(summary.missingPercent).toBeCloseTo(100 / 6)
  })

  it('profiles dates, empty columns, identifiers, and mixed values without false stats', () => {
    const { columns, summary } = assess(data('Date,Id,Empty,Mixed\n2026-04-01,001,,2\n03/04/2026,002,,hello\n2026-02-30,003,,true'))
    expect(columns.map(({ type }) => type)).toEqual(['mixed', 'text', 'empty', 'mixed'])
    expect(columns[0].isDateColumn).toBe(true)
    expect(summary.dates).toBe(2)
    expect(columns[3].stats).toBeNull()
    expect(numericStats([-1e308, 1e308]).mean).toBe(0)
    expect(numericStats([Number.MIN_VALUE, Number.MIN_VALUE]).median).toBe(Number.MIN_VALUE)
  })

  it('preserves unsafe integers and underflowed numeric-looking text', () => {
    const source = data('ID,Amount\n9007199254740993,1e-999\n42,5')
    const result = runRecipe(source, [step('convert', 'number', ['c0', 'c1'], { target: 'numeric' })])
    expect(cells(result.data)).toEqual(cells(source))
    expect(result.results[0].failures).toBe(2)
  })

  it('matches exact case-sensitive duplicates including Unicode, quotes, and empty cells', () => {
    const source = data('A,B\n"é|x","a,b"\n"é|x","a,b"\n"É|x","a,b"\n,雪\n,雪\n,"雪"""\n')
    expect([...duplicateIds(source)]).toEqual([1, 4])
    expect([...duplicateIds(source, [0], 'last')].sort()).toEqual([0, 3, 4])
    expect(assess(source).summary.duplicatePercent).toBeCloseTo(100 / 3)
  })

  it('calculates the exact weighted quality score and leaves header-only quality unavailable', () => {
    const { summary } = assess(data('N,T\n1, x\n1, x\nword,'))
    expect(summary.penalties.missing).toBeCloseTo(35 / 6)
    expect(summary.penalties.duplicates).toBeCloseTo(25 / 3)
    expect(summary.penalties.types).toBe(4)
    expect(summary.penalties.formatting).toBeCloseTo(20 / 3)
    expect(summary.score).toBe(75)
    expect(assess(data('N,T')).summary.score).toBeNull()
  })
})

describe('transformation recipes', () => {
  it('fills mean, median, mode and text by column while keeping legitimate values', () => {
    const source = data('Mean,Median,Mode,Text\n0,1,false,red\n1,3,true,\n8,100,false,green\n,,,')
    const recipe = [
      step('missing', 'a', ['c0']),
      step('missing', 'b', ['c1'], { method: 'median' }),
      step('missing', 'c', ['c2'], { method: 'mode' }),
      step('missing', 'd', ['c3'], { method: 'constant', value: 'unknown' }),
    ]
    const result = runRecipe(source, recipe)
    expect(cells(result.data)).toEqual([['0', '1', 'false', 'red'], ['1', '3', 'true', 'unknown'], ['8', '100', 'false', 'green'], ['3', '3', 'false', 'unknown']])
    expect(source.rows[3].cells).toEqual(['', '', '', ''])
  })

  it('leaves incompatible fills untouched and removes blanks only from selected columns', () => {
    const source = data('A,B\n,2\n0,\n3,8')
    expect(runRecipe(source, [step('missing', 'leave', ['c0'], { method: 'leave' })]).data).toBe(source)
    expect(cells(runRecipe(source, [step('missing', 'drop', ['c0'], { method: 'drop' })]).data)).toEqual([['0', ''], ['3', '8']])
    expect(() => runRecipe(data('Text\nabc'), [step('missing', 'bad', ['c0'])])).toThrow(/require numeric/)
    expect(runRecipe(data('A,B\n,1'), [step('missing', 'none', ['c0'])]).results[0].failures).toBe(1)
  })

  it('normalizes selected whitespace and letter case without rewriting other columns', () => {
    expect(normalizeText('  élise  snow  ', { leading: true, trailing: true, spaces: true, casing: 'title' })).toBe('Élise Snow')
    expect(normalizeText('  A\t \tB  ', { trailing: true, casing: 'lower' })).toBe('  a\t \tb')
    expect(normalizeText('x Y', { casing: 'upper' })).toBe('X Y')
    const source = data('ID,Text\nx-01," test "')
    expect(cells(runRecipe(source, [step('text', 'trim', ['c1'])]).data)).toEqual([['x-01', 'test']])
  })

  it('does not guess ambiguous dates and reports conversion failures', () => {
    expect(readDate('03/04/2026')).toEqual({ value: null, ambiguous: true })
    expect(readDate('03/04/2026', 'dmy').value).toBe('2026-04-03')
    expect(readDate('03/04/2026', 'mdy').value).toBe('2026-03-04')
    expect(readDate('29.2.2024').value).toBe('2024-02-29')
    expect(readDate('29.2.1900').value).toBeNull()
    expect(readDate('31/12/2026', 'ymd').value).toBeNull()
    const result = runRecipe(data('Date\n03/04/2026\n20/04/2026\n2026-02-30'), [step('dates', 'days', ['c0'])])
    expect(cells(result.data)).toEqual([['03/04/2026'], ['2026-04-20'], ['2026-02-30']])
    expect(result.results[0]).toMatchObject({ failures: 2, ambiguous: 1, changed: 1 })
  })

  it('applies recipe order, disabled steps, and duplicate keep direction deterministically', () => {
    const source = data('A,B\n" a ",first\na,last')
    const trim = step('text', 'trim', ['c0'])
    const dedupe = step('duplicates', 'dedupe', ['c0'], { keep: 'last', match: 'selected' })
    expect(cells(runRecipe(source, [trim, dedupe]).data)).toEqual([['a', 'last']])
    expect(cells(runRecipe(source, [dedupe, trim]).data)).toHaveLength(2)
    expect(cells(runRecipe(source, [{ ...trim, enabled: false }, dedupe]).data)).toEqual(cells(source))
  })

  it('renames, reorders, removes, converts and prevents name collisions and lost columns', () => {
    const source = data('A,B,C\nyes,001,+2\nno,099,oops')
    const result = runRecipe(source, [
      step('rename', 'rename', ['c0'], { name: 'Flag' }),
      step('convert', 'bool', ['c0'], { target: 'boolean' }),
      step('convert', 'num', ['c2'], { target: 'numeric' }),
      step('remove', 'remove', ['c1']),
      step('reorder', 'move', ['c2'], { position: 1 }),
    ])
    expect(result.data.columns.map(({ name }) => name)).toEqual(['C', 'Flag'])
    expect(cells(result.data)).toEqual([['2', 'true'], ['oops', 'false']])
    expect(result.results[2].failures).toBe(1)
    expect(() => runRecipe(source, [step('rename', 'bad', ['c0'], { name: 'b' })])).toThrow(/already exists/)
    expect(() => runRecipe(source, [step('remove', 'bad', ['c0', 'c1', 'c2'])])).toThrow(/at least one/)
    expect(() => runRecipe(source, [step('remove', 'remove', ['c1']), step('text', 'removed', ['c1'])])).toThrow(/earlier step/)
  })
})

describe('session and export', () => {
  it('keeps original, projected and applied views independent, tracks removals and undoes', () => {
    const source = data('A,B\n" x ",1\nx,1')
    const recipe = [step('text', 'trim', ['c0']), step('duplicates', 'dedupe', [])]
    const session = new CleaningSession(source, {})
    expect(session.preview(recipe).projected.summary.totalRows).toBe(1)
    expect(session.inspect().applied.summary.totalRows).toBe(2)
    expect(session.page('original', 0).rows[0].cells[0].value).toBe(' x ')
    expect(session.page('cleaned', 0).rows[0].cells[0]).toMatchObject({ changed: true, previous: ' x ' })
    expect(session.page('original', 0, true).rows[0].removedDuplicate).toBe(true)
    expect(() => session.apply(recipe)).toThrow(/Confirm/)
    expect(session.apply(recipe, true).applied.summary.totalRows).toBe(1)
    expect(session.apply(recipe, true).applied.summary.totalRows).toBe(1)
    expect(session.undo()).toMatchObject({ canUndo: false, applied: { summary: { totalRows: 2 } } })
  })

  it('can undo the last enabled step while preserving earlier transformations', () => {
    const session = new CleaningSession(data('Name,Date\n"  A ",20/04/2026'), {})
    const recipe = [
      step('text', 'trim', ['c0']),
      step('dates', 'date', ['c1']),
      { ...step('text', 'disabled', ['c0']), enabled: false },
    ]
    session.apply(recipe, true)
    expect(session.undoStep().appliedRecipe.map(({ id }) => id)).toEqual(['trim', 'disabled'])
    expect(session.export().csv).toContain('"A","20/04/2026"')
    session.undo()
    expect(session.export().csv).toContain('"A","2026-04-20"')
  })

  it('limits undo to 20 recipes and requires confirmation before a header-only export', () => {
    const session = new CleaningSession(data('A,B\n,z'), {})
    for (let i = 0; i < 22; i++) session.apply([step('rename', 'name', ['c0'], { name: `Name ${i}` })])
    expect(session.history).toHaveLength(20)
    session.apply([step('missing', 'drop', ['c0'], { method: 'drop' })], true)
    expect(() => session.export()).toThrow(/Confirm/)
    expect(session.export(true).csv).toBe('"A","B"\r\n')
  })

  it('round-trips Unicode, quotes, commas and multiline fields and escapes formula-like fields', () => {
    const source = data('=header,Note\r\n"  =1+1","Café, ""雪""\r\nmore"\r\n"\t","@sum"\r\n"＋2","-4"')
    const { csv, escaped } = serializeCsv(source)
    expect(escaped).toBe(6)
    const parsed = data(csv)
    expect(parsed.columns[0].name).toBe("'=header")
    expect(cells(parsed)).toEqual([["'  =1+1", 'Café, "雪"\r\nmore'], ["'\t", "'@sum"], ["'＋2", "'-4"]])
  })
})
