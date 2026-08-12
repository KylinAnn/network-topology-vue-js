import { calendarDateToDay } from './calendar.js'

/**
 * 纯 CPM 计算内核。
 *
 * 输入包含工期与 FS/SS/FF/SF 前置关系；日期换算、实际进度和图形节点
 * 都不属于基准计划计算。这样计划日期是网络逻辑的结果，而不是另一套互相矛盾的输入。
 */

export const RELATION_TYPES = ['FS', 'SS', 'FF', 'SF']

export function normalizeRelationType(value) {
  return RELATION_TYPES.includes(value) ? value : 'FS'
}

export function relationUsesPredecessorStart(relationType) {
  return relationType === 'SS' || relationType === 'SF'
}

export function relationUsesSuccessorFinish(relationType) {
  return relationType === 'FF' || relationType === 'SF'
}

export function predecessorLinks(task) {
  if (!Array.isArray(task.predecessors)) return []
  return task.predecessors.map((link) => ({
    taskId: link.taskId,
    lagDays: Number.isFinite(Number(link.lagDays)) ? Number(link.lagDays) : 0,
    relationType: normalizeRelationType(link.relationType),
  }))
}

function dateToRelativeDay(date, projectStart) {
  if (!date || !projectStart) return null
  try {
    return calendarDateToDay(date, projectStart)
  } catch {
    return null
  }
}

function taskConstraintBounds(task, durationDays, projectStart) {
  const type = Number(task.constraintType)
  const rawConstraintDay = dateToRelativeDay(task.constraintDate, projectStart)
  const constraintDay = rawConstraintDay == null
    ? null
    : rawConstraintDay + (task.constraintFinishInclusive && [3, 6, 7].includes(type) ? 1 : 0)
  if (!Number.isFinite(type) || constraintDay == null) {
    return { lowerStartDay: 0, upperStartDay: Infinity }
  }
  if (type === 4) return { lowerStartDay: constraintDay, upperStartDay: Infinity }
  if (type === 5) return { lowerStartDay: 0, upperStartDay: constraintDay }
  if (type === 6) return { lowerStartDay: constraintDay - durationDays, upperStartDay: Infinity }
  if (type === 7) return { lowerStartDay: 0, upperStartDay: constraintDay - durationDays }
  if (type === 2) return { lowerStartDay: constraintDay, upperStartDay: constraintDay }
  if (type === 3) return { lowerStartDay: constraintDay - durationDays, upperStartDay: constraintDay - durationDays }
  return { lowerStartDay: 0, upperStartDay: Infinity }
}

function forwardConstraintStartDay(predecessor, successorDurationDays, link) {
  const predecessorAnchorDay = relationUsesPredecessorStart(link.relationType)
    ? predecessor.earlyStartDay
    : predecessor.earlyFinishDay
  const successorFinishOffset = relationUsesSuccessorFinish(link.relationType)
    ? successorDurationDays
    : 0
  return predecessorAnchorDay + link.lagDays - successorFinishOffset
}

function backwardPredecessorFinishBound(predecessorDurationDays, successor, link) {
  const successorBoundDay = relationUsesSuccessorFinish(link.relationType)
    ? successor.lateFinishDay
    : successor.lateStartDay
  const predecessorStartOffset = relationUsesPredecessorStart(link.relationType)
    ? predecessorDurationDays
    : 0
  return successorBoundDay - link.lagDays + predecessorStartOffset
}

export function topologicallySortTasks(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const sourceIndex = new Map(tasks.map((task, index) => [task.id, index]))
  const indegree = new Map(tasks.map((task) => [task.id, 0]))
  const successors = new Map()

  for (const task of tasks) {
    for (const link of predecessorLinks(task)) {
      if (!byId.has(link.taskId)) continue
      indegree.set(task.id, (indegree.get(task.id) ?? 0) + 1)
      const list = successors.get(link.taskId) ?? []
      list.push(task.id)
      successors.set(link.taskId, list)
    }
  }

  const ready = tasks
    .filter((task) => (indegree.get(task.id) ?? 0) === 0)
    .sort((a, b) => sourceIndex.get(a.id) - sourceIndex.get(b.id))
  const sorted = []

  while (ready.length > 0) {
    const task = ready.shift()
    sorted.push(task)
    for (const successorId of successors.get(task.id) ?? []) {
      const nextDegree = (indegree.get(successorId) ?? 0) - 1
      indegree.set(successorId, nextDegree)
      if (nextDegree === 0) {
        ready.push(byId.get(successorId))
        ready.sort((a, b) => sourceIndex.get(a.id) - sourceIndex.get(b.id))
      }
    }
  }

  if (sorted.length !== tasks.length) {
    throw new Error('任务前置关系存在循环依赖')
  }
  return sorted
}

/**
 * @returns {{ scheduleById: Map, projectDurationDays: number, sortedTasks: Array }}
 */
export function calculateCpm(tasks, options = {}) {
  const sortedTasks = topologicallySortTasks(tasks)
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const earlyById = new Map()
  const successorRelations = new Map(tasks.map((task) => [task.id, []]))

  for (const task of sortedTasks) {
    const durationDays = Number(task.durationDays)
    const links = predecessorLinks(task)
    const constraint = taskConstraintBounds(task, durationDays, options.projectStart)
    const earlyStartDay = links.length === 0
      ? Math.max(0, constraint.lowerStartDay)
      : Math.max(0, ...links.map((link) => {
          const predecessor = earlyById.get(link.taskId)
          if (!predecessor) {
            throw new Error(`任务「${task.label ?? task.id}」引用了不存在的前置任务`)
          }
          return forwardConstraintStartDay(predecessor, durationDays, link)
        }), constraint.lowerStartDay)
    const earlyFinishDay = earlyStartDay + durationDays
    earlyById.set(task.id, { earlyStartDay, earlyFinishDay })

    for (const link of links) {
      successorRelations.get(link.taskId)?.push({
        taskId: task.id,
        lagDays: link.lagDays,
        relationType: link.relationType,
      })
    }
  }

  const forwardFinish = Math.max(
    0,
    ...[...earlyById.values()].map((item) => item.earlyFinishDay),
  )
  const requiredFinishDay = Number.isFinite(Number(options.requiredFinishDay))
    ? Math.max(Number(options.requiredFinishDay), forwardFinish)
    : forwardFinish

  const lateById = new Map()
  for (const task of [...sortedTasks].reverse()) {
    const successors = successorRelations.get(task.id) ?? []
    const durationDays = Number(task.durationDays)
    const constraint = taskConstraintBounds(task, durationDays, options.projectStart)
    const constraintFinishBound = constraint.upperStartDay + durationDays
    const lateFinishDay = successors.length === 0
      ? Math.min(requiredFinishDay, constraintFinishBound)
      : Math.min(requiredFinishDay, constraintFinishBound, ...successors.map((relation) => {
          const successor = lateById.get(relation.taskId)
          const predecessor = byId.get(task.id)
          return backwardPredecessorFinishBound(
            Number(predecessor.durationDays),
            successor,
            relation,
          )
        }))
    lateById.set(task.id, {
      lateFinishDay,
      lateStartDay: lateFinishDay - durationDays,
    })
  }

  const scheduleById = new Map()
  for (const task of tasks) {
    const early = earlyById.get(task.id)
    const late = lateById.get(task.id)
    const successors = successorRelations.get(task.id) ?? []
    const freeFloatDays = successors.length === 0
      ? requiredFinishDay - early.earlyFinishDay
      : Math.min(requiredFinishDay - early.earlyFinishDay, ...successors.map((relation) => {
          const successorEarly = earlyById.get(relation.taskId)
          const successorTargetDay = relationUsesSuccessorFinish(relation.relationType)
            ? successorEarly.earlyFinishDay
            : successorEarly.earlyStartDay
          const predecessorAnchorDay = relationUsesPredecessorStart(relation.relationType)
            ? early.earlyStartDay
            : early.earlyFinishDay
          return successorTargetDay - relation.lagDays - predecessorAnchorDay
        }))
    const totalFloatDays = late.lateStartDay - early.earlyStartDay
    scheduleById.set(task.id, {
      ...early,
      ...late,
      totalFloatDays,
      freeFloatDays,
      critical: totalFloatDays <= 0,
    })
  }

  // 触发无效 ID 的明确错误，而不是让后续图形层以 undefined 崩溃。
  for (const task of tasks) {
    for (const link of predecessorLinks(task)) {
      if (!byId.has(link.taskId)) {
        throw new Error(`任务「${task.label ?? task.id}」引用了不存在的前置任务`)
      }
    }
  }

  return {
    scheduleById,
    projectDurationDays: requiredFinishDay,
    sortedTasks,
  }
}
