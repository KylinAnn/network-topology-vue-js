/** 关键路径 / 汇合释放点 */
const MAIN_ROW = 220;
/** 第 1 条支线（lane 1）起始纵坐标，之后每条支线 +STEP */
const PARALLEL_ROW_BASE = 320;
const PARALLEL_ROW_STEP = 50;
export function computeFinalNodeId(works) {
    let maxId = 1;
    for (const w of works) {
        maxId = Math.max(maxId, w.from, w.to);
    }
    return maxId;
}
function isRealWork(w) {
    return !w.isDummy && !!w.label;
}
function laneToY(lane) {
    if (lane === 0)
        return MAIN_ROW;
    return PARALLEL_ROW_BASE + (lane - 1) * PARALLEL_ROW_STEP;
}
function computeMainSpine(works, nodeIds, incoming) {
    const duration = (w) => (w.isDummy ? 0 : w.duration);
    const dist = new Map([[1, 0]]);
    const backtrack = new Map();
    for (const n of nodeIds) {
        if (n === 1)
            continue;
        let best = -Infinity;
        let bestFrom = 1;
        for (const w of incoming.get(n) ?? []) {
            if (!isRealWork(w))
                continue;
            const d = (dist.get(w.from) ?? -Infinity) + duration(w);
            if (d > best) {
                best = d;
                bestFrom = w.from;
            }
        }
        if (best > -Infinity) {
            dist.set(n, best);
            backtrack.set(n, bestFrom);
        }
    }
    const finalId = computeFinalNodeId(works);
    const mainSpine = new Set();
    let cur = finalId;
    mainSpine.add(cur);
    while (backtrack.has(cur)) {
        cur = backtrack.get(cur);
        mainSpine.add(cur);
    }
    mainSpine.add(1);
    return mainSpine;
}
function realOutgoing(outgoing, from) {
    return (outgoing.get(from) ?? []).filter(isRealWork).sort((a, b) => a.to - b.to);
}
/**
 * 分叉处每条支线独占一条水平线；支线内部单链共线；关键路径与汇合点在最上方主行。
 */
export function computeNodeRowsFromWorks(works) {
    const nodeIds = [...new Set(works.flatMap((w) => [w.from, w.to]))].sort((a, b) => a - b);
    if (nodeIds.length === 0)
        return { 1: MAIN_ROW };
    const incoming = new Map();
    const outgoing = new Map();
    for (const w of works) {
        const inc = incoming.get(w.to) ?? [];
        inc.push(w);
        incoming.set(w.to, inc);
        const out = outgoing.get(w.from) ?? [];
        out.push(w);
        outgoing.set(w.from, out);
    }
    const mainSpine = computeMainSpine(works, nodeIds, incoming);
    const lane = new Map();
    let nextLane = 1;
    lane.set(1, 0);
    /** 每个分叉点：为每条 outgoing 支线分配不同 lane */
    for (const from of nodeIds) {
        const outs = realOutgoing(outgoing, from);
        if (outs.length <= 1)
            continue;
        for (const w of outs) {
            if (mainSpine.has(w.to)) {
                lane.set(w.to, 0);
            }
            else if (!lane.has(w.to)) {
                lane.set(w.to, nextLane++);
            }
        }
    }
    /** 单前置实箭线：支线内部保持同一 lane */
    let changed = true;
    while (changed) {
        changed = false;
        for (const n of nodeIds) {
            if (mainSpine.has(n))
                continue;
            const realIns = (incoming.get(n) ?? []).filter(isRealWork);
            if (realIns.length !== 1)
                continue;
            const from = realIns[0].from;
            if (realOutgoing(outgoing, from).length !== 1)
                continue;
            const fromLane = lane.get(from);
            if (fromLane == null)
                continue;
            if (lane.get(n) !== fromLane) {
                lane.set(n, fromLane);
                changed = true;
            }
        }
    }
    for (const n of mainSpine)
        lane.set(n, 0);
    const rows = {};
    for (const n of nodeIds) {
        const L = lane.get(n) ?? 1;
        rows[n] = laneToY(L);
    }
    return rows;
}
export const DEFAULT_NODE_ROW = laneToY(1);
export function getNodeRowFromLayout(nodeId, nodeRows) {
    return nodeRows[nodeId] ?? DEFAULT_NODE_ROW;
}
