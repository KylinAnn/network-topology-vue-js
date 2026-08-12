const MS_PER_DAY = 86400000

export function scheduleStartDate(context) {
  return typeof context === 'string' ? context : context?.date
}

function dateOnly(value) {
  return String(value ?? '').slice(0, 10)
}

function utcDate(value) {
  const [year, month, day] = dateOnly(value).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

function formatUtcDate(date) {
  return date.toISOString().slice(0, 10)
}

function workingDaySet(context) {
  const dayTypes = typeof context === 'object' ? context?.workingWeekDays : null
  if (!Array.isArray(dayTypes) || dayTypes.length === 0) return null
  return new Set(dayTypes.map((dayType) => Number(dayType) - 1))
}

function dateOverrideSet(context, key) {
  const values = typeof context === 'object' ? context?.[key] : null
  return new Set(Array.isArray(values) ? values.map(dateOnly) : [])
}

function calendarRules(context) {
  return {
    days: workingDaySet(context),
    nonWorkingDates: dateOverrideSet(context, 'nonWorkingDates'),
    workingDates: dateOverrideSet(context, 'workingDates'),
  }
}

function isWorkingDay(date, rules) {
  const key = formatUtcDate(date)
  if (rules.workingDates.has(key)) return true
  if (rules.nonWorkingDates.has(key)) return false
  return rules.days == null || rules.days.has(date.getUTCDay())
}

function scheduleEpoch(context) {
  const date = utcDate(scheduleStartDate(context))
  const rules = calendarRules(context)
  while (!isWorkingDay(date, rules)) date.setUTCDate(date.getUTCDate() + 1)
  return { date, rules }
}

export function calendarDateToDay(value, context) {
  const target = utcDate(value)
  const { date: cursor, rules } = scheduleEpoch(context)
  if (target.getTime() === cursor.getTime()) return 0
  const direction = target > cursor ? 1 : -1
  let day = 0
  while (cursor.getTime() !== target.getTime()) {
    if (direction > 0) {
      if (isWorkingDay(cursor, rules)) day += 1
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    } else {
      cursor.setUTCDate(cursor.getUTCDate() - 1)
      if (isWorkingDay(cursor, rules)) day -= 1
    }
  }
  return day
}

export function calendarDayToDate(day, context, boundary = 'start') {
  const { date: cursor, rules } = scheduleEpoch(context)
  let remaining = Math.round(Number(day) || 0)
  const direction = remaining >= 0 ? 1 : -1
  while (remaining !== 0) {
    if (direction > 0) {
      if (isWorkingDay(cursor, rules)) remaining -= 1
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    } else {
      cursor.setUTCDate(cursor.getUTCDate() - 1)
      if (isWorkingDay(cursor, rules)) remaining += 1
    }
  }
  if (Number(day) > 0) {
    while (!isWorkingDay(cursor, rules)) cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  if (boundary === 'previous' && Number(day) > 0) {
    cursor.setUTCDate(cursor.getUTCDate() - 1)
    while (!isWorkingDay(cursor, rules)) cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  return formatUtcDate(cursor)
}

export function calendarDiffDays(start, finish) {
  return Math.round((utcDate(finish).getTime() - utcDate(start).getTime()) / MS_PER_DAY)
}
