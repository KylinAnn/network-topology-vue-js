import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarDateToDay, calendarDayToDate } from '../src/lib/calendar.js'

const calendar = {
  date: '2026-01-05',
  workingWeekDays: [2, 3, 4, 5, 6],
  nonWorkingDates: ['2026-01-06'],
  workingDates: ['2026-01-10'],
}

test('项目日历支持周工作日和固定例外日期', () => {
  assert.equal(calendarDayToDate(1, calendar), '2026-01-07')
  assert.equal(calendarDayToDate(5, calendar), '2026-01-12')
  assert.equal(calendarDateToDay('2026-01-12', calendar), 5)
})

test('完成边界显示最后一个实际工作日', () => {
  assert.equal(calendarDayToDate(2, calendar, 'previous'), '2026-01-07')
  assert.equal(calendarDayToDate(5, calendar, 'previous'), '2026-01-10')
})
