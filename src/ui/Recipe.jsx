import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, Columns3, Copy, GripVertical, Layers3, LetterText, Pencil, Plus, SquareDashed, Trash2, Undo2, X } from 'lucide-react'
import { MAX_STEPS, newStep, stepTypes } from '../engine/recipe.js'
import { Dialog } from './shared.jsx'

const icons = { missing: SquareDashed, duplicates: Copy, text: LetterText, dates: CalendarDays, rename: Pencil, remove: Trash2, reorder: Columns3, convert: Columns3 }
const singular = new Set(['rename', 'reorder'])

export function Recipe({ recipe, appliedRecipe, status, setRecipe, onEdit, busy, idFor, columns, onUndoStep }) {
  const results = status?.projected?.results ?? status?.applied?.results ?? []
  const columnNames = new Map(columns.map(({ id, name }) => [id, name]))
  function move(index, direction) {
    const copy = [...recipe]
    const [step] = copy.splice(index, 1)
    copy.splice(index + direction, 0, step)
    setRecipe(copy)
  }

  return (
    <section className="panel recipe-panel" id="repair-panel" tabIndex="-1" aria-labelledby="recipe-title">
      <div className="recipe-heading">
        <Layers3 size={34} strokeWidth={1.85} className="recipe-emblem" />
        <div><h2 id="recipe-title">Transformation Recipe</h2><p>Steps run from top to bottom.</p></div>
      </div>
      {recipe.length ? <ol className="recipe-list">
        {recipe.map((step, index) => {
          const Icon = icons[step.kind]
          const applied = JSON.stringify(step) === JSON.stringify(appliedRecipe[index])
          const outcome = results.find(({ id }) => id === step.id)
          const outcomeText = outcome && (status.projected || applied)
            ? `${outcome.removed ? `${outcome.removed} rows removed` : `${outcome.columnsChanged ? `${outcome.columnsChanged} columns changed` : `${outcome.changed} cells changed`}`}${outcome.failures ? ` · ${outcome.failures} preserved` : ''}` : ''
          const failureNote = outcome?.failures && outcomeText ? `${outcome.failures} values could not be processed and were preserved.${outcome.ambiguous ? ` ${outcome.ambiguous} dates had ambiguous order.` : ''}` : undefined
          const target = step.columns.length === 1 ? columnNames.get(step.columns[0]) : ''
          return (
            <li className="recipe-step" key={step.id}>
              <input type="checkbox" checked={step.enabled} disabled={busy} aria-label={`Enable step ${index + 1}: ${stepTypes[step.kind].label}`}
                onChange={(event) => setRecipe(recipe.map((entry) => entry.id === step.id ? { ...entry, enabled: event.target.checked } : entry))} />
              <Icon size={23} strokeWidth={1.8} />
              <button type="button" className="step-label" disabled={busy} onClick={() => onEdit(step)}>
                <strong>{stepTypes[step.kind].label}</strong>
                <span title={failureNote}>{!step.enabled ? 'Disabled' : applied ? 'Applied' : 'Pending'} · {outcomeText || target || stepTypes[step.kind].description}</span>
              </button>
              <details className="step-menu">
                <summary aria-label={`Actions for step ${index + 1}`}><GripVertical size={16} /></summary>
                <div className="menu-popover">
                  <button type="button" disabled={busy || index === 0} onClick={(event) => { event.currentTarget.closest('details').open = false; move(index, -1) }}><ArrowUp size={15} /> Move up</button>
                  <button type="button" disabled={busy || index === recipe.length - 1} onClick={(event) => { event.currentTarget.closest('details').open = false; move(index, 1) }}><ArrowDown size={15} /> Move down</button>
                  <button type="button" disabled={busy} onClick={() => setRecipe(recipe.filter(({ id }) => id !== step.id))}><X size={15} /> Remove step</button>
                </div>
              </details>
            </li>
          )
        })}
      </ol> : <p className="recipe-empty">Add a step to target a specific data issue. Preview the result before applying the recipe.</p>}
      <div className="add-wrap">
        <Plus size={20} aria-hidden="true" /><ChevronDown size={18} aria-hidden="true" />
        <select aria-label="Add transformation" value="" disabled={busy || recipe.length >= MAX_STEPS || !columns.length}
          onChange={(event) => { if (event.target.value) onEdit(newStep(event.target.value, idFor())) }}>
          <option value="">Add transformation</option>
          {Object.entries(stepTypes).map(([kind, type]) => <option key={kind} value={kind}>{type.label}</option>)}
        </select>
      </div>
      {appliedRecipe.some((step) => step.enabled) && <button type="button" className="text-button step-undo" disabled={busy || !recipe.every((step, i) => JSON.stringify(step) === JSON.stringify(appliedRecipe[i])) || recipe.length !== appliedRecipe.length}
        onClick={onUndoStep}><Undo2 size={15} /> Undo last applied step</button>}
    </section>
  )
}

export function StepEditor({ step, update, onClose, onSave, columns, editing }) {
  const change = (name, value) => update({ ...step, [name]: value })
  const isSingle = singular.has(step.kind)
  const targets = !(step.kind === 'duplicates' && step.match === 'all')
  const requiresValue = step.kind === 'missing' && step.method === 'constant'
  return (
    <Dialog title={stepTypes[step.kind].label} onClose={onClose}>
      <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); onSave(step) }}>
        {step.kind === 'missing' && <>
          <label>Action<select value={step.method} onChange={(event) => change('method', event.target.value)}>
            <option value="leave">Leave values unchanged</option><option value="drop">Remove rows with blanks</option>
            <option value="mean">Fill with the numeric mean</option><option value="median">Fill with the numeric median</option>
            <option value="mode">Fill with the most frequent value</option><option value="constant">Fill with custom text</option>
          </select></label>
          {requiresValue && <label>Replacement text<input value={step.value} maxLength={256} required onChange={(event) => change('value', event.target.value)} /></label>}
          <p className="field-note">Blank and whitespace-only cells count as missing. Zero and false are kept.</p>
        </>}
        {step.kind === 'duplicates' && <>
          <label>Match<select value={step.match} onChange={(event) => change('match', event.target.value)}>
            <option value="all">All columns</option><option value="selected">Selected columns</option>
          </select></label>
          <label>Keep<select value={step.keep} onChange={(event) => change('keep', event.target.value)}>
            <option value="first">First occurrence</option><option value="last">Last occurrence</option>
          </select></label>
          <p className="field-note">Matches use exact, case-sensitive values at this point in the recipe. Empty values can match each other.</p>
        </>}
        {step.kind === 'text' && <>
          <fieldset><legend>Whitespace</legend>
            {[['leading', 'Trim leading whitespace'], ['trailing', 'Trim trailing whitespace'], ['spaces', 'Collapse repeated spaces and tabs']].map(([key, label]) =>
              <label className="check-label" key={key}><input type="checkbox" checked={step[key]} onChange={(event) => change(key, event.target.checked)} />{label}</label>,
            )}
          </fieldset>
          <label>Letter case<select value={step.casing} onChange={(event) => change('casing', event.target.value)}>
            <option value="keep">Keep letter case</option><option value="upper">UPPERCASE</option><option value="lower">lowercase</option><option value="title">Title Case</option>
          </select></label>
        </>}
        {step.kind === 'convert' && <label>Target type<select value={step.target} onChange={(event) => change('target', event.target.value)}>
          <option value="numeric">Numeric</option><option value="boolean">Boolean</option><option value="date">Date</option><option value="text">Text (preserve values)</option>
        </select></label>}
        {(step.kind === 'dates' || (step.kind === 'convert' && step.target === 'date')) && <>
          <label>Input date order<select value={step.format} onChange={(event) => change('format', event.target.value)}>
            <option value="auto">Unambiguous only</option><option value="dmy">Day / month / year</option><option value="mdy">Month / day / year</option><option value="ymd">Year / month / day only</option>
          </select></label>
          <p className="field-note">Year-first dates are accepted in all modes. Results use YYYY-MM-DD. Invalid and unresolved ambiguous values are preserved.</p>
        </>}
        {targets && <fieldset className="column-choices">
          <legend>{isSingle ? 'Column' : 'Target columns'}</legend>
          {columns.map(({ id, name }) => <label className="check-label" key={id}>
            <input type={isSingle ? 'radio' : 'checkbox'} name={isSingle ? 'column' : undefined} value={id}
              checked={step.columns.includes(id)} onChange={(event) => change('columns', isSingle ? [id] : event.target.checked
                ? [...step.columns, id] : step.columns.filter((item) => item !== id))} />
            <span>{name}</span>
          </label>)}
        </fieldset>}
        {step.kind === 'rename' && <label>New column name<input value={step.name} maxLength={128} required onChange={(event) => change('name', event.target.value)} /></label>}
        {step.kind === 'reorder' && <label>New position<input type="number" min="1" max={columns.length} value={step.position} required onChange={(event) => change('position', event.target.value)} /></label>}
        <div className="dialog-actions"><button type="button" className="button glass-button" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={targets && !step.columns.length}>{editing ? 'Save step' : 'Add step'}</button></div>
      </form>
    </Dialog>
  )
}
