import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Copy, FileSpreadsheet, LetterText, SquareDashed } from 'lucide-react'
import { PAGE_SIZE } from '../engine/session.js'
import { weights } from '../engine/profile.js'
import { decimal, number, percentage, score } from './shared.jsx'

const issueTypes = [
  { key: 'missing', label: 'Missing values', short: 'Missing', icon: SquareDashed },
  { key: 'duplicates', label: 'Duplicate rows', short: 'Duplicates', icon: Copy },
  { key: 'whitespace', label: 'Whitespace issues', short: 'Spaces', icon: LetterText },
  { key: 'dates', label: 'Date inconsistencies', short: 'Dates', icon: CalendarDays },
]

export function Health({ status, previewVisible }) {
  const first = status?.before
  const after = (previewVisible ? status?.projected : null) ?? status?.applied
  const current = status?.applied.summary
  const delta = first?.score == null || after?.summary.score == null ? null : after.summary.score - first.score
  const issues = first ? [...issueTypes.filter(({ key }) => first[key] > 0), ...(first.types ? [{ key: 'types', label: 'Mixed-type cells', icon: AlertTriangle }] : [])] : []
  const max = Math.max(1, ...issueTypes.flatMap(({ key }) => [first?.[key] ?? 0, after?.summary[key] ?? 0]))
  return (
    <aside className="panel health-panel" aria-labelledby="health-title">
      <div className="health-top">
        <h2 id="health-title">DATA<br />HEALTH</h2>
        <span className="health-decoration" aria-hidden="true"><i /><i /></span>
      </div>
      <div className="health-score">
        <strong aria-label={`Actual quality score ${score(current?.score)}`}>{score(current?.score)}</strong>
        {delta !== null && delta !== 0 && <span className={delta > 0 ? 'delta up' : 'delta down'} title="Change from the original dataset">
          {delta > 0 ? <ArrowUp size={16} /> : <ArrowDown size={16} />}{delta > 0 ? '+' : ''}{delta} pp
        </span>}
      </div>
      <div className="score-label">{previewVisible ? `Projected ${score(after?.summary.score)}` : 'Current quality score'}</div>
      <div className="score-track" role="meter" aria-label="Current quality score" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={current?.score ?? 0} aria-valuetext={current?.score == null ? 'Unavailable' : undefined}>
        <span style={{ width: `${current?.score ?? 0}%` }} />
      </div>
      <div className="issue-heading">
        <AlertTriangle size={23} /><h3>{first ? `${issues.length} issue ${issues.length === 1 ? 'category' : 'categories'} in original data` : 'Load a dataset to diagnose'}</h3>
      </div>
      <ul className="issues">
        {issueTypes.map(({ key, label, icon: Icon }) => <li key={key}><Icon size={18} /> <span>{label}</span><strong>{first ? number(first[key]) : '—'}</strong></li>)}
        {Boolean(first?.types) && <li><AlertTriangle size={18} /> <span>Mixed-type cells</span><strong>{number(first.types)}</strong></li>}
      </ul>
      <figure className="quality-chart" aria-label="Data issue counts before and after cleaning">
        <figcaption><span><i /> Original</span><span><i /> {previewVisible ? 'Projected' : 'Actual'}</span></figcaption>
        <div className="chart-groups">
          {issueTypes.map(({ key, label, short }) => {
            const baseline = first?.[key] ?? 0
            const changed = after?.summary[key] ?? 0
            const description = `${label}: original ${number(baseline)}, ${previewVisible ? 'projected' : 'actual'} ${number(changed)}`
            return <div className="chart-group" key={key} aria-label={description} title={description} tabIndex="0">
              <div className="bars" aria-hidden="true"><i style={{ height: `${baseline / max * 100}%` }} /><i style={{ height: `${changed / max * 100}%` }} /></div>
              <span aria-hidden="true">{short}</span>
            </div>
          })}
        </div>
      </figure>
      <details className="score-details"><summary>How scoring works</summary>
        <p>100 minus weighted rates for missing cells ({weights.missing}), duplicates ({weights.duplicates}), mixed types ({weights.types}), and formatting ({weights.formatting}). This studio score describes dataset characteristics.</p>
        {after && <p>Projected or actual penalties: {Object.entries(after.summary.penalties).map(([key, value]) => `${key} ${decimal(value)}`).join(' · ')}.</p>}
      </details>
    </aside>
  )
}

function Profiles({ columns, rows }) {
  const needsAttention = columns.filter((column) => column.missing || column.whitespace || column.dates)
  return <div className="profile-content">
    <div className="table-scroll">
      <table className="profile-table" aria-label="Column profiles">
        <thead><tr><th>Column</th><th>Type</th><th>Missing</th><th>Complete</th><th>Unique</th><th>Samples / numeric summary</th></tr></thead>
        <tbody>{columns.map((column) => <tr key={column.id}>
          <th scope="row">{column.name}</th><td>{column.declaredType ? `Text (declared), ${column.type} inferred` : column.type}</td>
          <td>{number(column.missing)} ({percentage(column.missingPercent)})</td>
          <td>{rows ? percentage(column.completeness) : '—'}</td><td>{number(column.unique)}</td>
          <td><span className="profile-samples" title={column.samples.join(' · ')}>{column.samples.join(' · ') || '—'}</span>{column.stats &&
            <small>Min {decimal(column.stats.min)} · Max {decimal(column.stats.max)} · Mean {decimal(column.stats.mean)} · Median {decimal(column.stats.median)}</small>}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="suggestions">
      <h3>Cleaning suggestions</h3>
      {needsAttention.length ? <ul>{needsAttention.map((column) => <li key={column.id}>
        <strong>{column.name}</strong> — {[
          column.missing && `${number(column.missing)} missing`,
          column.whitespace && `${number(column.whitespace)} with whitespace issues`,
          column.dates && `${number(column.dates)} with date inconsistencies`,
        ].filter(Boolean).join(', ')}.
      </li>)}</ul> : <p>No column-level missing values, whitespace, or date inconsistencies found.</p>}
    </div>
  </div>
}

export function Preview({ status, page, view, setView, setPage, browse, setBrowse, previewVisible, onImport, busy, pageReady }) {
  const viewingProfiles = view === 'profiles'
  const showingRemoved = view === 'removed'
  const after = (previewVisible ? status?.projected : null) ?? status?.applied
  const hasRemovals = Boolean(after?.removed)
  return (
    <section className="panel preview-panel" id="diagnose-panel" tabIndex="-1" aria-labelledby="preview-title">
      <div className="preview-heading">
        <h2 id="preview-title">Data Preview</h2>
        <div className="view-switch" role="group" aria-label="Data view">
          {[['original', 'Original Data'], ['cleaned', 'Cleaned Data'], ['profiles', 'Columns']].map(([key, label]) =>
            <button type="button" key={key} aria-pressed={view === key} disabled={!status} onClick={() => setView(key)}>{label}</button>,
          )}
        </div>
        {!viewingProfiles && <div className="pagination">
          <span>{page?.total ? `Showing ${number(page.page * PAGE_SIZE + 1)}–${number(Math.min(page.total, (page.page + 1) * PAGE_SIZE))} of ${number(page.total)}` : 'No rows'}</span>
          <button type="button" className="icon-button" aria-label="Previous page" disabled={busy || !pageReady || !page?.page} onClick={() => setPage(page.page - 1)}><ChevronLeft size={19} /></button>
          <button type="button" className="icon-button" aria-label="Next page" disabled={busy || !pageReady || !page || (page.page + 1) * PAGE_SIZE >= page.total} onClick={() => setPage(page.page + 1)}><ChevronRight size={19} /></button>
        </div>}
      </div>
      {!status && <div className="empty-preview"><FileSpreadsheet size={38} /><p>Load a CSV to preview records and inspect column quality.</p><button className="button primary" type="button" onClick={onImport}>Import CSV</button></div>}
      {status && viewingProfiles && <Profiles columns={browse ? after.columns : status.originalColumns} rows={browse ? after.summary.totalRows : status.before.totalRows} />}
      {status && !viewingProfiles && page && <div className="table-scroll data-scroll" tabIndex="0" aria-label="Scrollable dataset table">
        <table className="data-table" aria-label={showingRemoved ? 'Removed rows' : view === 'cleaned' ? 'Cleaned data' : 'Original data'}>
          <thead><tr><th scope="col">#</th>{page.columns.map((column) => <th scope="col" key={column.id} title={column.name}><span>{column.name}</span></th>)}</tr></thead>
          <tbody>{page.rows.map((row) => <tr key={row.id} className={row.removedDuplicate || row.duplicate ? 'duplicate-row' : row.removed ? 'removed-row' : ''}>
            <th scope="row" title={row.removedDuplicate ? 'Removed duplicate' : row.duplicate ? 'Exact duplicate' : row.removed ? 'Removed row' : undefined}>{row.id + 1}</th>
            {row.cells.map((cell, i) => <td key={page.columns[i].id} className={cell.changed ? 'cell-changed' : cell.missing ? 'cell-missing' : cell.issue ? 'cell-issue' : ''}
              title={cell.changed ? `Before: ${cell.previous}\nAfter: ${cell.value}` : cell.value}>
              {cell.missing ? <span className="missing-text">Missing</span> : page.columns[i].name === 'Status' &&
                ['Completed', 'Processing', 'Pending'].includes(cell.value) && !cell.changed
                ? <span className={`status status-${cell.value.toLowerCase()}`}>{cell.value}</span>
                : <span>{cell.value}{cell.clipped ? '…' : ''}</span>}
              {cell.changed && <span className="sr-only"> (changed, previously {cell.previous || 'blank'})</span>}
            </td>)}
          </tr>)}</tbody>
        </table>
        {!page.total && <p className="no-rows">This view has no data rows.</p>}
      </div>}
      {status && <div className="preview-footer">
        {viewingProfiles ? <div className="view-switch profile-switch" role="group" aria-label="Profile source">
          <button type="button" aria-pressed={!browse} onClick={() => setBrowse(false)}>Original profile</button>
          <button type="button" aria-pressed={browse} onClick={() => setBrowse(true)}>{previewVisible ? 'Projected profile' : 'Actual profile'}</button>
          {status.before.duplicates > 0 && !browse && <span className="profile-duplicates">{number(status.before.duplicates)} exact duplicate rows detected.</span>}
        </div> : <div className="legend">
          <span><i className="cell-issue" /> Formatting issue</span><span><i className="cell-missing" /> Missing</span>
          <span><i className="duplicate-key"><Copy size={13} /></i> Duplicate</span><span><i className="cell-changed" /> Changed</span>
        </div>}
        {hasRemovals && <button className="text-button" type="button" aria-pressed={showingRemoved} onClick={() => setView(showingRemoved ? 'original' : 'removed')}>{showingRemoved ? 'Back to original' : `View ${number(after.removed)} removed`}</button>}
      </div>}
    </section>
  )
}
