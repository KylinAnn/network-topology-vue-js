export const PROJECT_FINISH_TASK_ID = '__project_finish__'

export function appendProjectCompletionPairs(tasks, relationPairs = []) {
  if (tasks.length === 0) return [...relationPairs]
  const outgoingNodes = new Set([
    ...tasks.map((task) => task.startNode),
    ...relationPairs.map((pair) => pair.branchNode),
  ])
  const terminalTasks = tasks.filter((task) => !outgoingNodes.has(task.endNode))
  if (terminalTasks.length === 0) return [...relationPairs]

  const finalNode = Math.max(1, ...tasks.map((task) => task.endNode)) + 1
  const projectFinishDay = Math.max(0, ...tasks.map((task) => task.earlyFinishDay))
  return [
    ...relationPairs,
    ...terminalTasks.map((task) => ({
      branchNode: task.endNode,
      mergeNode: finalNode,
      branchTaskId: task.id,
      successorTaskId: PROJECT_FINISH_TASK_ID,
      branchLagDays: 0,
      branchPlannedAnchorDay: task.earlyFinishDay,
      mergePlannedAnchorDay: projectFinishDay,
      relationType: 'FINISH',
      plannedFreeFloatDays: Math.max(projectFinishDay - task.earlyFinishDay, 0),
      isCompletionLink: true,
    })),
  ]
}
