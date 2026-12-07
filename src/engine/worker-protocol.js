import { delimiters, headerModes } from './csv.js'
import { MAX_STEPS } from './recipe.js'

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const fields = (value, expected) => object(value) && Object.keys(value).length === expected.length
  && expected.every((key) => Object.hasOwn(value, key))
const choice = (options) => (value) => options.includes(value)
const flag = (value) => typeof value === 'boolean'
const short = (limit) => (value) => typeof value === 'string' && value.length <= limit
const dateOrder = choice(['auto', 'dmy', 'mdy', 'ymd'])
const stepFields = {
  missing: { method: choice(['leave', 'drop', 'mean', 'median', 'mode', 'constant']), value: short(256) },
  duplicates: { match: choice(['all', 'selected']), keep: choice(['first', 'last']) },
  text: { leading: flag, trailing: flag, spaces: flag, casing: choice(['keep', 'upper', 'lower', 'title']) },
  dates: { format: dateOrder },
  rename: { name: short(128) },
  remove: {},
  reorder: { position: (value) => (typeof value === 'number' && Number.isInteger(value)) || (typeof value === 'string' && /^\d{1,3}$/.test(value)) },
  convert: { target: choice(['numeric', 'boolean', 'date', 'text']), format: dateOrder },
}

function recipe(value) {
  return Array.isArray(value) && value.length <= MAX_STEPS
    && Array.from(value).every((step) => {
      if (!object(step) || !Object.hasOwn(stepFields, step.kind)) return false
      const rules = stepFields[step.kind]
      const columns = step.columns
      return fields(step, ['id', 'kind', 'enabled', 'columns', ...Object.keys(rules)])
        && short(64)(step.id) && step.id.length > 0 && flag(step.enabled)
        && Array.isArray(columns) && columns.length <= 100
        && Array.from(columns).every((column) => typeof column === 'string' && /^c\d{1,2}$/.test(column))
        && new Set(columns).size === columns.length
        && Object.entries(rules).every(([key, valid]) => valid(step[key]))
    })
    && new Set(value.map((step) => step.id)).size === value.length
}

const none = (args) => args.length === 0
const allowed = {
  load: (args) => args.length === 2 && (args[0] === null || args[0] instanceof File)
    && fields(args[1], ['header', 'delimiter']) && headerModes.includes(args[1].header)
    && (args[1].delimiter === '' || delimiters.includes(args[1].delimiter)),
  cancel: none,
  inspect: none,
  page: (args) => args.length === 3 && ['original', 'cleaned'].includes(args[0])
    && Number.isSafeInteger(args[1]) && args[1] >= 0 && flag(args[2]),
  preview: (args) => args.length === 1 && recipe(args[0]),
  apply: (args) => args.length === 2 && recipe(args[0]) && flag(args[1]),
  undo: none,
  undoStep: none,
  clearPreview: none,
  exportInfo: none,
  export: (args) => args.length === 1 && flag(args[0]),
}

export function validWorkerRequest(message) {
  return fields(message, ['id', 'action', 'args']) && Number.isSafeInteger(message.id) && message.id > 0
    && typeof message.action === 'string' && Object.hasOwn(allowed, message.action)
    && Array.isArray(message.args) && allowed[message.action](message.args)
}
