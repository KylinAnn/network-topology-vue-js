import { DEMO_TASKS } from '@/data/demoTasks'
import {
  calculateCpm,
  normalizeRelationType,
  predecessorLinks,
  relationUsesPredecessorStart,
  relationUsesSuccessorFinish,
  RELATION_TYPES,
  topologicallySortTasks,
} from '@/lib/cpm'
import { PROJECT_START, dayToDate, diffDays } from '@/lib/schedule'
import { appendProjectCompletionPairs } from '@/lib/diagramTopology'

function predecessorIdsOf(task) {
  return predecessorLinks(task).map((link) => link.taskId)
}

function lagFor(task, predecessorId) {
  return predecessorLinks(task).find((link) => link.taskId === predecessorId)?.lagDays ?? 0
}

function relationFor(task, predecessorId) {
  return predecessorLinks(task).find((link) => link.taskId === predecessorId)?.relationType ?? 'FS'
}

function plannedConstraintStartDay(predecessor, successorTask) {
  const relationType = relationFor(successorTask, predecessor.id)
  const predecessorAnchorDay = relationUsesPredecessorStart(relationType)
    ? predecessor.earlyStartDay
    : predecessor.earlyFinishDay
  const successorFinishOffset = relationUsesSuccessorFinish(relationType)
    ? successorTask.durationDays
    : 0
  return predecessorAnchorDay + lagFor(successorTask, predecessor.id) - successorFinishOffset
}

function relationAnchorNode(predecessor, successorTask) {
  return relationUsesPredecessorStart(relationFor(successorTask, predecessor.id))
    ? (predecessor.startNode ?? predecessor.fromNode ?? 1)
    : predecessor.endNode
}

/**
 * 多前置汇合点取“关系约束所需的最晚释放时间”前置。
 * 计划驱动关系来自 CPM 结果，不再依赖人工填写的计划结束日期。
 */
export function resolveMergeNodeFromPreds(preds, successorTask = null) {
  if (preds.length === 0) return 1
  let driving = preds[0]
  for (const predecessor of preds.slice(1)) {
    const drivingRelease = successorTask
      ? plannedConstraintStartDay(driving, successorTask)
      : driving.earlyFinishDay
    const predecessorRelease = successorTask
      ? plannedConstraintStartDay(predecessor, successorTask)
      : predecessor.earlyFinishDay
    if (
      predecessorRelease > drivingRelease
      || (predecessorRelease === drivingRelease && predecessor.endNode > driving.endNode)
    ) {
      driving = predecessor
    }
  }
  return successorTask ? relationAnchorNode(driving, successorTask) : driving.endNode
}

function drivingPredecessor(preds, successorTask) {
  const nodeId = resolveMergeNodeFromPreds(preds, successorTask)
  return preds.find((task) => relationAnchorNode(task, successorTask) === nodeId) ?? preds[0] ?? null
}

function compareByEarlyFinish(a, b) {
  if (a.earlyFinishDay !== b.earlyFinishDay) {
    return a.earlyFinishDay - b.earlyFinishDay
  }
  return a.id.localeCompare(b.id, 'zh-CN')
}

/** 按拓扑序分配双代号终点号；节点号是派生布局数据，不持久化。 */
export function assignTaskEndNodes(tasks) {
  const sorted = topologicallySortTasks(tasks)
  let nextEndNode = 2
  const byId = new Map()
  const processed = new Set()
  const byPredKey = new Map()

  for (const task of sorted) {
    const key = [...predecessorIdsOf(task)].sort().join('|')
    const list = byPredKey.get(key) ?? []
    list.push(task)
    byPredKey.set(key, list)
  }

  for (const task of sorted) {
    if (processed.has(task.id)) continue
    const key = [...predecessorIdsOf(task)].sort().join('|')
    const group = byPredKey.get(key) ?? [task]
    const batch = group.length > 1 ? [...group].sort(compareByEarlyFinish) : [task]
    for (const current of batch) {
      if (processed.has(current.id)) continue
      const preds = predecessorIdsOf(current)
        .map((id) => byId.get(id))
        .filter(Boolean)
      const fromNode = preds.length === 0
        ? 1
        : resolveMergeNodeFromPreds(preds, current)
      const toNode = Math.max(nextEndNode, fromNode + 1)
      nextEndNode = toNode + 1
      byId.set(current.id, { ...current, startNode: fromNode, endNode: toNode })
      processed.add(current.id)
    }
  }

  return tasks.map((task) => byId.get(task.id))
}

/**
 * 多前置的非驱动支路用于绘制关系余量虚线。
 * plannedFreeFloatDays 已包含各自关系间隔，不再把间隔误当成自由时差。
 */
export function collectForkMergePairs(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const pairs = []
  const seen = new Set()

  for (const task of topologicallySortTasks(tasks)) {
    const preds = predecessorIdsOf(task).map((id) => byId.get(id)).filter(Boolean)
    if (
      preds.length <= 1
      || new Set(preds.map((pred) => relationAnchorNode(pred, task))).size < 2
    ) continue
    const driver = drivingPredecessor(preds, task)
    const mergeNode = relationAnchorNode(driver, task)
    for (const branch of preds) {
      const branchNode = relationAnchorNode(branch, task)
      if (branchNode === mergeNode) continue
      const key = `${branchNode}-${mergeNode}-${task.id}`
      if (seen.has(key)) continue
      seen.add(key)
      const branchLagDays = lagFor(task, branch.id)
      const relationType = relationFor(task, branch.id)
      const branchAnchorDay = relationUsesPredecessorStart(relationType)
        ? branch.earlyStartDay
        : branch.earlyFinishDay
      const successorTargetDay = relationUsesSuccessorFinish(relationType)
        ? task.earlyFinishDay
        : task.earlyStartDay
      pairs.push({
        branchNode,
        mergeNode,
        branchTaskId: branch.id,
        successorTaskId: task.id,
        branchLagDays,
        branchPlannedAnchorDay: branchAnchorDay,
        relationType,
        mergeLagDays: lagFor(task, driver.id),
        plannedFreeFloatDays: Math.max(
          successorTargetDay - (branchAnchorDay + branchLagDays),
          0,
        ),
        alwaysVisible: true,
      })
    }
  }
  return appendProjectCompletionPairs(tasks, pairs)
}

function normalizedDuration(task) {
  const explicit = Number(task.durationDays)
  if (Number.isFinite(explicit)) return Math.max(0, Math.round(explicit))
  if (task.plannedStart && task.plannedEnd) {
    return Math.max(0, diffDays(task.plannedStart, task.plannedEnd))
  }
  return 0
}

function normalizedLinks(task) {
  const raw = Array.isArray(task.predecessors)
    ? task.predecessors
    : Array.isArray(task.predecessorIds)
      ? task.predecessorIds
      : []
  const seen = new Set()
  const links = []
  for (const item of raw) {
    const taskId = typeof item === 'string' ? item : item?.taskId
    if (!taskId || seen.has(taskId)) continue
    seen.add(taskId)
    const rawLag = typeof item === 'string' ? 0 : Number(item.lagDays)
    links.push({
      taskId,
      lagDays: Number.isFinite(rawLag) ? Math.round(rawLag) : 0,
      relationType: normalizeRelationType(typeof item === 'string' ? 'FS' : item.relationType),
    })
  }
  return links
}

function stripDerivedFields(task) {
  const {
    endNode: _endNode,
    startNode: _startNode,
    predecessorIds: _predecessorIds,
    plannedStart: _plannedStart,
    plannedEnd: _plannedEnd,
    plannedEndDisplay: _plannedEndDisplay,
    latestStart: _latestStart,
    latestEnd: _latestEnd,
    latestEndDisplay: _latestEndDisplay,
    earlyStartDay: _earlyStartDay,
    earlyFinishDay: _earlyFinishDay,
    lateStartDay: _lateStartDay,
    lateFinishDay: _lateFinishDay,
    totalFloatDays: _totalFloatDays,
    freeFloatDays: _freeFloatDays,
    critical: _critical,
    ...source
  } = task
  return source
}

/** 正推 ES/EF、反推 LS/LF，并把天数转换为只读日期结果。 */
export function deriveTaskSchedule(tasks, projectStart = PROJECT_START) {
  const { scheduleById, projectDurationDays } = calculateCpm(tasks, { projectStart })
  return {
    projectDurationDays,
    tasks: tasks.map((task) => {
      const schedule = scheduleById.get(task.id)
      return {
        ...task,
        predecessorIds: predecessorIdsOf(task),
        ...schedule,
        plannedStart: dayToDate(schedule.earlyStartDay, projectStart),
        plannedEnd: dayToDate(schedule.earlyFinishDay, projectStart),
        plannedEndDisplay: task.finishInclusive && task.durationDays > 0
          ? dayToDate(schedule.earlyFinishDay, projectStart, 'previous')
          : dayToDate(schedule.earlyFinishDay, projectStart),
        latestStart: dayToDate(schedule.lateStartDay, projectStart),
        latestEnd: dayToDate(schedule.lateFinishDay, projectStart),
        latestEndDisplay: task.finishInclusive && task.durationDays > 0
          ? dayToDate(schedule.lateFinishDay, projectStart, 'previous')
          : dayToDate(schedule.lateFinishDay, projectStart),
      }
    }),
  }
}

/** 兼容旧版日期源数据，迁移后只保留工期与逐条前置关系间隔。 */
export function sanitizeTasks(tasks, projectStart = PROJECT_START) {
  const validIds = new Set(tasks.map((task) => task.id))
  const normalized = tasks.map((task) => ({
    ...stripDerivedFields(task),
    durationDays: normalizedDuration(task),
    predecessors: normalizedLinks(task).filter(
      (link) => validIds.has(link.taskId) && link.taskId !== task.id,
    ),
  }))
  const scheduled = deriveTaskSchedule(normalized, projectStart).tasks
  return assignTaskEndNodes(scheduled)
}

export function extractInitialTasks() {
  return sanitizeTasks(DEMO_TASKS, PROJECT_START)
}

function realEdge(task, from, preds) {
  const driver = drivingPredecessor(preds, task)
  return {
    taskId: task.id,
    from,
    to: task.endNode,
    duration: task.durationDays,
    label: task.label,
    critical: task.critical,
    plannedStart: task.plannedStart,
    plannedEnd: task.plannedEnd,
    plannedEndDisplay: task.plannedEndDisplay ?? task.plannedEnd,
    latestStart: task.latestStart,
    latestEnd: task.latestEnd,
    latestEndDisplay: task.latestEndDisplay ?? task.latestEnd,
    totalFloatDays: task.totalFloatDays,
    cpmFreeFloatDays: task.freeFloatDays,
    constraintType: task.constraintType ?? 0,
    constraintDate: task.constraintDate ?? null,
    wbs: task.wbs ?? '',
    outlineNumber: task.outlineNumber ?? '',
    startLagDays: driver ? lagFor(task, driver.id) : 0,
    predecessorConstraints: preds.map((pred) => ({
      taskId: pred.id,
      nodeId: relationAnchorNode(pred, task),
      lagDays: lagFor(task, pred.id),
      relationType: relationFor(task, pred.id),
    })),
    actualStart: task.actualStart,
    actualEnd: task.actualEnd,
    annotations: task.annotations,
  }
}

export function compileTasksToWorks(tasks) {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const works = []
  for (const task of topologicallySortTasks(tasks)) {
    const ids = predecessorIdsOf(task)
    const preds = ids.map((id) => byId.get(id)).filter(Boolean)
    if (preds.length !== ids.length) {
      throw new Error(`任务「${task.label}」引用了不存在的前置任务`)
    }
    const fromNode = preds.length === 0
      ? 1
      : resolveMergeNodeFromPreds(preds, task)
    if (fromNode >= task.endNode) {
      throw new Error(`任务「${task.label}」的前置汇合晚于或等于本任务终点，无法建网`)
    }
    works.push(realEdge(task, fromNode, preds))
  }
  return works
}

export function cloneTasks(tasks) {
  return tasks.map((task) => ({
    ...task,
    predecessors: predecessorLinks(task).map((link) => ({ ...link })),
    predecessorIds: predecessorIdsOf(task),
    annotations: task.annotations ? [...task.annotations] : undefined,
  }))
}

/** 持久化白名单：明确排除所有正推/反推结果和图形节点号。 */
export function cloneTaskSources(tasks) {
  return tasks.map((task) => ({
    id: task.id,
    label: task.label,
    durationDays: Number(task.durationDays),
    predecessors: predecessorLinks(task).map((link) => ({ ...link })),
    constraintType: Number(task.constraintType) || 0,
    constraintDate: task.constraintDate || null,
    constraintFinishInclusive: !!task.constraintFinishInclusive,
    finishInclusive: !!task.finishInclusive,
    wbs: task.wbs || '',
    outlineNumber: task.outlineNumber || '',
    sourceStart: task.sourceStart || null,
    sourceFinish: task.sourceFinish || null,
    actualStart: task.actualStart || null,
    actualEnd: task.actualEnd || null,
    annotations: task.annotations ? [...task.annotations] : [],
  }))
}

export function validateTasks(tasks, projectStart = PROJECT_START) {
  const ids = new Set()
  for (const task of tasks) {
    if (!task.id || ids.has(task.id)) return '任务 ID 不能为空或重复'
    ids.add(task.id)
  }

  for (const task of tasks) {
    const duration = Number(task.durationDays)
    if (!Number.isInteger(duration) || duration < 0) {
      return `「${task.label}」的工期必须是大于或等于 0 的整数`
    }
    if (task.actualStart && task.actualEnd && task.actualStart > task.actualEnd) {
      return `「${task.label}」的实际结束不能早于实际开始`
    }
    if (task.actualEnd && !task.actualStart) {
      return `「${task.label}」填写实际结束前请先填写实际开始`
    }
    const seenPredecessors = new Set()
    const rawLinks = Array.isArray(task.predecessors) ? task.predecessors : []
    for (const rawLink of rawLinks) {
      const link = typeof rawLink === 'string'
        ? { taskId: rawLink, lagDays: 0, relationType: 'FS' }
        : {
            taskId: rawLink?.taskId,
            lagDays: Number(rawLink?.lagDays),
            relationType: rawLink?.relationType ?? 'FS',
          }
      if (!ids.has(link.taskId)) return `「${task.label}」的前置任务无效`
      if (link.taskId === task.id) return `「${task.label}」不能依赖自身`
      if (seenPredecessors.has(link.taskId)) return `「${task.label}」的前置任务重复`
      seenPredecessors.add(link.taskId)
      if (!Number.isInteger(link.lagDays)) {
        return `「${task.label}」的前置间隔必须是整数`
      }
      if (!RELATION_TYPES.includes(link.relationType)) {
        return `「${task.label}」的前置关系类型无效`
      }
    }
  }

  try {
    deriveTaskSchedule(tasks, projectStart)
  } catch (error) {
    return error instanceof Error ? error.message : '前置关系无效'
  }
  return ''
}
