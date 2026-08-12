import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateCpm } from '../src/lib/cpm.js'

const task = (id, durationDays, predecessors = [], extra = {}) => ({
  id,
  label: id,
  durationDays,
  predecessors,
  ...extra,
})

test('CPM 正推保留 FS、SS、FF、SF 及负间隔', () => {
  const tasks = [
    task('A', 4),
    task('FS', 2, [{ taskId: 'A', relationType: 'FS', lagDays: 1 }]),
    task('SS', 3, [{ taskId: 'A', relationType: 'SS', lagDays: 2 }]),
    task('FF', 2, [{ taskId: 'A', relationType: 'FF', lagDays: 3 }]),
    task('SF', 2, [{ taskId: 'A', relationType: 'SF', lagDays: -1 }]),
  ]
  const result = calculateCpm(tasks)

  assert.deepEqual(result.scheduleById.get('A'), {
    earlyStartDay: 0,
    earlyFinishDay: 4,
    lateStartDay: 0,
    lateFinishDay: 4,
    totalFloatDays: 0,
    freeFloatDays: 0,
    critical: true,
  })
  assert.equal(result.scheduleById.get('FS').earlyStartDay, 5)
  assert.equal(result.scheduleById.get('SS').earlyStartDay, 2)
  assert.equal(result.scheduleById.get('FF').earlyStartDay, 5)
  assert.equal(result.scheduleById.get('SF').earlyStartDay, 0)
})

test('日期约束按项目工作日历参与正推', () => {
  const calendar = {
    date: '2026-01-05',
    workingWeekDays: [2, 3, 4, 5, 6],
    nonWorkingDates: ['2026-01-06'],
  }
  const result = calculateCpm([
    task('SNET', 2, [], { constraintType: 4, constraintDate: '2026-01-08' }),
    task('FNET', 1, [], {
      constraintType: 6,
      constraintDate: '2026-01-09',
      constraintFinishInclusive: true,
    }),
  ], { projectStart: calendar })

  assert.equal(result.scheduleById.get('SNET').earlyStartDay, 2)
  assert.equal(result.scheduleById.get('FNET').earlyStartDay, 3)
})
