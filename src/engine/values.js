export const isMissing = (value) => value.trim() === ''
const NUMBER = /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$|^[+-]?\.\d+(?:e[+-]?\d+)?$/i

export function numeric(value) {
  const text = value.trim()
  if (!NUMBER.test(text)) return null
  const number = Number(text)
  if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) return null
  if (number === 0 && /[1-9]/.test(text.split(/e/i)[0])) return null
  return number
}

function decimalKey(text) {
  const [mantissa, exponent = '0'] = text.toLowerCase().split('e')
  const negative = mantissa.startsWith('-')
  const [integer, fraction = ''] = mantissa.replace(/^[+-]/, '').split('.')
  const digits = (integer + fraction).replace(/^0+/, '')
  if (!digits) return negative ? '-0' : '0'
  const coefficient = digits.replace(/0+$/, '')
  return `${negative ? '-' : ''}${coefficient}e${Number(exponent) - fraction.length + digits.length - coefficient.length}`
}

export const numericText = (value) => Object.is(value, -0) ? '-0' : String(value)

export function exactNumeric(value) {
  const input = value.trim()
  if (!NUMBER.test(input)) return { number: null, text: null, precision: false }
  const number = numeric(input)
  const text = number === null ? null : numericText(number)
  const precision = text === null || (input !== text && decimalKey(input) !== decimalKey(text))
  return { number: precision ? null : number, text: precision ? null : text, precision }
}

export function numericStats(values) {
  if (!values.length) return null
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const min = sorted[0]
  const max = sorted.at(-1)
  const scale = Math.max(Math.abs(min), Math.abs(max))
  const average = scale ? sorted.reduce((sum, number) => sum + number / scale, 0) / sorted.length : 0
  const median = sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] < 0) === (sorted[middle] < 0)
      ? sorted[middle - 1] + (sorted[middle] - sorted[middle - 1]) / 2
      : sorted[middle - 1] / 2 + sorted[middle] / 2
  return { min, max, mean: Math.min(max, Math.max(min, average * scale)), median }
}

const YEAR_FIRST = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/
const YEAR_LAST = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/
export const dateLike = (value) => YEAR_FIRST.test(value.trim()) || YEAR_LAST.test(value.trim())

function calendarDate(year, month, day) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null
  return [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
}

export function readDate(value, format = 'auto') {
  const text = value.trim()
  const first = text.match(YEAR_FIRST)
  if (first) return { value: calendarDate(+first[1], +first[3], +first[4]), ambiguous: false }
  const last = text.match(YEAR_LAST)
  if (!last || format === 'ymd') return { value: null, ambiguous: false }
  const [, a, , b, year] = last
  const dmy = calendarDate(+year, +b, +a)
  const mdy = calendarDate(+year, +a, +b)
  if (format === 'dmy') return { value: dmy, ambiguous: false }
  if (format === 'mdy') return { value: mdy, ambiguous: false }
  if (dmy && mdy && dmy !== mdy) return { value: null, ambiguous: true }
  return { value: dmy ?? mdy, ambiguous: false }
}

export function valueType(value) {
  if (/^(true|false)$/i.test(value.trim())) return 'boolean'
  if (numeric(value) !== null) return 'numeric'
  const date = readDate(value)
  if (date.value || date.ambiguous) return 'date'
  return 'text'
}

export const hasWhitespace = (value) => !isMissing(value) && (value.trim() !== value || /[ \t]{2,}/.test(value))

export function normalizeText(value, options) {
  let result = value
  if (options.leading) result = result.trimStart()
  if (options.trailing) result = result.trimEnd()
  if (options.spaces) result = result.replace(/[ \t]{2,}/g, ' ')
  if (options.casing === 'upper') result = result.toUpperCase()
  if (options.casing === 'lower') result = result.toLowerCase()
  if (options.casing === 'title') {
    result = result.toLowerCase().replace(/(^|[^\p{L}\p{M}])(\p{L})/gu, (_, prefix, letter) => prefix + letter.toUpperCase())
  }
  return result
}
