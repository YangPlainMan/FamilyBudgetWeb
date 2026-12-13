export interface LocalDate {
  year: number
  month: number
  day: number
}

export const pad2 = (value: number) => String(value).padStart(2, '0')

export const isoDate = (date: LocalDate) =>
  `${date.year}-${pad2(date.month)}-${pad2(date.day)}`

export const parseLocalDate = (iso: string): LocalDate => {
  const [year, month, day] = iso.split('-').map(Number)
  return { year, month, day }
}

export const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate()

export const makeDate = (year: number, month: number, day: number): LocalDate => ({
  year,
  month,
  day: Math.min(day, daysInMonth(year, month))
})

export const todayLocal = (): LocalDate => {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
}

export const compareDates = (a: LocalDate, b: LocalDate) => {
  if (a.year !== b.year) return a.year - b.year
  if (a.month !== b.month) return a.month - b.month
  return a.day - b.day
}

export const sameDate = (a: LocalDate, b: LocalDate) => compareDates(a, b) === 0

export const addMonths = (date: LocalDate, months: number): LocalDate => {
  const total = date.year * 12 + (date.month - 1) + months
  const year = Math.floor(total / 12)
  const month = ((total % 12) + 12) % 12 + 1
  return makeDate(year, month, date.day)
}

export const addYears = (date: LocalDate, years: number) =>
  addMonths(date, years * 12)

export const addDays = (date: LocalDate, days: number): LocalDate => {
  const value = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate()
  }
}

export const daysBetween = (from: LocalDate, to: LocalDate) => {
  const start = Date.UTC(from.year, from.month - 1, from.day)
  const end = Date.UTC(to.year, to.month - 1, to.day)
  return Math.round((end - start) / 86_400_000)
}

export const monthTitle = (date: LocalDate) => `${date.year}年${date.month}月`

export const shortDateLabel = (date: LocalDate) =>
  `${pad2(date.month)}/${pad2(date.day)}`

export const weekdayLabel = (date: LocalDate) => {
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const value = new Date(Date.UTC(date.year, date.month - 1, date.day))
  return names[value.getUTCDay()]
}

export const isoDateTime = (date: Date) =>
  date.toISOString().replace(/\.\d{3}Z$/, 'Z')

export const money = (cents: number) => {
  const value = Math.abs(cents) / 100
  return value.toFixed(2)
}

export const centsFromInput = (text: string): number | null => {
  const cleaned = text.replace(/,/g, '').trim()
  if (!cleaned) return null
  const value = Number(cleaned)
  if (!Number.isFinite(value) || value < 0) return null
  return Math.round(value * 100)
}
