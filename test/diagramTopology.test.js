import test from 'node:test'
import assert from 'node:assert/strict'
import { appendProjectCompletionPairs, PROJECT_FINISH_TASK_ID } from '../src/lib/diagramTopology.js'

test('所有没有可见后续的工作终点汇入唯一竣工节点', () => {
  const tasks = [
    { id: 'A', startNode: 1, endNode: 2, earlyFinishDay: 5 },
    { id: 'B', startNode: 2, endNode: 3, earlyFinishDay: 10 },
    { id: 'C', startNode: 1, endNode: 4, earlyFinishDay: 7 },
  ]
  const pairs = appendProjectCompletionPairs(tasks)
  const finishLinks = pairs.filter((pair) => pair.successorTaskId === PROJECT_FINISH_TASK_ID)

  assert.equal(finishLinks.length, 2)
  assert.deepEqual(new Set(finishLinks.map((pair) => pair.branchNode)), new Set([3, 4]))
  assert.deepEqual(new Set(finishLinks.map((pair) => pair.mergeNode)), new Set([5]))
  assert.deepEqual(finishLinks.map((pair) => pair.plannedFreeFloatDays).sort((a, b) => a - b), [0, 3])
})

test('已有关系连接的工作终点不会重复接入竣工节点', () => {
  const tasks = [
    { id: 'A', startNode: 1, endNode: 2, earlyFinishDay: 5 },
    { id: 'B', startNode: 1, endNode: 3, earlyFinishDay: 8 },
  ]
  const relationPairs = [{
    branchNode: 2,
    mergeNode: 3,
    branchTaskId: 'A',
    successorTaskId: 'B',
  }]
  const pairs = appendProjectCompletionPairs(tasks, relationPairs)
  const finishLinks = pairs.filter((pair) => pair.successorTaskId === PROJECT_FINISH_TASK_ID)

  assert.equal(finishLinks.length, 1)
  assert.equal(finishLinks[0].branchNode, 3)
})
