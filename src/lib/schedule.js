import { computeFinalNodeId, computeNodeRowsFromWorks, } from '@/lib/diagramLayout';
import { relationUsesPredecessorStart, relationUsesSuccessorFinish } from '@/lib/cpm';
import { calendarDateToDay, calendarDayToDate, scheduleStartDate } from '@/lib/calendar';
const MS_PER_DAY = 86400000;
export const PROJECT_START = "2024-12-04";
/** 数据日期：此日之前按实际，之后按传导预测 */
export const STATUS_DATE = "2025-08-17";
export function parseDate(s) {
    s = scheduleStartDate(s);
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
}
export function formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}
export function addDays(base, days) {
    const d = parseDate(base);
    d.setDate(d.getDate() + days);
    return formatDate(d);
}
export function diffDays(a, b) {
    return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / MS_PER_DAY);
}
export function dateToDay(date, projectStart = PROJECT_START) {
    return calendarDateToDay(date, projectStart);
}
export function dayToDate(day, projectStart = PROJECT_START, boundary = "start") {
    return calendarDayToDate(day, projectStart, boundary);
}
/**
 * 预测单项工作的起止时刻。
 * - 开工推迟：结束相应后移（不计入工期偏差）
 * - 进行中工作未提供完成量时，仅按已知开工偏差顺延计划结束，不臆测额外进度滞后
 */
function computeWorkForecast(fromDay, plannedStartDay, plannedEndDay, asDay, aeDay, T) {
    const plannedDuration = plannedEndDay - plannedStartDay;
    /** 已填报实际起止：重算与后续传导一律按实际完成时刻（与数据日期展示分段分开处理） */
    if (aeDay !== null && asDay !== null) {
        return {
            forecastStart: Math.max(fromDay, asDay),
            forecastEnd: aeDay,
        };
    }
    if (aeDay !== null && aeDay <= T) {
        const forecastStart = asDay != null
            ? Math.max(fromDay, asDay)
            : Math.max(fromDay, plannedStartDay);
        return {
            forecastStart,
            forecastEnd: aeDay,
        };
    }
    if (asDay !== null && asDay <= T) {
        const forecastStart = Math.max(fromDay, asDay);
        const elapsed = Math.max(T - forecastStart, 0);
        const startSlip = Math.max(forecastStart - plannedStartDay, 0);
        const remaining = Math.max(plannedDuration - elapsed, 0);
        const forecastEnd = Math.max(plannedEndDay + startSlip, T + remaining);
        return { forecastStart, forecastEnd };
    }
    const forecastStart = Math.max(fromDay, plannedStartDay);
    const startSlip = Math.max(forecastStart - plannedStartDay, 0);
    const forecastEnd = plannedEndDay + startSlip;
    return { forecastStart, forecastEnd };
}

/** 每条关系独立计入间隔；没有新字段时兼容旧版单一 fromNode。 */
function predecessorReleaseDay(work, nodeForecast, forecastByTaskId = null) {
    if (Array.isArray(work.predecessorConstraints) && work.predecessorConstraints.length > 0) {
        return Math.max(...work.predecessorConstraints.map((constraint) => {
            const predecessor = forecastByTaskId?.get(constraint.taskId);
            if (predecessor) {
                const predecessorAnchorDay = relationUsesPredecessorStart(constraint.relationType)
                    ? predecessor.forecastStartDay
                    : predecessor.forecastEndDay;
                const successorFinishOffset = relationUsesSuccessorFinish(constraint.relationType)
                    ? work.duration
                    : 0;
                return predecessorAnchorDay + (constraint.lagDays ?? 0) - successorFinishOffset;
            }
            return (nodeForecast[constraint.nodeId] ?? 0) + (constraint.lagDays ?? 0);
        }));
    }
    return nodeForecast[work.from] ?? 0;
}

function forecastForWork(work, nodeForecast, statusDate, projectStart, forecastByTaskId = null) {
    const T = dateToDay(statusDate, projectStart);
    const releaseDay = predecessorReleaseDay(work, nodeForecast, forecastByTaskId);
    const plannedStartDay = dateToDay(work.plannedStart, projectStart);
    const plannedEndDay = dateToDay(work.plannedEnd, projectStart);
    const asDay = work.actualStart ? dateToDay(work.actualStart, projectStart) : null;
    const aeDay = work.actualEnd ? dateToDay(work.actualEnd, projectStart) : null;
    return {
        releaseDay,
        ...computeWorkForecast(releaseDay, plannedStartDay, plannedEndDay, asDay, aeDay, T),
    };
}

function relationFloatForDummy(work, realByTaskId, forecastByTaskId, nodeForecast, nodePlanned, statusDate, projectStart) {
    const plannedFreeFloat = work.plannedFreeFloatDays
        ?? computePairPlannedFreeFloat(work.from, work.to, nodePlanned);
    const successor = work.successorTaskId ? realByTaskId.get(work.successorTaskId) : null;
    if (!successor) {
        if (work.isCompletionLink) {
            const branch = work.branchTaskId ? forecastByTaskId?.get(work.branchTaskId) : null;
            const branchAvailableDay = branch?.forecastEndDay
                ?? nodeForecast[work.from]
                ?? nodePlanned[work.from]
                ?? 0;
            const targetDay = Math.max(work.mergePlannedAnchorDay ?? branchAvailableDay, branchAvailableDay);
            return {
                freeFloat: Math.max(targetDay - branchAvailableDay, 0),
                plannedFreeFloat,
                branchAvailableDay,
            };
        }
        return {
            freeFloat: computePairFreeFloat(work.from, work.to, nodeForecast, nodePlanned),
            plannedFreeFloat,
            branchAvailableDay: nodeForecast[work.from] ?? nodePlanned[work.from] ?? 0,
        };
    }
    const branch = work.branchTaskId ? realByTaskId.get(work.branchTaskId) : null;
    const branchForecast = branch ? forecastByTaskId?.get(branch.taskId) : null;
    const branchAnchorDay = branchForecast
        ? (relationUsesPredecessorStart(work.relationType) ? branchForecast.forecastStartDay : branchForecast.forecastEndDay)
        : (nodeForecast[work.from] ?? nodePlanned[work.from] ?? 0);
    const branchAvailableDay = branchAnchorDay + (work.branchLagDays ?? 0);
    const successorForecast = forecastForWork(successor, nodeForecast, statusDate, projectStart, forecastByTaskId);
    const successorTargetDay = relationUsesSuccessorFinish(work.relationType)
        ? successorForecast.forecastEnd
        : successorForecast.forecastStart;
    return {
        freeFloat: Math.max(successorTargetDay - branchAvailableDay, 0),
        plannedFreeFloat,
        branchAvailableDay,
    };
}
/**
 * 正向传导：已完成/进行中工作的实际偏差，传递至后续节点；
 * 重新计算预测起止与自由时差（FF 可被压缩或延长）。
 * 分支偏差吃尽 FF 后须抬高汇合节点，否则关键路径仍停在原计划线路上。
 */
function propagateSchedule(works, statusDate, projectStart) {
    const T = dateToDay(statusDate, projectStart);
    const nodeForecast = { 1: 0 };
    const nodePlanned = { 1: 0 };
    const realWorks = works
        .filter((w) => !w.isDummy)
        .sort((a, b) => a.to - b.to || a.from - b.from);
    const dummyWorks = works
        .filter((w) => w.isDummy)
        .sort((a, b) => a.to - b.to || a.from - b.from);
    const realByTaskId = new Map(realWorks.filter((w) => w.taskId).map((w) => [w.taskId, w]));
    const maxRounds = Math.max(works.length, 8);
    for (let round = 0; round < maxRounds; round++) {
        let changed = false;
        const forecastByTaskId = new Map();
        for (const work of realWorks) {
            const fromDay = predecessorReleaseDay(work, nodeForecast, forecastByTaskId);
            const plannedStartDay = dateToDay(work.plannedStart, projectStart);
            const plannedEndDay = dateToDay(work.plannedEnd, projectStart);
            const asDay = work.actualStart ? dateToDay(work.actualStart, projectStart) : null;
            const aeDay = work.actualEnd ? dateToDay(work.actualEnd, projectStart) : null;
            const { forecastStart, forecastEnd } = computeWorkForecast(fromDay, plannedStartDay, plannedEndDay, asDay, aeDay, T);
            const prevTo = nodeForecast[work.to] ?? 0;
            if (forecastEnd > prevTo) {
                nodeForecast[work.to] = forecastEnd;
                changed = true;
            }
            forecastByTaskId.set(work.taskId, {
                forecastStartDay: forecastStart,
                forecastEndDay: forecastEnd,
            });
            nodePlanned[work.to] = Math.max(nodePlanned[work.to] ?? 0, plannedEndDay);
        }
        /**
         * 虚线只展示关系余量，不再反过来修改任务时刻。
         * 多前置传导已由 predecessorConstraints 逐条正向计算。
         */
        if (!changed)
            break;
    }
    const propagated = [];
    const forecastByTaskId = new Map();
    for (const work of realWorks) {
        const fromDay = predecessorReleaseDay(work, nodeForecast, forecastByTaskId);
        const plannedStartDay = dateToDay(work.plannedStart, projectStart);
        const plannedEndDay = dateToDay(work.plannedEnd, projectStart);
        const asDay = work.actualStart ? dateToDay(work.actualStart, projectStart) : null;
        const aeDay = work.actualEnd ? dateToDay(work.actualEnd, projectStart) : null;
        const { forecastStart, forecastEnd } = computeWorkForecast(fromDay, plannedStartDay, plannedEndDay, asDay, aeDay, T);
        propagated.push({
            work,
            plannedStartDay,
            plannedEndDay,
            forecastStartDay: forecastStart,
            forecastEndDay: forecastEnd,
            predecessorEndDay: fromDay,
            startGapDays: 0,
            freeFloat: 0,
            plannedFreeFloat: 0,
        });
        forecastByTaskId.set(work.taskId, {
            forecastStartDay: forecastStart,
            forecastEndDay: forecastEnd,
        });
    }
    for (const work of dummyWorks) {
        const plannedStartDay = dateToDay(work.plannedStart, projectStart);
        const plannedEndDay = dateToDay(work.plannedEnd, projectStart);
        const { freeFloat, plannedFreeFloat, branchAvailableDay } = relationFloatForDummy(work, realByTaskId, forecastByTaskId, nodeForecast, nodePlanned, statusDate, projectStart);
        propagated.push({
            work,
            plannedStartDay,
            plannedEndDay,
            forecastStartDay: branchAvailableDay,
            /** CPM 中关系余量不是实体工期，只用于网图展示。 */
            forecastEndDay: branchAvailableDay + freeFloat,
            predecessorEndDay: branchAvailableDay,
            startGapDays: 0,
            freeFloat,
            plannedFreeFloat,
        });
    }
    return { propagated, nodeForecast, nodePlanned };
}
function actualEndAtNode(nodeId, allWorks, projectStart) {
    let best = null;
    for (const w of allWorks) {
        if (w.isDummy || w.to !== nodeId || !w.actualEnd)
            continue;
        const d = dateToDay(w.actualEnd, projectStart);
        best = best === null ? d : Math.max(best, d);
    }
    return best;
}
/** 本箭线起点事件上，全部前置实工作（含汇合短支）的实际完成时刻之最大值 */
function getPredecessorActualEndDay(fromNode, allWorks, projectStart, forkMergePairs = []) {
    if (fromNode === 1)
        return 0;
    let predEnd = actualEndAtNode(fromNode, allWorks, projectStart);
    for (const { branchNode, mergeNode } of forkMergePairs) {
        if (mergeNode !== fromNode)
            continue;
        const branch = actualEndAtNode(branchNode, allWorks, projectStart);
        if (branch != null) {
            predEnd = predEnd === null ? branch : Math.max(predEnd, branch);
        }
    }
    return predEnd;
}
/**
 * 开工偏差 = 本工作实际开工 − 前置实际完成（max 各前置 actualEnd；无前置实完成则不计）。
 * 汇合释放、FF 等待不计入开工偏差。
 */
function computeStartDeviationFromPredecessor(work, allWorks, projectStart, forkMergePairs) {
    if (work.isDummy || !work.actualStart) {
        return { startDeviationDays: 0, predActualEndDay: null };
    }
    const asDay = dateToDay(work.actualStart, projectStart);
    let predActualEnd = null;
    if (Array.isArray(work.predecessorConstraints) && work.predecessorConstraints.length > 0) {
        const byTaskId = new Map(allWorks.filter((item) => item.taskId).map((item) => [item.taskId, item]));
        for (const constraint of work.predecessorConstraints) {
            const predecessor = byTaskId.get(constraint.taskId);
            if (!predecessor)
                continue;
            // FF/SF 只约束本工作完成，不能把本工作实际开工晚归因于前置关系。
            if (relationUsesSuccessorFinish(constraint.relationType))
                continue;
            const predecessorDate = relationUsesPredecessorStart(constraint.relationType)
                ? predecessor.actualStart
                : predecessor.actualEnd;
            if (!predecessorDate)
                continue;
            const releaseDay = dateToDay(predecessorDate, projectStart) + (constraint.lagDays ?? 0);
            predActualEnd = predActualEnd === null ? releaseDay : Math.max(predActualEnd, releaseDay);
        }
    }
    else {
        predActualEnd = getPredecessorActualEndDay(work.from, allWorks, projectStart, forkMergePairs);
    }
    if (predActualEnd == null) {
        return { startDeviationDays: 0, predActualEndDay: null };
    }
    return {
        startDeviationDays: Math.max(asDay - predActualEnd, 0),
        predActualEndDay: predActualEnd,
    };
}
function resolvePropagatedWork(pw, allWorks, statusDate, projectStart, nodeEventDays, forkMergePairs) {
    const T = dateToDay(statusDate, projectStart);
    const work = pw.work;
    const asDay = work.actualStart ? dateToDay(work.actualStart, projectStart) : null;
    const aeDay = work.actualEnd ? dateToDay(work.actualEnd, projectStart) : null;
    const mergeEventDay = nodeEventDays[work.from] ?? pw.predecessorEndDay;
    let startDeviationDays = 0;
    let predActualEndDay = mergeEventDay;
    if (!work.isDummy && work.actualStart) {
        const dev = computeStartDeviationFromPredecessor(work, allWorks, projectStart, forkMergePairs);
        startDeviationDays = dev.startDeviationDays;
        if (dev.predActualEndDay != null) {
            predActualEndDay = dev.predActualEndDay;
        }
    }
    const scheduleLeadFloatDays = work.isDummy
        ? 0
        : Math.max(0, pw.forecastStartDay - mergeEventDay);
    const isCompleted = aeDay !== null && aeDay <= T;
    const startGapDays = startDeviationDays;
    const gapStartDay = startGapDays > 0 ? predActualEndDay : 0;
    const gapEndDay = startGapDays > 0 ? (asDay ?? pw.forecastStartDay) : 0;
    let segments;
    if (startGapDays > 0) {
        segments = [
            {
                startDay: gapStartDay,
                endDay: gapEndDay,
                kind: "gap",
            },
        ];
    }
    else {
        segments = [];
    }
    if (aeDay !== null && aeDay <= T) {
        segments.push({
            startDay: pw.forecastStartDay,
            endDay: aeDay,
            kind: "actual",
        });
    }
    else if (asDay !== null && asDay <= T) {
        segments.push({ startDay: pw.forecastStartDay, endDay: T, kind: "actual" }, { startDay: T, endDay: pw.forecastEndDay, kind: "planned" });
    }
    else {
        segments.push({
            startDay: pw.forecastStartDay,
            endDay: pw.forecastEndDay,
            kind: "planned",
        });
    }
    let actualStartDay;
    let actualEndDay;
    if (work.isDummy) {
        actualStartDay = pw.forecastStartDay;
        actualEndDay = pw.forecastStartDay + Math.max(pw.freeFloat, 0);
    }
    else if (asDay !== null && aeDay !== null && aeDay <= T) {
        actualStartDay = asDay;
        actualEndDay = aeDay;
    }
    else if (asDay !== null && asDay <= T) {
        actualStartDay = asDay;
        actualEndDay = aeDay ?? pw.forecastEndDay;
    }
    else {
        actualStartDay = pw.forecastStartDay;
        actualEndDay = pw.forecastEndDay;
    }
    const plannedDuration = work.isDummy
        ? pw.plannedFreeFloat
        : pw.plannedEndDay - pw.plannedStartDay;
    const actualDuration = work.isDummy ? pw.freeFloat : actualEndDay - actualStartDay;
    /** 工期偏差：仅已完成工作（实际工期 − 计划工期） */
    const durationDeviationDays = work.isDummy
        ? pw.freeFloat - pw.plannedFreeFloat
        : isCompleted
            ? actualDuration - plannedDuration
            : 0;
    return {
        ...work,
        displayStartDay: actualStartDay,
        displayEndDay: actualEndDay,
        segments,
        actualLine: { startDay: actualStartDay, endDay: actualEndDay, kind: "actual" },
        plannedLine: {
            startDay: pw.plannedStartDay,
            endDay: pw.plannedEndDay,
            kind: "planned",
        },
        freeFloat: pw.freeFloat,
        plannedFreeFloat: pw.plannedFreeFloat,
        forecastStartDay: pw.forecastStartDay,
        forecastEndDay: pw.forecastEndDay,
        endDeviationDays: pw.forecastEndDay - pw.plannedEndDay,
        plannedDurationDays: plannedDuration,
        actualDurationDays: actualDuration,
        durationDeviationDays,
        startDeviationDays: work.isDummy ? 0 : startDeviationDays,
        predecessorEndDay: work.isDummy ? pw.predecessorEndDay : predActualEndDay,
        startGapDays,
        scheduleLeadFloatDays,
    };
}
/** 仅用实箭线的计划结束时刻正推节点计划时刻（生成 FF 虚线前） */
export function computeNodePlannedDaysFromRealWorks(works, projectStart = PROJECT_START) {
    const nodePlanned = { 1: 0 };
    const realWorks = works
        .filter((w) => !w.isDummy)
        .sort((a, b) => a.to - b.to || a.from - b.from);
    for (const work of realWorks) {
        const plannedEndDay = dateToDay(work.plannedEnd, projectStart);
        nodePlanned[work.to] = Math.max(nodePlanned[work.to] ?? 0, plannedEndDay);
    }
    return nodePlanned;
}
/**
 * 不预置演示虚线：实箭线计划时刻已知后，对计划 FF > 0 的分叉–汇合对补 FF 虚箭线。
 */
export function appendPlanFreeFloatDummies(realWorks, pairs, projectStart = PROJECT_START) {
    return syncFreeFloatDummyWorks(realWorks, pairs, {}, projectStart);
}
export function computePairFreeFloat(branchNode, mergeNode, nodeForecast, nodePlanned) {
    const branchPlanned = nodePlanned[branchNode] ?? 0;
    const mergePlanned = nodePlanned[mergeNode] ?? 0;
    const branchForecast = nodeForecast[branchNode] ?? branchPlanned;
    const mergeForecast = nodeForecast[mergeNode] ?? mergePlanned;
    /** 预测 FF = 汇合事件时刻 − 短分支完成时刻（与计划偏差分解等价，但语义直接） */
    return Math.max(mergeForecast - branchForecast, 0);
}
export function computePairPlannedFreeFloat(branchNode, mergeNode, nodePlanned) {
    const branchPlanned = nodePlanned[branchNode] ?? 0;
    const mergePlanned = nodePlanned[mergeNode] ?? 0;
    return Math.max(mergePlanned - branchPlanned, 0);
}
function dummyEdgeForPair(pair, nodePlanned, projectStart) {
    const branchDay = (pair.branchPlannedAnchorDay ?? nodePlanned[pair.branchNode] ?? 0)
        + (pair.branchLagDays ?? 0);
    const plannedFreeFloatDays = pair.plannedFreeFloatDays
        ?? computePairPlannedFreeFloat(pair.branchNode, pair.mergeNode, nodePlanned);
    return {
        from: pair.branchNode,
        to: pair.mergeNode,
        duration: 0,
        label: "",
        critical: false,
        isDummy: true,
        alwaysVisible: !!pair.alwaysVisible || !!pair.isCompletionLink,
        isCompletionLink: !!pair.isCompletionLink,
        branchTaskId: pair.branchTaskId,
        successorTaskId: pair.successorTaskId,
        branchLagDays: pair.branchLagDays ?? 0,
        relationType: pair.relationType ?? 'FS',
        mergePlannedAnchorDay: pair.mergePlannedAnchorDay,
        plannedFreeFloatDays,
        plannedStart: dayToDate(branchDay, projectStart),
        plannedEnd: dayToDate(branchDay + plannedFreeFloatDays, projectStart),
        actualStart: null,
        actualEnd: null,
    };
}
/** 按预测 FF 在网图中补全短分支→汇合点虚箭线（FF≤0 不画） */
export function syncFreeFloatDummyWorks(worksWithDummies, pairs, nodeForecast, projectStart = PROJECT_START) {
    const realWorks = worksWithDummies.filter((w) => !w.isDummy);
    const existingDummies = worksWithDummies.filter((w) => w.isDummy);
    const nodePlanned = computeNodePlannedDaysFromRealWorks(realWorks, projectStart);
    const edgeKey = (work) => `${work.from}-${work.to}-${work.branchTaskId ?? ''}-${work.successorTaskId ?? ''}`;
    const ffDummies = [];
    for (const pair of pairs) {
        const { branchNode, mergeNode } = pair;
        if (branchNode === mergeNode)
            continue;
        /** 先保留候选关系；最终调度会过滤计划与预测余量均为 0 的虚线。 */
        ffDummies.push(dummyEdgeForPair(pair, nodePlanned, projectStart));
    }
    const ffKeys = new Set(ffDummies.map(edgeKey));
    /** 保留与 FF 虚线不重复的其它虚线（兼容旧数据） */
    const structural = existingDummies.filter((w) => !ffKeys.has(edgeKey(w)));
    return [...realWorks, ...structural, ...ffDummies];
}
/**
 * 依据计划工期进行正、逆向计算；总时差为 0 的箭线即为最长路径上的关键工作。
 * 关键性是网络计算结果，不能作为可编辑的源数据。
 */
export function deriveCriticalWorks(works) {
    if (works.some((work) => !work.isDummy && Number.isFinite(work.totalFloatDays))) {
        return works.map((work) => ({
            ...work,
            critical: !work.isDummy && work.totalFloatDays === 0,
        }));
    }
    const criticalDuration = (work) => work.isDummy ? 0 : diffDays(work.plannedStart, work.plannedEnd);
    const nodeIds = [...new Set(works.flatMap((work) => [work.from, work.to]))].sort((a, b) => a - b);
    const outgoing = new Map();
    const incoming = new Map();
    for (const work of works) {
        const out = outgoing.get(work.from) ?? [];
        out.push(work);
        outgoing.set(work.from, out);
        const inc = incoming.get(work.to) ?? [];
        inc.push(work);
        incoming.set(work.to, inc);
    }
    const earliest = {};
    for (const nodeId of nodeIds) {
        const predecessors = incoming.get(nodeId) ?? [];
        earliest[nodeId] = predecessors.length === 0
            ? 0
            : Math.max(...predecessors.map((work) => (earliest[work.from] ?? 0) + criticalDuration(work)));
    }
    const endNode = nodeIds.at(-1) ?? 1;
    const latest = { [endNode]: earliest[endNode] ?? 0 };
    for (const nodeId of [...nodeIds].reverse()) {
        if (nodeId === endNode)
            continue;
        const successors = outgoing.get(nodeId) ?? [];
        latest[nodeId] = successors.length === 0
            ? latest[endNode]
            : Math.min(...successors.map((work) => (latest[work.to] ?? latest[endNode]) - criticalDuration(work)));
    }
    return works.map((work) => {
        const duration = criticalDuration(work);
        const totalFloat = (latest[work.to] ?? 0) - (earliest[work.from] ?? 0) - duration;
        return { ...work, critical: totalFloat === 0 };
    });
}
function realWorkDuration(pw, statusDate, projectStart) {
    const T = dateToDay(statusDate, projectStart);
    const work = pw.work;
    const asDay = work.actualStart ? dateToDay(work.actualStart, projectStart) : null;
    const aeDay = work.actualEnd ? dateToDay(work.actualEnd, projectStart) : null;
    if (aeDay !== null && asDay !== null && aeDay <= T) {
        return Math.max(aeDay - asDay, 0);
    }
    if (asDay !== null && asDay <= T && (aeDay === null || aeDay > T)) {
        return Math.max(pw.forecastEndDay - pw.forecastStartDay, 0);
    }
    return Math.max(pw.plannedEndDay - pw.plannedStartDay, 0);
}
function completionNodeFromForecast(nodeForecast) {
    let bestId = 1;
    let bestT = nodeForecast[1] ?? 0;
    for (const [id, t] of Object.entries(nodeForecast)) {
        const nid = Number(id);
        if (t > bestT || (t === bestT && nid > bestId)) {
            bestT = t;
            bestId = nid;
        }
    }
    return bestId;
}
function scheduleWorkKey(work) {
    if (work.taskId)
        return `task-${work.taskId}`;
    return `dummy-${work.from}-${work.to}-${work.branchTaskId ?? ''}-${work.successorTaskId ?? ''}`;
}
/**
 * 从竣工节点回溯：实箭线 + 驱动汇合的 FF 虚线。
 */
function criticalKeysByDrivingBacktrack(propagated, nodeTimes, endNode, statusDate, projectStart) {
    const incoming = new Map();
    for (const pw of propagated) {
        const list = incoming.get(pw.work.to) ?? [];
        list.push(pw);
        incoming.set(pw.work.to, list);
    }
    const criticalKeys = new Set();
    let current = endNode;
    const seenNodes = new Set();
    while (current > 1 && !seenNodes.has(current)) {
        seenNodes.add(current);
        const targetTime = nodeTimes[current] ?? 0;
        const preds = incoming.get(current) ?? [];
        if (preds.length === 0)
            break;
        const driving = preds
            .slice()
            .sort((a, b) => {
            const aEnd = a.forecastEndDay;
            const bEnd = b.forecastEndDay;
            const aOnTime = aEnd === targetTime ? 1 : 0;
            const bOnTime = bEnd === targetTime ? 1 : 0;
            if (bOnTime !== aOnTime)
                return bOnTime - aOnTime;
            if (a.work.isDummy !== b.work.isDummy) {
                return a.work.isDummy ? 1 : -1;
            }
            if (!a.work.isDummy && !b.work.isDummy) {
                return (realWorkDuration(b, statusDate, projectStart) -
                    realWorkDuration(a, statusDate, projectStart));
            }
            return bEnd - aEnd;
        })[0];
        if (driving.forecastEndDay !== targetTime && !driving.work.isDummy) {
            const alt = preds.find((p) => p.forecastEndDay === targetTime);
            if (alt) {
                criticalKeys.add(scheduleWorkKey(alt.work));
                current = alt.work.from;
                continue;
            }
        }
        const key = scheduleWorkKey(driving.work);
        criticalKeys.add(key);
        current = driving.work.from;
    }
    return criticalKeys;
}
/**
 * 依据预测时刻判定关键工作与节点（实箭线 + 驱动汇合的虚箭线）。
 */
export function deriveForecastCriticalFromPropagated(propagated, nodeForecast, statusDate = STATUS_DATE, projectStart = PROJECT_START) {
    const workCritical = new Map();
    const nodeCritical = {};
    if (propagated.length === 0) {
        return { workCritical, nodeCritical: {} };
    }
    const nodeTimes = { 1: 0, ...nodeForecast };
    nodeTimes[1] = 0;
    const endNode = completionNodeFromForecast(nodeTimes);
    const criticalKeys = criticalKeysByDrivingBacktrack(propagated, nodeTimes, endNode, statusDate, projectStart);
    for (const pw of propagated) {
        const key = scheduleWorkKey(pw.work);
        workCritical.set(key, criticalKeys.has(key));
    }
    for (const pw of propagated) {
        if (!criticalKeys.has(scheduleWorkKey(pw.work)))
            continue;
        nodeCritical[pw.work.from] = true;
        nodeCritical[pw.work.to] = true;
    }
    return { workCritical, nodeCritical };
}
/** 构建整图调度：含偏差传导、动态 FF、节点展示时刻 */
export function buildDiagramSchedule(works, statusDate = STATUS_DATE, projectStart = PROJECT_START, forkMergePairs = []) {
    let allWorks = works;
    if (forkMergePairs.length > 0) {
        for (let round = 0; round < 6; round++) {
            const trial = propagateSchedule(allWorks, statusDate, projectStart);
            const synced = syncFreeFloatDummyWorks(allWorks, forkMergePairs, trial.nodeForecast, projectStart);
            const dummyKey = (w) => `${w.from}-${w.to}-${w.branchTaskId ?? ''}-${w.successorTaskId ?? ''}`;
            const prevKeys = allWorks.filter((w) => w.isDummy).map(dummyKey).sort().join("|");
            const nextKeys = synced.filter((w) => w.isDummy).map(dummyKey).sort().join("|");
            allWorks = synced;
            if (prevKeys === nextKeys)
                break;
        }
    }
    const { propagated, nodeForecast } = propagateSchedule(allWorks, statusDate, projectStart);
    const { workCritical, nodeCritical } = deriveForecastCriticalFromPropagated(propagated, nodeForecast, statusDate, projectStart);
    // 保持与原始 works 相同顺序，便于悬停索引稳定
    const pwByKey = new Map(propagated.map((pw) => [scheduleWorkKey(pw.work), pw]));
    const orderedPropagated = allWorks.flatMap((w) => {
        const pw = pwByKey.get(scheduleWorkKey(w));
        return pw ? [pw] : [];
    });
    let resolvedWorks = orderedPropagated.map((pw) => {
        const rw = resolvePropagatedWork(pw, allWorks, statusDate, projectStart, nodeForecast, forkMergePairs);
        const key = scheduleWorkKey(rw);
        return { ...rw, critical: workCritical.get(key) ?? false };
    });
    resolvedWorks = resolvedWorks.filter((w) => !w.isDummy || w.alwaysVisible || w.freeFloat > 0 || w.plannedFreeFloat > 0);
    const nodePlannedDays = computeNodePlannedDaysFromRealWorks(allWorks.filter((w) => !w.isDummy), projectStart);
    for (const work of allWorks) {
        if (!work.isCompletionLink)
            continue;
        nodePlannedDays[work.to] = Math.max(nodePlannedDays[work.to] ?? 0, work.mergePlannedAnchorDay ?? 0);
    }
    /** 圆点时刻：任务终点 = 实/预测完成；汇合点可被 FF 抬高 */
    const nodeDisplayDays = { 1: 0 };
    for (const rw of resolvedWorks) {
        if (rw.isDummy || !rw.label)
            continue;
        nodeDisplayDays[rw.to] = rw.actualLine.endDay;
    }
    for (const w of allWorks) {
        if (w.isDummy || !w.label)
            continue;
        if (nodeDisplayDays[w.to] == null) {
            nodeDisplayDays[w.to] = dateToDay(w.plannedEnd, projectStart);
        }
    }
    const mergeNodes = new Set(forkMergePairs.map((p) => p.mergeNode));
    for (const mergeId of mergeNodes) {
        const pairTargetDay = Math.max(0, ...forkMergePairs
            .filter((pair) => pair.mergeNode === mergeId)
            .map((pair) => pair.mergePlannedAnchorDay ?? 0));
        nodeDisplayDays[mergeId] = Math.max(nodeDisplayDays[mergeId] ?? 0, nodeForecast[mergeId] ?? 0, pairTargetDay);
    }
    for (const rw of resolvedWorks) {
        if (rw.isDummy)
            continue;
        if (nodeDisplayDays[rw.from] == null) {
            nodeDisplayDays[rw.from] = nodeForecast[rw.from] ?? rw.forecastStartDay;
        }
        if (nodeDisplayDays[rw.to] == null) {
            nodeDisplayDays[rw.to] = nodeForecast[rw.to] ?? rw.forecastEndDay;
        }
    }
    const completionNodeIds = [1, ...new Set(allWorks.flatMap((w) => [w.from, w.to]))].sort((a, b) => a - b);
    for (const rw of resolvedWorks) {
        if (rw.isDummy)
            continue;
        const eventDay = nodeDisplayDays[rw.from] ?? rw.forecastStartDay;
        rw.scheduleLeadFloatDays = Math.max(0, rw.forecastStartDay - eventDay);
    }
    const incomingByNode = new Map();
    for (const rw of resolvedWorks) {
        if (rw.isDummy)
            continue;
        const list = incomingByNode.get(rw.to) ?? [];
        list.push(rw);
        incomingByNode.set(rw.to, list);
    }
    for (const rw of resolvedWorks) {
        if (!rw.isDummy || rw.durationDeviationDays === 0)
            continue;
        rw.deviationSources = computeFreeFloatDeviationSources(rw, nodeDisplayDays, nodePlannedDays, incomingByNode);
    }
    const nodeScheduleInfo = computeNodeScheduleInfo(allWorks.filter((w) => !w.isDummy), nodeDisplayDays, nodePlannedDays, resolvedWorks, statusDate, projectStart);
    return {
        resolvedWorks,
        nodeDisplayDays,
        nodePlannedDays,
        nodeScheduleInfo,
        nodeCritical,
        nodeRows: computeNodeRowsFromWorks(allWorks),
        finalNodeId: computeFinalNodeId(allWorks),
        completionNodeIds,
    };
}
/** @deprecated 使用 buildDiagramSchedule */
export function resolveWork(work, statusDate = STATUS_DATE, projectStart = PROJECT_START) {
    const { resolvedWorks } = buildDiagramSchedule([work], statusDate, projectStart);
    return resolvedWorks[0];
}
/** @deprecated 使用 buildDiagramSchedule */
export function computeNodeDisplayDays(works, statusDate = STATUS_DATE, projectStart = PROJECT_START) {
    return buildDiagramSchedule(works, statusDate, projectStart).nodeDisplayDays;
}
export function computeNodeScheduleInfo(works, nodeDisplayDays, nodePlannedDays, resolvedWorks = [], statusDate = STATUS_DATE, projectStart = PROJECT_START) {
    const T = dateToDay(statusDate, projectStart);
    const result = {};
    const nodeIds = new Set();
    const workCompletedAtStatus = (w) => {
        if (!w.actualEnd)
            return false;
        return dateToDay(w.actualEnd, projectStart) <= T;
    };
    const workInProgressAtStatus = (w) => {
        if (!w.actualStart || dateToDay(w.actualStart, projectStart) > T)
            return false;
        return !w.actualEnd || dateToDay(w.actualEnd, projectStart) > T;
    };
    works.forEach((w) => {
        nodeIds.add(w.from);
        nodeIds.add(w.to);
    });
    const incomingByNode = new Map();
    for (const rw of resolvedWorks) {
        if (rw.isDummy)
            continue;
        const list = incomingByNode.get(rw.to) ?? [];
        list.push(rw);
        incomingByNode.set(rw.to, list);
    }
    const sortedIds = [...nodeIds].sort((a, b) => a - b);
    for (const nodeId of sortedIds) {
        const plannedDay = nodePlannedDays[nodeId] ?? 0;
        const forecastDay = nodeDisplayDays[nodeId] ?? 0;
        const plannedDate = dayToDate(plannedDay, projectStart);
        const forecastDate = dayToDate(forecastDay, projectStart);
        const displayDate = forecastDate;
        const deviationDays = forecastDay - plannedDay;
        if (nodeId === 1) {
            result[1] = {
                nodeId: 1,
                plannedDate: projectStart,
                actualDate: projectStart,
                forecastDate: projectStart,
                actualStatus: "completed",
                displayDate: projectStart,
                plannedDay: 0,
                forecastDay: 0,
                deviationDays: 0,
                deviationSources: [],
            };
            continue;
        }
        const incoming = works.filter((w) => w.to === nodeId);
        if (incoming.length === 0)
            continue;
        const allCompletedAtStatus = incoming.every(workCompletedAtStatus);
        const anyInProgress = incoming.some(workInProgressAtStatus);
        let actualDate = null;
        let actualStatus = "not_started";
        if (allCompletedAtStatus) {
            actualDate = incoming.reduce((max, w) => (w.actualEnd > max ? w.actualEnd : max), incoming[0].actualEnd);
            actualStatus = "completed";
        }
        else if (anyInProgress) {
            actualStatus = "in_progress";
            const completed = incoming
                .filter(workCompletedAtStatus)
                .map((w) => w.actualEnd);
            if (completed.length > 0) {
                actualDate = completed.reduce((a, b) => (a > b ? a : b));
            }
        }
        result[nodeId] = {
            nodeId,
            plannedDate,
            actualDate,
            forecastDate,
            actualStatus,
            displayDate,
            plannedDay,
            forecastDay,
            deviationDays,
            deviationSources: [],
        };
    }
    for (const nodeId of sortedIds) {
        if (nodeId === 1)
            continue;
        const info = result[nodeId];
        if (!info || info.deviationDays === 0)
            continue;
        info.deviationSources = computeNodeDeviationSources(info, incomingByNode);
    }
    return result;
}
function getWorkDurationDeviation(w) {
    return w.durationDeviationDays;
}
function getWorkStartDeviation(w) {
    return w.startDeviationDays;
}
function hasWorkDeviation(w) {
    return getWorkStartDeviation(w) > 0 || getWorkDurationDeviation(w) !== 0;
}
function collectWorkDeviationSources(w) {
    if (w.isDummy)
        return [];
    const label = w.label || `工作 ${w.from}→${w.to}`;
    const sources = [];
    const startDev = getWorkStartDeviation(w);
    const durDev = getWorkDurationDeviation(w);
    if (startDev > 0) {
        sources.push({
            label,
            deviationDays: startDev,
            detail: `开工偏差${formatDeviationDays(startDev)}`,
        });
    }
    if (durDev !== 0) {
        sources.push({
            label,
            deviationDays: durDev,
            detail: `工期偏差${formatDeviationDays(durDev)}`,
        });
    }
    return sources;
}
function pickDrivingWork(incoming, nodeForecastDay) {
    if (incoming.length === 0)
        return null;
    const matching = incoming.filter((w) => w.forecastEndDay === nodeForecastDay);
    const pool = matching.length > 0 ? matching : incoming;
    return pool.reduce((best, w) => {
        if (!best)
            return w;
        if (w.critical && !best.critical)
            return w;
        if (w.forecastEndDay > best.forecastEndDay)
            return w;
        return best;
    }, null);
}
/** 沿决定该节点时刻的驱动线路，回溯至起点 */
function traceDrivingPath(nodeId, forecastDay, incomingByNode) {
    const path = [];
    let currentNode = nodeId;
    let currentForecast = forecastDay;
    while (currentNode > 1) {
        const incoming = incomingByNode.get(currentNode) ?? [];
        const driver = pickDrivingWork(incoming, currentForecast);
        if (!driver)
            break;
        path.unshift(driver);
        currentNode = driver.from;
        currentForecast = driver.forecastStartDay;
    }
    return path;
}
function computeNodeDeviationSources(info, incomingByNode) {
    const path = traceDrivingPath(info.nodeId, info.forecastDay, incomingByNode);
    const sources = path.flatMap((w) => collectWorkDeviationSources(w));
    if (sources.length === 0 && info.deviationDays !== 0) {
        sources.push({
            label: `节点 ${info.nodeId}`,
            deviationDays: info.deviationDays,
            detail: "驱动线路上各工作开工与工期均按计划，偏差来自线路外汇合",
        });
    }
    return sources;
}
/** 回溯非关键分支 / 汇合侧驱动线路，解释自由时差偏差来源 */
function computeFreeFloatDeviationSources(dummy, nodeDisplayDays, nodePlannedDays, incomingByNode) {
    const ffDev = dummy.durationDeviationDays;
    if (ffDev === 0)
        return [];
    const branchNode = dummy.from;
    const mergeNode = dummy.to;
    const branchForecast = nodeDisplayDays[branchNode] ?? 0;
    const mergeForecast = nodeDisplayDays[mergeNode] ?? 0;
    const branchPath = traceDrivingPath(branchNode, branchForecast, incomingByNode);
    const mergePath = traceDrivingPath(mergeNode, mergeForecast, incomingByNode);
    const sources = [];
    const seen = new Set();
    const pushWorkSources = (w) => {
        const key = `${w.from}-${w.to}`;
        if (seen.has(key))
            return;
        const workSources = collectWorkDeviationSources(w);
        if (workSources.length === 0)
            return;
        seen.add(key);
        sources.push(...workSources);
    };
    // 压缩 FF：非关键分支上的开工/工期偏差
    if (ffDev < 0) {
        const branchDev = branchForecast - (nodePlannedDays[branchNode] ?? 0);
        const mergeDev = mergeForecast - (nodePlannedDays[mergeNode] ?? 0);
        const mergeWorkKeys = new Set(mergePath.map((w) => `${w.from}-${w.to}`));
        const commonWorks = branchPath.filter((w) => mergeWorkKeys.has(`${w.from}-${w.to}`));
        /** 两条路径共同部分的末节点；共同偏差在 FF 比较中应抵消。 */
        const forkNode = commonWorks.at(-1)?.to ?? 1;
        const forkDev = (nodeDisplayDays[forkNode] ?? 0)
            - (nodePlannedDays[forkNode] ?? 0);
        const branchRelativeDev = branchDev - forkDev;
        const mergeRelativeDev = mergeDev - forkDev;
        sources.push({
            label: `分支路径 ${forkNode}→${branchNode}`,
            deviationDays: -branchRelativeDev,
            detail: `分叉后较计划${formatDeviationDays(branchRelativeDev)}，压缩自由时差`,
        }, {
            label: `汇合路径 ${forkNode}→${mergeNode}`,
            deviationDays: mergeRelativeDev,
            detail: `分叉后较计划${formatDeviationDays(mergeRelativeDev)}，抵消部分压缩`,
        }, {
            label: "自由时差计算",
            deviationDays: ffDev,
            detail: `${dummy.plannedFreeFloat}天 + ${formatDeviationDays(mergeRelativeDev)} - ${formatDeviationDays(branchRelativeDev)} = ${dummy.freeFloat}天`,
        });
        for (const w of branchPath) {
            if (w.critical)
                continue;
            if (hasWorkDeviation(w))
                pushWorkSources(w);
        }
    }
    // 延长 FF：关键汇合线路上的开工/工期偏差
    if (ffDev > 0) {
        for (const w of mergePath) {
            if (w.critical && hasWorkDeviation(w))
                pushWorkSources(w);
        }
    }
    // 未匹配到具体来源时，放宽为两侧所有有偏差工作
    if (sources.length === 0) {
        for (const w of branchPath) {
            if (!w.critical)
                pushWorkSources(w);
        }
        for (const w of mergePath) {
            if (w.critical)
                pushWorkSources(w);
        }
    }
    if (sources.length === 0) {
        const branchDev = branchForecast - (nodePlannedDays[branchNode] ?? 0);
        const mergeDev = mergeForecast - (nodePlannedDays[mergeNode] ?? 0);
        sources.push({
            label: `节点 ${branchNode} / ${mergeNode}`,
            deviationDays: ffDev,
            detail: `分支${formatDeviationDays(branchDev)}，汇合${formatDeviationDays(mergeDev)}`,
        });
    }
    return sources;
}
export function formatDeviationDays(days) {
    if (days === 0)
        return "0天";
    return days > 0 ? `+${days}天` : `${days}天`;
}
/** 图上紧凑标注 */
export function formatDeviationCompact(days) {
    if (days === 0)
        return "0d";
    return days > 0 ? `+${days}d` : `${days}d`;
}
export function computeProjectSpan(displayDays, works, plannedDays) {
    const maxWork = Math.max(...works.map((w) => Math.max(w.displayEndDay, w.plannedLine.endDay, w.actualLine.endDay)), 0);
    const maxNode = Math.max(...Object.values(displayDays), 0);
    const maxPlannedNode = plannedDays ? Math.max(...Object.values(plannedDays), 0) : 0;
    return Math.max(maxWork, maxNode, maxPlannedNode, 1);
}
export function getDayTickInterval(pxPerDay) {
    const candidates = [1, 2, 5, 7, 14, 30];
    const minLabelPx = 34;
    for (const n of candidates) {
        if (n * pxPerDay >= minLabelPx)
            return n;
    }
    return 30;
}
export function generateTimelineMarkers(projectStart, totalDays, pxPerDay) {
    const months = [];
    const days = [];
    const interval = getDayTickInterval(pxPerDay);
    const start = parseDate(projectStart);
    const end = parseDate(dayToDate(totalDays, projectStart));
    const cur = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cur <= end) {
        const day = dateToDay(formatDate(cur), projectStart);
        if (day >= 0) {
            months.push({
                day,
                label: `${cur.getFullYear()}.${String(cur.getMonth() + 1).padStart(2, "0")}`,
                kind: "month",
            });
        }
        cur.setMonth(cur.getMonth() + 1);
    }
    for (let d = 0; d <= totalDays; d += interval) {
        const date = parseDate(dayToDate(d, projectStart));
        const label = `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        days.push({ day: d, label, kind: "day" });
    }
    return { months, days };
}
/** @deprecated 使用 generateTimelineMarkers */
export function generateMonthMarkers(projectStart, totalDays) {
    return generateTimelineMarkers(projectStart, totalDays, 4.67).months.map((m) => ({
        label: m.label,
        day: m.day,
    }));
}
export function dayToX(day, pxPerDay, padding = 80) {
    return padding + day * pxPerDay;
}
/** 供页头展示 */
export function getProjectSummary(works, statusDate = STATUS_DATE, projectStart = PROJECT_START, forkMergePairs = []) {
    const { resolvedWorks, nodeDisplayDays, nodePlannedDays } = buildDiagramSchedule(works, statusDate, projectStart, forkMergePairs);
    const totalDays = computeProjectSpan(nodeDisplayDays, resolvedWorks, nodePlannedDays);
    const endDate = dayToDate(totalDays, projectStart);
    return { projectStart, endDate, totalDays, statusDate };
}
