import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle, ArrowRight, Check, CircleCheck, Download, Eye, FileSpreadsheet, Layers3,
  LoaderCircle, RefreshCw, Search, ShieldCheck, Sparkles, Undo2, Upload, WandSparkles,
} from 'lucide-react'
import { isDestructive, newStep, stepTypes } from '../engine/recipe.js'
import { Health, Preview } from './Panels.jsx'
import { Recipe, StepEditor } from './Recipe.jsx'
import { decimal, Dialog, fileSize, number, percentage, score } from './shared.jsx'
import { createWorkerClient } from './worker-client.js'

const workflow = [
  { id: 'import', label: 'Import', icon: Upload },
  { id: 'diagnose', label: 'Diagnose', icon: Search },
  { id: 'repair', label: 'Repair', icon: WandSparkles },
  { id: 'export', label: 'Export', icon: Download },
]

const importDefaults = { header: 'auto', delimiter: '' }
const delimiterNames = { ',': 'Comma', ';': 'Semicolon', '\t': 'Tab', '|': 'Pipe' }
const sameRecipe = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const demoRecipe = (id) => [
  { ...newStep('missing', id()), method: 'mode', columns: ['c2'] },
  newStep('duplicates', id()),
  { ...newStep('text', id()), columns: ['c1'], spaces: true },
  { ...newStep('dates', id()), columns: ['c3'] },
]

export function App() {
  const client = useRef(null)
  const counter = useRef(0)
  const processing = useRef(false)
  const picker = useRef(null)
  const idFor = () => `step-${++counter.current}`
  const [status, setStatus] = useState(null)
  const [recipe, setRecipe] = useState([])
  const [view, setView] = useState('original')
  const [browse, setBrowse] = useState(false)
  const [pageIndex, setPageIndex] = useState(0)
  const [pageResult, setPageResult] = useState(null)
  const [stage, setStage] = useState('import')
  const [modal, setModal] = useState(null)
  const [editing, setEditing] = useState(null)
  const [options, setOptions] = useState(importDefaults)
  const [importReview, setImportReview] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  const [exportCheck, setExportCheck] = useState(null)
  const [busy, setBusy] = useState('load')
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [exported, setExported] = useState(false)
  const [emptyOkay, setEmptyOkay] = useState(false)

  const after = status?.projected ?? status?.applied
  const previewVisible = Boolean(status?.projected)
  const pending = status && !sameRecipe(recipe, status.appliedRecipe)
  const destructive = recipe.filter(isDestructive)
  const approximate = destructive.some((step) => step.kind === 'missing' && ['mean', 'median'].includes(step.method))
  const precisionCount = after?.results.reduce((count, result) => count + result.precision, 0) ?? 0
  const locked = Boolean(busy)
  const filename = status ? `${status.meta.name.replace(/\.csv$/i, '')}-cleaned.csv` : ''
  const pageKey = `${view}-${pageIndex}`
  const pageReady = pageResult?.key === pageKey && pageResult?.status === status

  useEffect(() => {
    const instance = createWorkerClient((failure) => {
      setStatus(null)
      setRecipe([])
      setPageResult(null)
      setExported(false)
      setStage('import')
      setModal((open) => open === 'import' ? open : null)
      setError(failure.message)
    })
    client.current = instance
    let mounted = true
    processing.current = true
    const steps = demoRecipe(idFor)
    instance.call('load', [null, importDefaults]).then(() => instance.call('preview', [steps])).then((loaded) => {
      if (mounted) { setStatus(loaded); setRecipe(steps) }
    }).catch((failure) => { if (mounted) setError(failure.message) })
      .finally(() => { if (mounted) { processing.current = false; setBusy('') } })
    return () => { mounted = false; instance.close() }
  }, [])

  useEffect(() => {
    if (!status || view === 'profiles') return
    let current = true
    client.current.call('page', [view === 'original' || view === 'removed' ? 'original' : 'cleaned', pageIndex, view === 'removed'])
      .then((page) => { if (current) setPageResult({ page, key: pageKey, status }) })
      .catch((failure) => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [status, view, pageIndex, pageKey])

  useEffect(() => {
    if (modal !== 'export' || !status) return
    let current = true
    client.current.call('exportInfo')
      .then((result) => { if (current) setExportCheck(result) })
      .catch((failure) => { if (current) setExportCheck({ error: failure.message }) })
    return () => { current = false }
  }, [modal, status])

  function openView(value) { setPageIndex(0); setView(value) }
  function closeDialog() {
    if (processing.current) return
    setModal(null)
    setError('')
    setEditing(null)
    setImportReview(null)
    setExportCheck(null)
  }
  function openDialog(value) { setError(''); setNotice(''); setModal(value) }

  function focusRegion(id) {
    const element = document.getElementById(id)
    element?.focus({ preventScroll: true })
    element?.scrollIntoView({ block: 'nearest' })
  }

  async function perform(action, work) {
    if (processing.current) return
    processing.current = true
    setBusy(action)
    setError('')
    setNotice('')
    try { await work() }
    catch (failure) { setError(failure.message) }
    finally { setBusy(''); processing.current = false }
  }

  function load(file) {
    setDragging(false)
    return perform('load', async () => {
      try {
        setImportReview(null)
        setCancelling(false)
        if (file) setProgress({ value: 0, stage: 'Reading CSV' })
        const loaded = await client.current.call('load', [file, file ? options : importDefaults], file ? setProgress : undefined)
        const steps = file ? [] : demoRecipe(idFor)
        const next = file ? loaded : await client.current.call('preview', [steps])
        setStatus(next)
        setRecipe(steps)
        setBrowse(false)
        setExported(false)
        setStage('import')
        setModal(null)
        openView('original')
        setNotice(file ? `${loaded.meta.name} loaded. ${number(loaded.before.totalRows)} ${loaded.before.totalRows === 1 ? 'data row' : 'data rows'} profiled.` : 'Synthetic demo dataset loaded.')
      } catch (failure) {
        if (failure.code === 'cancelled') { setNotice(failure.message); return }
        if (file && ['header-choice', 'delimiter-choice'].includes(failure.code)) {
          setImportReview({ file, choice: failure.code })
          if (failure.delimiter) setOptions({ ...options, delimiter: failure.delimiter })
          setStage('import')
          setModal('import')
        }
        throw failure
      } finally { setProgress(null); setCancelling(false) }
    })
  }

  function cancelImport() {
    setCancelling(true)
    client.current.call('cancel').catch((failure) => {
      setError(failure.message)
      setCancelling(false)
    })
  }

  function drop(event) {
    event.preventDefault()
    if (locked) return
    if (event.dataTransfer.files.length !== 1) {
      setDragging(false)
      setError('Drop one CSV file at a time.')
      return
    }
    load(event.dataTransfer.files[0])
  }

  function updateRecipe(next) {
    setRecipe(next)
    setStage('repair')
    setExported(false)
    setError('')
    if (view === 'removed') openView('original')
    if (status?.projected) {
      client.current.call('clearPreview').catch((failure) => setError(failure.message))
      setStatus({ ...status, projected: null })
    }
  }

  function preview() {
    return perform('preview', async () => {
      const projected = await client.current.call('preview', [recipe])
      setStatus(projected)
      setStage('repair')
      openView('cleaned')
      setNotice(`Preview ready. ${number(projected.projected.summary.totalRows)} projected rows. Apply changes to use this result for export.`)
    })
  }

  function apply(confirmed = false) {
    if (destructive.length && !confirmed) { openDialog('apply'); return }
    return perform('apply', async () => {
      const applied = await client.current.call('apply', [recipe, confirmed])
      setStatus(applied)
      setStage('repair')
      setExported(false)
      setModal(null)
      openView('cleaned')
      setNotice(`Changes applied. ${number(applied.applied.summary.totalRows)} rows are ready to export.`)
    })
  }

  function undo(action = 'undo') {
    return perform('undo', async () => {
      const previous = await client.current.call(action)
      setStatus(previous)
      setRecipe(previous.appliedRecipe)
      setExported(false)
      setStage('repair')
      openView('cleaned')
      setNotice(action === 'undoStep' ? 'Reversed the last applied step.' : 'Restored the previous applied recipe.')
    })
  }

  function download() {
    return perform('export', async () => {
      const { blob, escaped } = await client.current.call('export', [emptyOkay])
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
      setExported(true)
      setModal(null)
      setNotice(`Downloaded ${filename}. ${escaped ? `${number(escaped)} ${escaped === 1 ? 'formula-like field was' : 'formula-like fields were'} escaped.` : 'No formula-like fields needed escaping.'}`)
    })
  }

  function navigate(id) {
    setStage(id)
    if (id === 'import') openDialog('import')
    if (id === 'diagnose') { openView('profiles'); setBrowse(false); focusRegion('diagnose-panel') }
    if (id === 'repair') focusRegion('repair-panel')
    if (id === 'export') { setEmptyOkay(false); setExportCheck(null); openDialog('export') }
  }

  function edit(step) { setEditing(step); openDialog('step') }
  function saveStep(step) {
    updateRecipe(recipe.some(({ id }) => id === step.id) ? recipe.map((item) => item.id === step.id ? step : item) : [...recipe, step])
    closeDialog()
  }

  const feedback = error
    ? <div className="feedback error" role="alert"><AlertCircle size={18} />{error}</div>
    : notice ? <div className="feedback" role="status"><CircleCheck size={18} />{notice}</div> : null
  const progressUI = progress && <div className="import-progress" role="status">
    <span>{progress.stage} · {progress.value}%</span><progress value={progress.value} max="100" aria-label="Import progress" />
    <button type="button" className="text-button" disabled={cancelling} onClick={cancelImport}>{cancelling ? 'Cancelling…' : 'Cancel import'}</button>
  </div>

  return <div className="studio">
    <a href="#studio-main" className="skip-link">Skip to the studio</a>
    <header className="app-header panel">
      <div className="brand"><span className="brand-mark"><Layers3 size={27} strokeWidth={2.1} /></span><span>DataClean <em>AI</em></span></div>
      <p className="header-subtitle">Smart Data Cleaning &amp; Quality Analysis Studio</p>
      <span className="privacy-label"><ShieldCheck size={18} /> Private by design</span>
    </header>

    <main id="studio-main" className="studio-main">
      <div className="dashboard">
        <section className="hero" aria-labelledby="hero-title">
          <h1 id="hero-title">Make messy data<br /><span>make sense.</span></h1>
          <p>Find data issues, clean them precisely, and get a high-quality, analysis-ready dataset.</p>
        </section>

        <nav aria-label="CSV workflow" className="workflow">
          {workflow.map(({ id, label, icon: Icon }, index) => {
            const complete = { import: Boolean(status), diagnose: Boolean(status), repair: status?.canUndo, export: exported }[id]
            return <div className="workflow-part" key={id}>
              {index > 0 && <ArrowRight className="flow-arrow" size={19} aria-hidden="true" />}
              <button type="button" className={`flow-button flow-${id}`} aria-current={stage === id ? 'step' : undefined}
                aria-label={label} disabled={locked || (id !== 'import' && !status)} onClick={() => navigate(id)}>
                <Icon size={23} strokeWidth={2} /><span>{String(index + 1).padStart(2, '0')} {label}</span>
                {((id === 'import' && busy === 'load') || (id === 'repair' && ['preview', 'apply'].includes(busy)))
                  ? <LoaderCircle className="spinner" size={17} aria-label="Loading" />
                  : complete && <Check className="flow-check" size={15} aria-label="Complete" />}
              </button>
            </div>
          })}
        </nav>

        <section className={`panel dataset-panel ${dragging ? 'dragging' : ''}`} aria-label="Dataset information"
          onDragOver={(event) => { event.preventDefault(); if (!locked) setDragging(true) }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }} onDrop={drop}>
          <div className="file-mark"><FileSpreadsheet size={29} aria-hidden="true" /><span>CSV</span></div>
          <div className="dataset-copy">
            <h2 title={status?.meta.name}>{status?.meta.name || (locked ? 'Preparing studio' : 'Import a CSV file')}</h2>
            {status?.meta.demo && <span className="compact-demo">Synthetic demo</span>}
            {status && !status.meta.demo && <span className="dataset-format">
              {status.meta.hasHeader ? 'First row is a header' : 'No header'} · {delimiterNames[status.meta.delimiter]}
            </span>}
            {progress && !modal ? progressUI : status
              ? <p>{number(status.before.totalRows)} rows <b>·</b> {number(status.before.totalColumns)} columns <b>·</b> {fileSize(status.meta.size)}</p>
              : <p>Drop a UTF-8 CSV here or choose a file.</p>}
          </div>
          {status && <span className="loaded-label"><CircleCheck size={20} />{status.meta.demo ? 'Synthetic demo' : 'Loaded'}</span>}
          <button type="button" className="button glass-button replace-button" disabled={locked} onClick={() => navigate('import')}>
            {status ? <RefreshCw size={17} /> : <Upload size={17} />}{status ? 'Replace file' : 'Choose file'}
          </button>
        </section>

        <Recipe recipe={recipe} status={status} appliedRecipe={status?.appliedRecipe ?? []} setRecipe={updateRecipe}
          onEdit={edit} columns={status?.originalColumns ?? []} busy={locked} idFor={idFor}
          onUndoStep={() => undo('undoStep')} />
        <Preview status={status} page={pageReady ? pageResult.page : null} view={view} setView={openView} setPage={setPageIndex}
          browse={browse} setBrowse={setBrowse} previewVisible={previewVisible} onImport={() => navigate('import')} busy={locked} pageReady={pageReady} />
        <Health status={status} previewVisible={previewVisible} />
      </div>

      <section className="panel action-bar" aria-label="Cleaning actions">
        <div className="result-summary">
          <div className="result-name"><Sparkles size={28} /><span>{previewVisible ? 'Estimated result' : 'Cleaning result'}<small>{previewVisible ? 'after cleaning' : 'applied dataset'}</small></span></div>
          <dl>
            <div><dt>Total rows</dt><dd>{status ? number(status.before.totalRows) : '—'} <ArrowRight size={15} /> <strong>{after ? number(after.summary.totalRows) : '—'}</strong></dd></div>
            <div><dt>Missing cells</dt><dd>{status ? percentage(status.before.missingPercent) : '—'} <ArrowRight size={15} /> <strong>{after ? percentage(after.summary.missingPercent) : '—'}</strong></dd></div>
            <div><dt>Health score</dt><dd>{score(status?.before.score)} <ArrowRight size={15} /> <strong>{score(after?.summary.score)}</strong></dd></div>
          </dl>
        </div>
        <div className="action-buttons">
          <button type="button" className="button glass-button" disabled={locked || !status?.canUndo} onClick={() => undo()}><Undo2 size={20} /> Undo</button>
          <button type="button" className="button primary" disabled={locked || !pending || (!recipe.length && !status?.appliedRecipe.length)} onClick={preview}>
            {busy === 'preview' ? <LoaderCircle size={20} className="spinner" /> : <Eye size={20} />} Preview Changes
          </button>
          <button type="button" className="button export-button" disabled={locked || !status} onClick={() => navigate('export')}><Download size={20} /> Export Clean CSV</button>
        </div>
      </section>
      {pending && previewVisible && <div className="apply-strip">
        <p>{number(status.projected.removed)} {status.projected.removed === 1 ? 'row' : 'rows'} marked for removal. {destructive.length ? 'Some steps can remove data or change source values.' : 'Review the preview before applying.'}</p>
        <button type="button" className="button glass-button" disabled={locked} onClick={() => apply()}><Check size={17} /> Apply Changes</button>
      </div>}
      {precisionCount > 0 && <p className="feedback" aria-live="polite">
        {number(precisionCount)} {precisionCount === 1 ? 'cell was' : 'cells were'} left unchanged to preserve numeric precision.
      </p>}
      {!modal && feedback}
      <footer className="app-footer"><ShieldCheck size={15} /> Files are processed in this browser. The studio does not upload or retain them.</footer>
    </main>

    {modal === 'import' && <Dialog title="Import a CSV" onClose={closeDialog}>
      <div className="dialog-form">
        <div className={`drop-zone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); if (!locked) setDragging(true) }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }} onDrop={drop}>
          <Upload size={26} /><strong>Drop your CSV here</strong><span>UTF-8 CSV · Up to 10 MiB</span>
          <button type="button" className="button primary" disabled={locked} onClick={() => picker.current?.click()}>Choose CSV file</button>
          <input ref={picker} type="file" accept=".csv,text/csv" hidden onChange={(event) => {
            const [file] = event.target.files
            event.target.value = ''
            if (file) load(file)
          }} />
        </div>
        <div className="split-fields">
          <label>Header row<select disabled={locked} value={options.header} onChange={(event) => setOptions({ ...options, header: event.target.value })}>
            <option value="auto">Detect automatically</option><option value="present">First row is a header</option><option value="absent">No header</option>
          </select></label>
          <label>Delimiter<select disabled={locked} value={options.delimiter} onChange={(event) => setOptions({ ...options, delimiter: event.target.value })}>
            <option value="">Detect automatically</option><option value=",">Comma</option><option value=";">Semicolon</option><option value={'\t'}>Tab</option><option value="|">Pipe</option>
          </select></label>
        </div>
        <p className="field-note">Choose a header or delimiter if the file structure is ambiguous.</p>
        {progressUI}{feedback}
        <div className="dialog-actions">
          <button type="button" className="button glass-button" disabled={locked} onClick={() => load(null)}>Load synthetic demo</button>
          {importReview && <button type="button" className="button primary" disabled={locked
            || (importReview.choice === 'header-choice' ? options.header === 'auto' : !options.delimiter)}
            onClick={() => load(importReview.file)}>Retry import</button>}
        </div>
      </div>
    </Dialog>}

    {modal === 'step' && editing && status && <StepEditor step={editing} update={setEditing} onClose={closeDialog} onSave={saveStep}
      columns={status.originalColumns} editing={recipe.some(({ id }) => id === editing.id)} />}

    {modal === 'apply' && status?.projected && <Dialog title="Apply the cleaning recipe?" onClose={closeDialog}>
      <p>The following steps can change or remove source values in the output. The original preview stays available.</p>
      <ul>{destructive.map((step) => <li key={step.id}>{stepTypes[step.kind].label}</li>)}</ul>
      {approximate && <p className="field-note">Mean and median imputation use floating-point arithmetic. Filled values can be approximate.</p>}
      {precisionCount > 0 && <p className="field-note">{number(precisionCount)} cells will stay unchanged because exact precision cannot be preserved.</p>}
      <p>{number(status.before.totalRows)} original rows → {number(status.projected.summary.totalRows)} projected rows.</p>
      {feedback}
      <div className="dialog-actions"><button type="button" className="button glass-button" disabled={locked} onClick={closeDialog}>Cancel</button>
        <button type="button" className="button primary" disabled={locked} onClick={() => apply(true)}>Confirm and apply</button></div>
    </Dialog>}

    {modal === 'export' && status && <Dialog title="Export cleaned CSV" onClose={closeDialog}>
      <p className="summary-filename">{filename}</p>
      <dl className="export-summary">
        <div><dt>Data rows</dt><dd>{number(status.applied.summary.totalRows)}</dd></div>
        <div><dt>Columns</dt><dd>{number(status.applied.summary.totalColumns)}</dd></div>
        <div><dt>Missing cells</dt><dd>{number(status.applied.summary.missing)} ({decimal(status.applied.summary.missingPercent)}%)</dd></div>
        <div><dt>Actual quality score</dt><dd>{score(status.applied.summary.score)}</dd></div>
      </dl>
      {pending && <p className="field-note">Pending recipe steps are excluded. Apply the recipe to export its results.</p>}
      <p className="field-note">UTF-8 CSV. A protective apostrophe changes the exported text of formula-like fields, including signed values.</p>
      {!exportCheck && <p className="field-note">Checking exported headers and cells…</p>}
      {exportCheck?.error && <p className="feedback error" role="alert">{exportCheck.error}</p>}
      {exportCheck?.escaped > 0 && <p className="field-note">{number(exportCheck.escaped)} {exportCheck.escaped === 1 ? 'field will' : 'fields will'} receive a protective apostrophe.</p>}
      {!status.applied.summary.totalRows && <label className="check-label"><input type="checkbox" checked={emptyOkay} onChange={(event) => setEmptyOkay(event.target.checked)} /> Export headers only</label>}
      {feedback}
      <div className="dialog-actions"><button className="button glass-button" type="button" onClick={closeDialog} disabled={locked}>Cancel</button>
        <button className="button export-button" type="button" disabled={locked || !exportCheck || Boolean(exportCheck.error) || (!status.applied.summary.totalRows && !emptyOkay)} onClick={download}><Download size={18} /> Download CSV</button></div>
    </Dialog>}
  </div>
}
