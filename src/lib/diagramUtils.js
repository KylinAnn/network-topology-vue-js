import { dayToDate, dayToX, PROJECT_START, } from '@/lib/schedule';
const MAIN_ROW = 220;
export const NODE_R = 10;
export const TIMELINE_BOTTOM = 68;
/** 箭线/虚线/波浪线下方标注的统一垂直偏移（基线） */
export const EDGE_LABEL_BELOW = 12;
export const DEFAULT_FONT_SCALE = 1;
export const FONT_SCALE_MIN = 0.75;
export const FONT_SCALE_MAX = 1.5;
export const FONT_SCALE_STEP = 0.1;
export function scaledFontSize(base, fontScale) {
    return Math.round(base * fontScale * 10) / 10;
}
export function wavyPath(x1, y1, length) {
    if (length <= 0)
        return `M ${x1} ${y1}`;
    const isShort = length < 12;
    const freq = isShort ? 2.5 : 5;
    const amp = isShort ? 1.5 : 3;
    const steps = Math.max(Math.floor(length / freq), isShort ? 2 : 4);
    const sx = length / steps;
    let d = `M ${x1} ${y1}`;
    for (let i = 1; i <= steps; i++) {
        const cx = x1 + sx * (i - 0.5);
        const cy = y1 + amp * (i % 2 === 0 ? 1 : -1);
        d += ` Q ${cx} ${cy} ${x1 + sx * i} ${y1}`;
    }
    return d;
}
export function rightAnglePath(fromX, fromY, toX, toY, direction) {
    if (direction === 'down-first') {
        return `M ${fromX} ${fromY} L ${fromX} ${toY} L ${toX} ${toY}`;
    }
    return `M ${fromX} ${fromY} L ${toX} ${fromY} L ${toX} ${toY}`;
}
/** 前置任务完成节点 → 本任务实际开工（开工偏差，橙色虚线） */
export function startDeviationConnectorPath(predCompletionDay, actualStartDay, taskLaneY, r, pxPerDay, predNodeY) {
    const xFrom = dayToX(predCompletionDay, pxPerDay) + r;
    const xTo = dayToX(actualStartDay, pxPerDay) + r;
    const py = predNodeY ?? taskLaneY;
    if (Math.abs(py - taskLaneY) >= 10) {
        return `M ${xFrom} ${py} L ${xFrom} ${taskLaneY} L ${xTo} ${taskLaneY}`;
    }
    if (xTo - xFrom < 2)
        return '';
    return `M ${xFrom} ${taskLaneY} L ${xTo} ${taskLaneY}`;
}
/** @deprecated 使用 startDeviationConnectorPath */
export function gapConnectorPath(predDay, startDay, y1, y2, r, pxPerDay, 
/** 起点事件节点计划/展示时刻：虚线从该节点右缘之后起画，避免穿过节点圆 */
fromNodeDay) {
    let xFrom = dayToX(predDay, pxPerDay) + r;
    const xStart = dayToX(startDay, pxPerDay) + r;
    if (fromNodeDay != null) {
        const nodeEdge = dayToX(fromNodeDay, pxPerDay) + r;
        if (nodeEdge <= xStart) {
            xFrom = Math.max(xFrom, nodeEdge);
        }
    }
    if (xStart - xFrom < 2)
        return '';
    if (Math.abs(y1 - y2) < 10)
        return `M ${xFrom} ${y1} L ${xStart} ${y1}`;
    return `M ${xFrom} ${y1} L ${xStart} ${y1}`;
}
/** 实工作完成时刻 → 终点节点事件时刻（汇合释放尾段，接在实线末端） */
export function mergeTailConnectorPath(bodyEndDay, eventDay, y, r, pxPerDay) {
    const xFrom = dayToX(bodyEndDay, pxPerDay) - r;
    const xTo = dayToX(eventDay, pxPerDay) - r;
    if (xTo - xFrom < 2)
        return '';
    return `M ${xFrom} ${y} L ${xTo} ${y}`;
}
export function gapLabelPosition(predDay, startDay, y, r, pxPerDay, fromNodeCenterX) {
    const xFrom = dayToX(predDay, pxPerDay) + r;
    const xStart = dayToX(startDay, pxPerDay) + r;
    const gapPx = xStart - xFrom;
    let midX = (xFrom + xStart) / 2;
    if (fromNodeCenterX != null && gapPx > 0) {
        const minDist = NODE_R + 14;
        if (Math.abs(midX - fromNodeCenterX) < minDist) {
            midX = Math.min(fromNodeCenterX + minDist, xStart - 8, xFrom + gapPx * 0.72);
            midX = Math.max(midX, xFrom + 8);
        }
    }
    /** 短段或贴近节点：标在连线上方，避免与节点圆/编号重叠 */
    if (gapPx < NODE_R * 7) {
        return { x: midX, y: y - NODE_R - 10 };
    }
    return { x: midX, y: y + NODE_R + EDGE_LABEL_BELOW + 2 };
}
/** 汇合事件 → 本工作预测开工 之间的等待（自由时差，非开工偏差） */
export function leadFloatConnectorPath(eventDay, startDay, y, r, pxPerDay) {
    const xFrom = dayToX(eventDay, pxPerDay) + r;
    const xStart = dayToX(startDay, pxPerDay) + r;
    const gap = xStart - xFrom;
    if (gap < 2) {
        return { path: '', labelX: xFrom, labelY: y + EDGE_LABEL_BELOW };
    }
    return {
        path: wavyPath(xFrom, y, gap),
        labelX: (xFrom + xStart) / 2,
        labelY: y + EDGE_LABEL_BELOW,
    };
}
export function formatEdgeStartDeviationLabel(work) {
    if (work.startDeviationDays <= 0)
        return '';
    return `+${work.startDeviationDays}d`;
}
export function segmentPath(seg, y1, y2, r, pxPerDay) {
    const x1 = dayToX(seg.startDay, pxPerDay) + r;
    const x2 = dayToX(seg.endDay, pxPerDay) - r;
    const isHorizontal = Math.abs(y1 - y2) < 10;
    if (isHorizontal)
        return `M ${x1} ${y1} L ${x2} ${y2}`;
    if (y1 < y2)
        return rightAnglePath(x1, y1, x2, y2, 'down-first');
    return rightAnglePath(x1, y1, x2, y2, 'right-first');
}
export function segmentLabelY(seg, y1, y2) {
    const midX = dayToX((seg.startDay + seg.endDay) / 2, 1);
    if (Math.abs(y1 - y2) < 10)
        return { above: y1 - 10, below: y1 + EDGE_LABEL_BELOW, midX };
    if (y1 < y2)
        return { above: y2 - 10, below: y2 + EDGE_LABEL_BELOW, midX };
    const midY = (y1 + y2) / 2;
    return { above: midY - 10, below: midY + EDGE_LABEL_BELOW, midX };
}
export function getEdgeAnchorY(y1, y2, isFF) {
    if (Math.abs(y1 - y2) < 10)
        return y1;
    if (isFF)
        return y1;
    return y1 < y2 ? y2 : y1;
}
export function getFFPath(fromPos, toPos, r) {
    const startX = fromPos.x + r;
    const startY = fromPos.y;
    const endX = toPos.x - r;
    const endY = toPos.y;
    const gap = endX - startX;
    const isHorizontal = Math.abs(startY - endY) < 10;
    const horizD = gap > 0 ? wavyPath(startX, startY, gap) : '';
    if (isHorizontal) {
        const pathD = horizD || `M ${startX} ${startY} L ${endX} ${endY}`;
        return {
            wavyD: pathD,
            connectorD: '',
            hoverD: pathD,
            labelX: (startX + endX) / 2,
            labelY: startY + EDGE_LABEL_BELOW,
        };
    }
    if (gap <= 0) {
        const pathD = rightAnglePath(startX, startY, endX, endY, 'right-first');
        return {
            wavyD: '',
            connectorD: pathD,
            hoverD: pathD,
            labelX: toPos.x,
            labelY: (startY + endY) / 2 + EDGE_LABEL_BELOW,
        };
    }
    const connectorD = `M ${endX} ${startY} L ${endX} ${endY}`;
    const hoverD = horizD ? `${horizD} L ${endX} ${endY}` : connectorD;
    return {
        wavyD: horizD,
        connectorD,
        hoverD,
        labelX: (startX + endX) / 2,
        labelY: startY + EDGE_LABEL_BELOW,
    };
}
export function computeTooltipLayout(anchorX, anchorY, tw, th, svgWidth, svgHeight, anchorPad = 0) {
    const placeAbove = anchorY < svgHeight / 2;
    const gap = 12;
    const tx = Math.max(10, Math.min(anchorX - tw / 2, svgWidth - tw - 10));
    const minTop = TIMELINE_BOTTOM + 4;
    if (placeAbove) {
        const ty = Math.max(minTop, anchorY - anchorPad - th - gap);
        return {
            tx,
            ty,
            arrowPoints: `${anchorX - 5},${ty + th} ${anchorX + 5},${ty + th} ${anchorX},${ty + th + 6}`,
        };
    }
    const ty = Math.min(svgHeight - th - 10, anchorY + anchorPad + gap);
    return {
        tx,
        ty,
        arrowPoints: `${anchorX - 5},${ty} ${anchorX + 5},${ty} ${anchorX},${ty - 6}`,
    };
}
/** 节点悬浮窗：优先避开节点圆，空间不足时自动翻转上下 */
export function computeNodeTooltipLayout(anchorX, anchorY, tw, th, svgWidth, svgHeight, minTop = TIMELINE_BOTTOM + 4) {
    const gap = 14;
    const arrowSize = 8;
    const nodeClear = NODE_R + 8;
    const minBottom = 10;
    const need = th + gap + arrowSize;
    const spaceAbove = anchorY - nodeClear - minTop;
    const spaceBelow = svgHeight - anchorY - nodeClear - minBottom;
    const fitsAbove = spaceAbove >= need;
    const fitsBelow = spaceBelow >= need;
    let placeAbove;
    if (fitsAbove && fitsBelow) {
        // 关键路径行（偏上）优先放下方，避免挡住节点 7/9 等
        placeAbove = anchorY > 300;
    }
    else if (fitsAbove) {
        placeAbove = true;
    }
    else if (fitsBelow) {
        placeAbove = false;
    }
    else {
        placeAbove = spaceAbove >= spaceBelow;
    }
    const tx = Math.max(10, Math.min(anchorX - tw / 2, svgWidth - tw - 10));
    if (placeAbove) {
        let ty = anchorY - nodeClear - gap - th;
        ty = Math.max(minTop, ty);
        if (ty + th + arrowSize > anchorY - NODE_R && fitsBelow) {
            const tyBelow = anchorY + nodeClear + gap;
            return {
                tx,
                ty: tyBelow,
                arrowPoints: `${anchorX - 5},${tyBelow} ${anchorX + 5},${tyBelow} ${anchorX},${tyBelow - arrowSize}`,
            };
        }
        return {
            tx,
            ty,
            arrowPoints: `${anchorX - 5},${ty + th} ${anchorX + 5},${ty + th} ${anchorX},${ty + th + arrowSize}`,
        };
    }
    const ty = Math.min(svgHeight - th - minBottom, anchorY + nodeClear + gap);
    return {
        tx,
        ty,
        arrowPoints: `${anchorX - 5},${ty} ${anchorX + 5},${ty} ${anchorX},${ty - arrowSize}`,
    };
}
/** 根据节点行位置计算 SVG 高度，去掉底部多余留白 */
export function computeDiagramHeight(nodeRows, labelPad = 24, bottomPad = 8) {
    const values = Object.values(nodeRows);
    const maxY = values.length > 0 ? Math.max(...values) : MAIN_ROW;
    return Math.max(maxY + labelPad + bottomPad, TIMELINE_BOTTOM + 120);
}
export function measureTooltipHeight(rowCount, options) {
    const { rowHeight = 18, headerHeight = 36, padding = 10, sourceCount = 0, sourceHeaderHeight = 18, sourceRowHeight = 15, dividerHeight = 8, } = options ?? {};
    let h = headerHeight + rowCount * rowHeight + padding;
    if (sourceCount > 0) {
        h += dividerHeight + sourceHeaderHeight + sourceCount * sourceRowHeight;
    }
    return h;
}
export function actualTimeLabel(info) {
    if (info.actualStatus === 'completed' && info.actualDate)
        return info.actualDate;
    if (info.actualStatus === 'in_progress') {
        return info.actualDate ? `${info.actualDate}（部分完成）` : '进行中';
    }
    return '未开始';
}
export function formatPlannedRange(start, end) {
    return `${start} ---> ${end}`;
}
export function formatForecastRange(work, projectStart = PROJECT_START) {
    return formatPlannedRange(dayToDate(work.forecastStartDay, projectStart), dayToDate(work.forecastEndDay, projectStart));
}
/** 供悬浮窗在调度重算后强制刷新 */
export function buildScheduleTooltipKey(works, statusDate) {
    const body = works
        .map((w) => `${w.from}-${w.to}:${w.actualStart ?? ''}:${w.actualEnd ?? ''}:${w.forecastStartDay}-${w.forecastEndDay}:${w.startDeviationDays}:${w.durationDeviationDays}:${w.plannedDurationDays}:${w.actualDurationDays}`)
        .join('|');
    return `${statusDate}#${body}`;
}
export function formatActualRange(actualStart, actualEnd) {
    if (actualStart && actualEnd) {
        return { text: `${actualStart} ---> ${actualEnd}`, color: '#374151' };
    }
    if (actualStart) {
        return { text: `${actualStart} ---> 进行中`, color: '#d97706' };
    }
    return { text: '未开始', color: '#9ca3af' };
}
export function formatEdgeDurationLabel(work) {
    if (work.isDummy) {
        const ff = work.freeFloat;
        const dev = work.durationDeviationDays;
        if (dev === 0)
            return `${ff}d`;
        if (dev > 0)
            return `${work.plannedFreeFloat}d+${dev}d`;
        return `${work.plannedFreeFloat}d${dev}d`;
    }
    const planned = work.plannedDurationDays;
    const dev = work.durationDeviationDays;
    if (dev === 0)
        return `${planned}d`;
    if (dev > 0)
        return `${planned}d+${dev}d`;
    return `${planned}d${dev}d`;
}
