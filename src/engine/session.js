import { assess } from './profile.js'
import { HISTORY_LIMIT, isDestructive, runRecipe } from './recipe.js'
import { hasWhitespace, isMissing, valueType } from './values.js'
import { inspectCsvExport, serializeCsv } from './csv.js'

const snapshot = (entries) => entries.map((step) => ({ ...step, columns: [...step.columns] }))
const signature = (entries) => JSON.stringify(entries)

export const PAGE_SIZE = 8

export class CleaningSession {
  history = []
  appliedRecipe = []
  projected = null

  constructor(original, meta) {
    this.original = original
    this.meta = meta
    this.before = assess(original)
    this.applied = { data: original, profile: this.before, results: [], removedRows: new Set(), removedDuplicates: new Set() }
  }

  inspect() {
    const expose = (state) => ({
      summary: state.profile.summary, columns: state.profile.columns, results: state.results,
      removed: state.removedRows.size, removedDuplicates: state.removedDuplicates.size,
    })
    return {
      meta: this.meta, before: this.before.summary, originalColumns: this.before.columns,
      applied: expose(this.applied), projected: this.projected && expose(this.projected),
      appliedRecipe: snapshot(this.appliedRecipe), canUndo: this.history.length > 0,
    }
  }

  preview(recipe) {
    this.projected = runRecipe(this.original, recipe)
    this.projectedSignature = signature(recipe)
    return this.inspect()
  }

  apply(recipe, confirmed = false) {
    if (signature(recipe) === signature(this.appliedRecipe)) return this.inspect()
    if (recipe.some(isDestructive) && !confirmed) throw new Error('Confirm operations that can remove data or change source values.')
    const applied = this.projected && this.projectedSignature === signature(recipe)
      ? this.projected : runRecipe(this.original, recipe)
    this.history.push(snapshot(this.appliedRecipe))
    if (this.history.length > HISTORY_LIMIT) this.history.shift()
    this.applied = applied
    this.appliedRecipe = snapshot(recipe)
    this.projected = null
    return this.inspect()
  }

  undo() {
    if (!this.history.length) return this.inspect()
    const recipe = this.history.at(-1)
    this.applied = runRecipe(this.original, recipe)
    this.appliedRecipe = this.history.pop()
    this.projected = null
    return this.inspect()
  }

  undoStep() {
    const index = this.appliedRecipe.findLastIndex((step) => step.enabled)
    if (index < 0) return this.inspect()
    return this.apply(this.appliedRecipe.filter((_, position) => position !== index), true)
  }

  clearPreview() {
    this.projected = null
    return this.inspect()
  }

  page(view, page, showRemoved = false) {
    const comparison = this.projected ?? this.applied
    const current = view === 'original' ? { data: this.original, profile: this.before } : comparison
    const { data, profile } = current
    const limit = Math.max(0, Math.ceil((showRemoved ? comparison.removedRows.size : data.rows.length) / PAGE_SIZE) - 1)
    const currentPage = Math.min(Math.max(page, 0), limit)
    const removedIds = showRemoved ? Array.from(comparison.removedRows).sort((a, b) => a - b) : null
    const from = currentPage * PAGE_SIZE
    const rows = removedIds
      ? removedIds.slice(from, from + PAGE_SIZE).map((id) => this.original.rows[id])
      : data.rows.slice(from, from + PAGE_SIZE)
    const columns = showRemoved ? this.before.columns : profile.columns
    const originalIndices = columns.map((column) => this.original.columns.findIndex(({ id }) => id === column.id))
    return {
      page: currentPage, total: removedIds?.length ?? data.rows.length, columns,
      rows: rows.map(({ id, cells }) => ({
        id,
        duplicate: profile.duplicateRows.has(id),
        removed: comparison.removedRows.has(id),
        removedDuplicate: comparison.removedDuplicates.has(id),
        cells: cells.map((value, i) => {
          const previous = this.original.rows[id].cells[originalIndices[i]]
          const changed = view === 'cleaned' && !showRemoved && value !== previous
          const dateIssue = columns[i].isDateColumn && !isMissing(value)
            && (valueType(value) !== 'date' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
          return {
            value: value.slice(0, 400), clipped: value.length > 400,
            missing: isMissing(value), issue: hasWhitespace(value) || dateIssue,
            changed, previous: changed ? previous.slice(0, 400) : undefined,
          }
        }),
      })),
    }
  }

  exportInfo() {
    return inspectCsvExport(this.applied.data)
  }

  export(confirmed = false) {
    if (!this.applied.data.rows.length && !confirmed) throw new Error('Confirm export of the header-only CSV.')
    return serializeCsv(this.applied.data)
  }
}
