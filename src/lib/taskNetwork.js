import { DEMO_TASKS } from '@/data/demoTasks';
import { PROJECT_START, dateToDay, diffDays, } from '@/lib/schedule';
function hasMultipleBranchEnds(preds) {
    return new Set(preds.map((p) => p.endNode)).size >= 2;
}
/**
 * 多前置汇合点：
 * - 取计划完成最晚的前置终点作为汇合事件；
 * - 其余分支通过 FF 虚工作连入，预测偏差可在运行时改变实际驱动分支。
 */
export function resolveMergeNodeFromPreds(preds) {
    if (preds.length === 0)
        return 1;
    const ends = preds.map((p) => p.endNode);
    const uniqueEnds = [...new Set(ends)];
    if (uniqueEnds.length === 1)
        return uniqueEnds[0];
    let driving = preds[0];
    for (const p of preds.slice(1)) {
        const dDrive = dateToDay(driving.plannedEnd, PROJECT_START);
        const dP = dateToDay(p.plannedEnd, PROJECT_START);
        if (dP > dDrive || (dP === dDrive && p.endNode > driving.endNode)) {
            driving = p;
        }
    }
    return driving.endNode;
}
function compareByPlannedEnd(a, b) {
    const da = dateToDay(a.plannedEnd, PROJECT_START);
    const db = dateToDay(b.plannedEnd, PROJECT_START);
    if (da !== db)
        return da - db;
    return a.id.localeCompare(b.id, 'zh-CN');
}
/**
 * 按拓扑序分配终点号；同一前置组内按 plannedEnd 升序。
 * 并行支链（如 C/B 收底）各占不同 endNode，避免共号叠线。
 */
export function assignTaskEndNodes(tasks) {
    const sorted = topoSort(tasks);
    let nextEndNode = 2;
    const byId = new Map();
    const processed = new Set();
    const byPredKey = new Map();
    for (const task of sorted) {
        const key = [...task.predecessorIds].sort().join('|');
        const list = byPredKey.get(key) ?? [];
        list.push(task);
        byPredKey.set(key, list);
    }
    for (const task of sorted) {
        if (processed.has(task.id))
            continue;
        const key = [...task.predecessorIds].sort().join('|');
        const group = byPredKey.get(key) ?? [task];
        const batch = group.length > 1 ? [...group].sort(compareByPlannedEnd) : [task];
        for (const t of batch) {
            if (processed.has(t.id))
                continue;
            const preds = t.predecessorIds
                .map((id) => byId.get(id))
                .filter((p) => p != null);
            const fromNode = preds.length === 0 ? 1 : resolveMergeNodeFromPreds(preds);
            let toNode = nextEndNode;
            if (toNode <= fromNode) {
                toNode = fromNode + 1;
            }
            nextEndNode = toNode + 1;
            byId.set(t.id, { ...t, endNode: toNode });
            processed.add(t.id);
        }
    }
    return tasks.map((t) => byId.get(t.id));
}
/**
 * 多前置（n≥2）：汇合点为最长前置终点；较短前置终点 → 汇合点的 FF 由 schedule 动态补线。
 */
export function collectForkMergePairs(tasks) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const pairs = [];
    const seen = new Set();
    for (const task of topoSort(tasks)) {
        const preds = task.predecessorIds
            .map((id) => byId.get(id))
            .filter((t) => t != null);
        if (preds.length <= 1 || !hasMultipleBranchEnds(preds))
            continue;
        const mergeNode = resolveMergeNodeFromPreds(preds);
        const ends = [...new Set(preds.map((p) => p.endNode))];
        for (const branchNode of ends) {
            if (branchNode === mergeNode)
                continue;
            const key = `${branchNode}-${mergeNode}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            pairs.push({ branchNode, mergeNode });
        }
    }
    return pairs;
}
const FLOOR5_MERGE_PREDECESSOR_IDS = ['C区5F结构', 'B区5F结构'];
const MERGE_AFTER_FLOOR5_TASKS = new Set([
    '室内装饰装修',
    '安装工程',
    '门窗栏杆',
    '外墙施工',
    '屋面工程',
]);
const DEFAULT_PREDECESSOR_IDS = {
    专项验收: ['室内装饰装修', '安装工程', '门窗栏杆', '外墙施工', '屋面工程'],
};
const NO_PREDECESSOR_TASKS = new Set(['前期准备']);
export function isStartTask(task) {
    return NO_PREDECESSOR_TASKS.has(task.label);
}
function applyDemoPredecessorDefaults(tasks) {
    return tasks.map((task) => {
        if (NO_PREDECESSOR_TASKS.has(task.label)) {
            return { ...task, predecessorIds: [] };
        }
        if (MERGE_AFTER_FLOOR5_TASKS.has(task.label) && task.predecessorIds.length === 0) {
            return { ...task, predecessorIds: [...FLOOR5_MERGE_PREDECESSOR_IDS] };
        }
        const ids = DEFAULT_PREDECESSOR_IDS[task.label];
        if (!ids || task.predecessorIds.length > 0)
            return task;
        return { ...task, predecessorIds: [...ids] };
    });
}
function stripEndNode(task) {
    const { endNode: _ignored, ...rest } = task;
    return rest;
}
/** 清理无效前置、套用演示默认，并重新分配节点号（忽略持久化里的 endNode） */
export function sanitizeTasks(tasks) {
    const validIds = new Set(tasks.map((t) => t.id));
    const cleaned = applyDemoPredecessorDefaults(tasks.map((task) => stripEndNode({
        ...task,
        predecessorIds: isStartTask(task)
            ? []
            : task.predecessorIds.filter((id) => validIds.has(id) && id !== task.id),
    })));
    return assignTaskEndNodes(cleaned);
}
export function extractInitialTasks() {
    return sanitizeTasks(DEMO_TASKS.map((task) => ({
        ...task,
        predecessorIds: [...task.predecessorIds],
        annotations: task.annotations ? [...task.annotations] : undefined,
    })));
}
function topoSort(tasks) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const indegree = new Map(tasks.map((task) => [task.id, 0]));
    const successors = new Map();
    for (const task of tasks) {
        for (const pid of task.predecessorIds) {
            if (!byId.has(pid))
                continue;
            indegree.set(task.id, (indegree.get(task.id) ?? 0) + 1);
            const list = successors.get(pid) ?? [];
            list.push(task.id);
            successors.set(pid, list);
        }
    }
    const ready = tasks
        .filter((task) => (indegree.get(task.id) ?? 0) === 0)
        .sort(compareByPlannedEnd);
    const out = [];
    while (ready.length > 0) {
        const task = ready.shift();
        out.push(task);
        for (const successorId of successors.get(task.id) ?? []) {
            const nextDegree = (indegree.get(successorId) ?? 0) - 1;
            indegree.set(successorId, nextDegree);
            if (nextDegree === 0) {
                ready.push(byId.get(successorId));
                ready.sort(compareByPlannedEnd);
            }
        }
    }
    if (out.length !== tasks.length)
        throw new Error('任务前置关系存在循环依赖');
    return out;
}
function realEdge(task, from) {
    const duration = Math.max(0, diffDays(task.plannedStart, task.plannedEnd));
    return {
        from,
        to: task.endNode,
        duration,
        label: task.label,
        critical: false,
        plannedStart: task.plannedStart,
        plannedEnd: task.plannedEnd,
        actualStart: task.actualStart,
        actualEnd: task.actualEnd,
        annotations: task.annotations,
    };
}
export function compileTasksToWorks(tasks) {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const sorted = topoSort(tasks);
    const works = [];
    for (const task of sorted) {
        const preds = task.predecessorIds
            .map((id) => byId.get(id))
            .filter((t) => t != null);
        if (preds.length !== task.predecessorIds.length) {
            throw new Error(`任务「${task.label}」引用了不存在的前置任务`);
        }
        const fromNode = preds.length === 0 ? 1 : resolveMergeNodeFromPreds(preds);
        if (fromNode >= task.endNode) {
            throw new Error(`任务「${task.label}」的前置汇合晚于或等于本任务终点，无法建网`);
        }
        works.push(realEdge(task, fromNode));
    }
    return works;
}
export function cloneTasks(tasks) {
    return tasks.map((t) => ({
        ...t,
        predecessorIds: [...t.predecessorIds],
        annotations: t.annotations ? [...t.annotations] : undefined,
    }));
}
/** 写入 localStorage 时只保留源字段，不持久化 endNode */
export function cloneTaskSources(tasks) {
    return tasks.map((t) => {
        const { endNode: _e, ...source } = cloneTasks([t])[0];
        return source;
    });
}
export function validateTasks(tasks) {
    const ids = new Set(tasks.map((t) => t.id));
    for (const task of tasks) {
        if (task.plannedStart > task.plannedEnd) {
            return `「${task.label}」的计划结束不能早于计划开始`;
        }
        if (task.actualStart && task.actualEnd && task.actualStart > task.actualEnd) {
            return `「${task.label}」的实际结束不能早于实际开始`;
        }
        if (task.actualEnd && !task.actualStart) {
            return `「${task.label}」填写实际结束前请先填写实际开始`;
        }
        for (const pid of task.predecessorIds) {
            if (!ids.has(pid))
                return `「${task.label}」的前置任务无效`;
            if (pid === task.id)
                return `「${task.label}」不能依赖自身`;
        }
    }
    try {
        topoSort(tasks);
    }
    catch (e) {
        return e instanceof Error ? e.message : '前置关系无效';
    }
    try {
        compileTasksToWorks(tasks);
    }
    catch (e) {
        return e instanceof Error ? e.message : '无法由前置关系生成网络图';
    }
    return '';
}
