/**
 * 纯 CPM 计算内核。
 *
 * 输入只包含工期与 FS（完成→开始）前置关系；日期换算、实际进度和图形节点
 * 都不属于基准计划计算。这样计划日期是网络逻辑的结果，而不是另一套互相矛盾的输入。
 */

export function predecessorLinks(task) {
  if (!Array.isArray(task.predecessors)) return []
  return task.predecessors.map((link) => ({
    taskId: link.taskId,
    lagDays: Number.isFinite(Number(link.lagDays)) ? Number(link.lagDays) : 0,
  }))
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
    const links = predecessorLinks(task)
    const earlyStartDay = links.length === 0
      ? 0
      : Math.max(...links.map((link) => {
          const predecessor = earlyById.get(link.taskId)
          if (!predecessor) {
            throw new Error(`任务「${task.label ?? task.id}」引用了不存在的前置任务`)
          }
          return predecessor.earlyFinishDay + link.lagDays
        }))
    const durationDays = Number(task.durationDays)
    const earlyFinishDay = earlyStartDay + durationDays
    earlyById.set(task.id, { earlyStartDay, earlyFinishDay })

    for (const link of links) {
      successorRelations.get(link.taskId)?.push({
        taskId: task.id,
        lagDays: link.lagDays,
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
    const lateFinishDay = successors.length === 0
      ? requiredFinishDay
      : Math.min(...successors.map((relation) => {
          const successor = lateById.get(relation.taskId)
          return successor.lateStartDay - relation.lagDays
        }))
    lateById.set(task.id, {
      lateFinishDay,
      lateStartDay: lateFinishDay - Number(task.durationDays),
    })
  }

  const scheduleById = new Map()
  for (const task of tasks) {
    const early = earlyById.get(task.id)
    const late = lateById.get(task.id)
    const successors = successorRelations.get(task.id) ?? []
    const freeFloatDays = successors.length === 0
      ? requiredFinishDay - early.earlyFinishDay
      : Math.min(...successors.map((relation) => {
          const successorEarly = earlyById.get(relation.taskId)
          return successorEarly.earlyStartDay - relation.lagDays - early.earlyFinishDay
        }))
    const totalFloatDays = late.lateStartDay - early.earlyStartDay
    scheduleById.set(task.id, {
      ...early,
      ...late,
      totalFloatDays,
      freeFloatDays,
      critical: totalFloatDays === 0,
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
