<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  buildDiagramSchedule,
  computeProjectSpan,
  dateToDay,
  dayToX,
  generateTimelineMarkers,
  PROJECT_START,
  STATUS_DATE} from '@/lib/schedule'
import { getNodeRowFromLayout } from '@/lib/diagramLayout'
import {
  formatEdgeDurationLabel,
  formatEdgeStartDeviationLabel,
  startDeviationConnectorPath,
  gapLabelPosition,
  getEdgeAnchorY,
  getFFPath,
  leadFloatConnectorPath,
  computeDiagramHeight,
  DEFAULT_FONT_SCALE,
  NODE_R,
  scaledFontSize,
  segmentLabelY,
  segmentPath,
  TIMELINE_BOTTOM,
  buildScheduleTooltipKey,
} from '@/lib/diagramUtils'
import WorkEdgeTooltip from './WorkEdgeTooltip.vue'
import NodeTimeTooltip from './NodeTimeTooltip.vue'

const props = defineProps({
  works: { type: Array, required: true },
  forkMergePairs: { type: Array, default: () => [] },
  pxPerDay: { type: Number, required: true },
  fontScale: { type: Number, default: DEFAULT_FONT_SCALE },
  statusDate: { type: String, default: STATUS_DATE },
  projectStart: { type: [String, Object], default: PROJECT_START },
})

const fs = (base) => scaledFontSize(base, props.fontScale)

const hoveredEdgeKey = ref(null)
const hoveredNode = ref(null)
const selectedNode = ref(null)

function workEdgeKey(work) {
  if (work.taskId) return `task-${work.taskId}`
  return `dummy-${work.from}-${work.to}-${work.branchTaskId ?? ''}-${work.successorTaskId ?? ''}`
}

const r = NODE_R
const hostRef = ref(null)
const schedule = computed(() =>
  buildDiagramSchedule(
    props.works,
    props.statusDate,
    props.projectStart,
    props.forkMergePairs,
  ),
)
const nodeRows = computed(() => schedule.value.nodeRows)
const finalNodeId = computed(() => schedule.value.finalNodeId)
const completionNodeIds = computed(() => new Set(schedule.value.completionNodeIds))
function getNodeRow(nodeId) {
  return getNodeRowFromLayout(nodeId, nodeRows.value)
}
const contentHeight = computed(() => computeDiagramHeight(nodeRows.value))
/** 布局高度：至少填满容器，用于纵向拉伸 */
const layoutHeight = ref(contentHeight.value)

const yScale = computed(() => layoutHeight.value / contentHeight.value)
const sy = (y) => y * yScale.value

const timelineBottom = computed(() => sy(TIMELINE_BOTTOM))

let resizeObserver = null

onMounted(() => {
  const measure = () => {
    if (hostRef.value) {
      const h = hostRef.value.clientHeight
      if (h > 0) layoutHeight.value = Math.max(contentHeight.value, h)
    }
  }
  measure()
  resizeObserver = new ResizeObserver(() => measure())
  if (hostRef.value) resizeObserver.observe(hostRef.value)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
})

const statusDay = computed(() => dateToDay(props.statusDate, props.projectStart))
const resolvedWorks = computed(() => schedule.value.resolvedWorks)
const nodeDisplayDays = computed(() => schedule.value.nodeDisplayDays)
const nodePlannedDays = computed(() => schedule.value.nodePlannedDays)
const nodeScheduleInfo = computed(() => schedule.value.nodeScheduleInfo)
const nodeCriticalMap = computed(() => schedule.value.nodeCritical)
const activeNodeId = computed(() => hoveredNode.value ?? selectedNode.value)
const tooltipScheduleKey = computed(() =>
  buildScheduleTooltipKey(resolvedWorks.value, props.statusDate),
)

const totalDays = computed(() =>
  computeProjectSpan(nodeDisplayDays.value, resolvedWorks.value, nodePlannedDays.value),
)

const timelineMarkers = computed(() =>
  generateTimelineMarkers(props.projectStart, totalDays.value, props.pxPerDay),
)

const svgWidth = computed(() => dayToX(totalDays.value, props.pxPerDay) + 80)
const statusX = computed(() => dayToX(statusDay.value, props.pxPerDay))

const nodePositions = computed(() => {
  const positions = {}
  for (const [id, day] of Object.entries(nodeDisplayDays.value)) {
    const nid = parseInt(id)
    positions[nid] = { x: dayToX(day, props.pxPerDay), y: sy(getNodeRow(nid)) }
  }
  return positions
})

const visibleNodePositions = computed(() => {
  const positions = {}
  for (const id of completionNodeIds.value) {
    const pos = nodePositions.value[id]
    if (pos) positions[id] = pos
  }
  return positions
})

const edgeContexts = computed(() =>
  resolvedWorks.value.map((work) => {
    const yFrom = sy(getNodeRow(work.from))
    const yTo = sy(getNodeRow(work.to))
    const laneY = yTo
    const pathY1 = Math.abs(yFrom - yTo) < 10 ? laneY : yFrom
    const pathY2 = yTo
    const isFF =
      !!work.isDummy && !work.isCompletionLink && (work.freeFloat > 0 || work.plannedFreeFloat > 0)
    const isStructural = !!work.isDummy && !isFF
    const mergeEventDay = nodeDisplayDays.value[work.from] ?? work.forecastStartDay
    const isLeadFF = !isFF && !work.isDummy && work.scheduleLeadFloatDays > 0 && work.startDeviationDays === 0
    const leadFloat = isLeadFF
      ? leadFloatConnectorPath(mergeEventDay, work.forecastStartDay, yFrom, r, props.pxPerDay)
      : { path: '', labelX: 0, labelY: 0 }
    const baseColor = work.critical
      ? '#c0392b'
      : work.isDummy
        ? '#7f8c8d'
        : '#2980b9'
    const labelPos = segmentLabelY(work.actualLine, pathY1, pathY2)
    const labelX = dayToX((work.actualLine.startDay + work.actualLine.endDay) / 2, props.pxPerDay)
    const fromPos = nodePositions.value[work.from]
    const toPos = nodePositions.value[work.to]
    const ffPath = isFF && fromPos && toPos ? getFFPath(fromPos, toPos, r) : null
    const structuralPath = isStructural && fromPos && toPos ? getFFPath(fromPos, toPos, r) : null
    const gapStartDay = work.actualStart
      ? dateToDay(work.actualStart, props.projectStart)
      : work.actualLine.startDay
    const gapPredDay = work.predecessorEndDay
    const hasStartDev = !isFF && !isLeadFF && work.startDeviationDays > 0
    const predCompletionPos = nodePositions.value[work.from]
    const gapPath = hasStartDev
      ? startDeviationConnectorPath(
          gapPredDay,
          gapStartDay,
          laneY,
          r,
          props.pxPerDay,
          yFrom,
        )
      : ''
    const gapLabel = hasStartDev ? formatEdgeStartDeviationLabel(work) : ''
    const gapLabelPos = hasStartDev
      ? gapLabelPosition(
          gapPredDay,
          gapStartDay,
          laneY,
          r,
          props.pxPerDay,
          predCompletionPos?.x,
        )
      : { x: 0, y: 0 }
    const workPath = segmentPath(work.actualLine, pathY1, pathY2, r, props.pxPerDay)
    const hoverPaths = isFF
      ? (ffPath?.hoverD ?? '')
      : isStructural
        ? (structuralPath?.hoverD ?? '')
        : [isLeadFF ? leadFloat.path : '', gapPath, workPath].filter(Boolean).join(' ')
    const durDev = work.durationDeviationDays
    const durColor = durDev > 0 ? '#d97706' : durDev < 0 ? '#00897b' : baseColor
    const durX = isFF && ffPath ? ffPath.labelX : labelX
    const durY = isFF && ffPath ? ffPath.labelY : labelPos.below
    return {
      y1: pathY1, y2: pathY2, isFF, isStructural, isLeadFF,
      leadFloatPath: leadFloat.path,
      leadFloatLabelX: leadFloat.labelX,
      leadFloatLabelY: leadFloat.labelY,
      baseColor, labelPos, labelX, ffPath, structuralPath, gapPath, gapLabel,
      gapLabelX: gapLabelPos.x, gapLabelY: gapLabelPos.y,
      hoverPaths, workPath, durColor, durX, durY,
    }
  }),
)

const hoveredEdgeWork = computed(() => {
  if (!hoveredEdgeKey.value) return null
  return resolvedWorks.value.find((w) => workEdgeKey(w) === hoveredEdgeKey.value) ?? null
})

const hoveredEdgeAnchor = computed(() => {
  if (!hoveredEdgeWork.value) return null
  const work = hoveredEdgeWork.value
  return {
    x: dayToX((work.actualLine.startDay + work.actualLine.endDay) / 2, props.pxPerDay),
    y: getEdgeAnchorY(sy(getNodeRow(work.from)), sy(getNodeRow(work.to)), !!work.isDummy),
  }
})

function clearSelection() {
  selectedNode.value = null
}

function onEdgeEnter(work, event) {
  event.stopPropagation()
  hoveredEdgeKey.value = workEdgeKey(work)
  hoveredNode.value = null
}

function onNodeEnter(nodeId, event) {
  event.stopPropagation()
  hoveredNode.value = nodeId
  hoveredEdgeKey.value = null
}

function onNodeClick(nodeId, event) {
  event.stopPropagation()
  selectedNode.value = selectedNode.value === nodeId ? null : nodeId
}

function markerFor(work) {
  if (work.critical) return 'url(#arrowRed)'
  if (work.isDummy) return 'url(#arrowGray)'
  return 'url(#arrowBlue)'
}

function isNodeCritical(nodeId) {
  return nodeCriticalMap.value[nodeId] ?? false
}

function parseNodeId(id) {
  return typeof id === 'number' ? id : parseInt(id)
}
</script>

<template>
  <div ref="hostRef" class="diagram-host">
  <svg
    :viewBox="`0 0 ${svgWidth} ${layoutHeight}`"
    :width="svgWidth"
    :height="layoutHeight"
    class="diagram-svg"
    @click="clearSelection"
  >
    <defs>
      <marker id="arrowRed" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
        <polygon points="0 0, 8 3, 0 6" fill="#c0392b" />
      </marker>
      <marker id="arrowBlue" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
        <polygon points="0 0, 8 3, 0 6" fill="#2980b9" />
      </marker>
      <marker id="arrowGray" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
        <polygon points="0 0, 8 3, 0 6" fill="#7f8c8d" />
      </marker>
      <filter id="tooltipShadow" x="-10%" y="-10%" width="120%" height="130%">
        <feDropShadow dx="0" dy="3" stdDeviation="6" flood-color="#000" flood-opacity="0.12" />
      </filter>
    </defs>

    <rect :width="svgWidth" :height="layoutHeight" fill="white" rx="8" stroke="#e5e7eb" stroke-width="1" />

    <g>
      <rect x="50" :y="sy(12)" :width="svgWidth - 100" :height="sy(52) - sy(12)" rx="4" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1" />
      <line
        :x1="dayToX(0, pxPerDay)"
        :y1="timelineBottom - sy(4)"
        :x2="dayToX(totalDays, pxPerDay)"
        :y2="timelineBottom - sy(4)"
        stroke="#d1d5db"
        stroke-width="0.5"
      />
      <g v-for="m in timelineMarkers.months" :key="`mo-${m.label}`">
        <line :x1="dayToX(m.day, pxPerDay)" :y1="timelineBottom - sy(10)" :x2="dayToX(m.day, pxPerDay)" :y2="timelineBottom + sy(2)" stroke="#cbd5e1" stroke-width="1" />
        <text :x="dayToX(m.day, pxPerDay)" :y="sy(26)" text-anchor="middle" :font-size="fs(8.5)" fill="#374151" font-weight="600">{{ m.label }}</text>
      </g>
      <g v-for="d in timelineMarkers.days" :key="`dy-${d.day}`">
        <line :x1="dayToX(d.day, pxPerDay)" :y1="timelineBottom - sy(6)" :x2="dayToX(d.day, pxPerDay)" :y2="timelineBottom - sy(1)" stroke="#d1d5db" stroke-width="0.6" />
        <text :x="dayToX(d.day, pxPerDay)" :y="timelineBottom - sy(10)" text-anchor="middle" :font-size="fs(6.5)" fill="#9ca3af">{{ d.label }}</text>
      </g>
    </g>

    <line v-for="m in timelineMarkers.months" :key="`g-mo-${m.label}`" :x1="dayToX(m.day, pxPerDay)" :y1="timelineBottom" :x2="dayToX(m.day, pxPerDay)" :y2="layoutHeight - sy(8)" stroke="#e5e7eb" stroke-width="0.6" />
    <line v-for="d in timelineMarkers.days" :key="`g-dy-${d.day}`" :x1="dayToX(d.day, pxPerDay)" :y1="timelineBottom" :x2="dayToX(d.day, pxPerDay)" :y2="layoutHeight - sy(8)" stroke="#f3f4f6" stroke-width="0.4" />

    <line :x1="statusX" :y1="timelineBottom" :x2="statusX" :y2="layoutHeight - sy(8)" stroke="#f59e0b" stroke-width="2" stroke-dasharray="4 3" opacity="1" />
    <text :x="statusX" :y="timelineBottom + sy(15)" text-anchor="middle" font-size="11" fill="#d97706" font-weight="800" letter-spacing="1.5">当前时间</text>

    <g
      v-for="(work, i) in resolvedWorks"
      :key="`edge-${workEdgeKey(work)}`"
      style="cursor: pointer"
      @mouseenter="onEdgeEnter(work, $event)"
      @mouseleave="hoveredEdgeKey = null"
    >
      <path
        v-if="hoveredEdgeKey === workEdgeKey(work) && edgeContexts[i].hoverPaths"
        :d="edgeContexts[i].hoverPaths"
        fill="none"
        :stroke="edgeContexts[i].isFF ? '#00897b' : edgeContexts[i].baseColor"
        stroke-width="8"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.1"
      />
      <g v-if="edgeContexts[i].isFF && edgeContexts[i].ffPath">
        <path v-if="edgeContexts[i].ffPath.wavyD" :d="edgeContexts[i].ffPath.wavyD" fill="none" stroke="#00897b" :stroke-width="hoveredEdgeKey === workEdgeKey(work) ? 2.5 : 1.5" :marker-end="edgeContexts[i].ffPath.connectorD ? undefined : 'url(#arrowGray)'" />
        <path v-if="edgeContexts[i].ffPath.connectorD" :d="edgeContexts[i].ffPath.connectorD" fill="none" stroke="#00897b" :stroke-width="hoveredEdgeKey === workEdgeKey(work) ? 2.5 : 1.5" stroke-linecap="round" marker-end="url(#arrowGray)" />
      </g>
      <path
        v-if="edgeContexts[i].isStructural && edgeContexts[i].structuralPath"
        :d="edgeContexts[i].structuralPath.hoverD"
        fill="none"
        stroke="#64748b"
        :stroke-width="hoveredEdgeKey === workEdgeKey(work) ? 2.2 : 1.3"
        stroke-dasharray="5 4"
        stroke-linecap="round"
        stroke-linejoin="round"
        marker-end="url(#arrowGray)"
      />
      <path
        v-if="edgeContexts[i].isLeadFF && edgeContexts[i].leadFloatPath"
        :d="edgeContexts[i].leadFloatPath"
        fill="none"
        stroke="#00897b"
        :stroke-width="hoveredEdgeKey === workEdgeKey(work) ? 2.5 : 1.5"
      />
      <text
        v-if="edgeContexts[i].isLeadFF && work.scheduleLeadFloatDays > 0"
        :x="edgeContexts[i].leadFloatLabelX"
        :y="edgeContexts[i].leadFloatLabelY"
        text-anchor="middle"
        :font-size="fs(7)"
        font-weight="500"
        fill="#00897b"
      >{{ work.scheduleLeadFloatDays }}d</text>
      <path
        v-if="edgeContexts[i].gapPath"
        :d="edgeContexts[i].gapPath"
        fill="none"
        stroke="#d97706"
        stroke-width="1.4"
        stroke-dasharray="5 4"
        stroke-linecap="round"
      />
      <text
        v-if="edgeContexts[i].gapLabel"
        :x="edgeContexts[i].gapLabelX"
        :y="edgeContexts[i].gapLabelY"
        text-anchor="middle"
        :font-size="fs(7)"
        font-weight="500"
        fill="#d97706"
      >{{ edgeContexts[i].gapLabel }}</text>
      <path
        v-if="!work.isDummy"
        :d="edgeContexts[i].workPath"
        fill="none"
        :stroke="edgeContexts[i].baseColor"
        :stroke-width="hoveredEdgeKey === workEdgeKey(work) ? 2.5 : 1.8"
        stroke-linejoin="round"
        stroke-linecap="round"
        :marker-end="markerFor(work)"
      />
      <path v-if="edgeContexts[i].hoverPaths" :d="edgeContexts[i].hoverPaths" fill="none" stroke="transparent" stroke-width="14" stroke-linejoin="round" />
      <text v-if="work.label" :x="edgeContexts[i].labelX" :y="edgeContexts[i].labelPos.above" text-anchor="middle" :font-size="fs(8)" font-weight="600" :fill="edgeContexts[i].baseColor">{{ work.label }}</text>
      <text v-if="(work.duration > 0 || (work.isDummy && work.freeFloat > 0))" :x="edgeContexts[i].durX" :y="edgeContexts[i].durY" text-anchor="middle" :font-size="fs(7)" font-weight="500" :fill="edgeContexts[i].durColor">{{ formatEdgeDurationLabel(work) }}</text>
    </g>

    <g
      v-for="(pos, id) in visibleNodePositions"
      :key="`node-${id}`"
      style="cursor: pointer"
      @mouseenter="onNodeEnter(parseNodeId(id), $event)"
      @mouseleave="hoveredNode = null"
      @click="onNodeClick(parseNodeId(id), $event)"
    >
      <circle v-if="hoveredNode === parseNodeId(id) || selectedNode === parseNodeId(id)" :cx="pos.x" :cy="pos.y" :r="r + 4" fill="none" :stroke="isNodeCritical(parseNodeId(id)) ? '#c0392b' : '#2980b9'" stroke-width="1.5" opacity="0.3" :stroke-dasharray="selectedNode === parseNodeId(id) ? 'none' : '3 2'" />
      <circle v-if="selectedNode === parseNodeId(id)" :cx="pos.x" :cy="pos.y" :r="r + 2" fill="none" stroke="#3b82f6" stroke-width="1.5" opacity="0.6" />
      <circle :cx="pos.x" :cy="pos.y" :r="r" fill="white" :stroke="isNodeCritical(parseNodeId(id)) ? '#c0392b' : '#2980b9'" stroke-width="1.5" />
      <circle :cx="pos.x" :cy="pos.y" :r="r - 3" fill="none" :stroke="isNodeCritical(parseNodeId(id)) ? '#c0392b' : '#2980b9'" stroke-width="0.5" opacity="0.4" />
      <text :x="pos.x" :y="pos.y + 3" text-anchor="middle" :font-size="fs(8)" font-weight="700" :fill="isNodeCritical(parseNodeId(id)) ? '#c0392b' : '#2980b9'">{{ id }}</text>
    </g>

    <g v-if="nodePositions[finalNodeId]">
      <line :x1="nodePositions[finalNodeId].x + r + 3" :y1="nodePositions[finalNodeId].y - r - 6" :x2="nodePositions[finalNodeId].x + r + 3" :y2="nodePositions[finalNodeId].y + 2" stroke="#c0392b" stroke-width="2" stroke-linecap="round" />
      <polygon :points="`${nodePositions[finalNodeId].x + r + 5},${nodePositions[finalNodeId].y - r - 4} ${nodePositions[finalNodeId].x + r + 19},${nodePositions[finalNodeId].y - r + 1} ${nodePositions[finalNodeId].x + r + 5},${nodePositions[finalNodeId].y - r + 6}`" fill="#c0392b" />
    </g>

    <g pointer-events="none">
      <WorkEdgeTooltip
        v-if="hoveredEdgeWork && hoveredEdgeAnchor"
        :key="`edge-tip-${tooltipScheduleKey}-${hoveredEdgeKey}`"
        :work="hoveredEdgeWork"
        :anchor-x="hoveredEdgeAnchor.x"
        :anchor-y="hoveredEdgeAnchor.y"
        :svg-width="svgWidth"
        :svg-height="layoutHeight"
        :font-scale="fontScale"
        :status-date="statusDate"
        :project-start="projectStart"
      />
      <NodeTimeTooltip
        v-if="activeNodeId != null && nodeScheduleInfo[activeNodeId] && nodePositions[activeNodeId]"
        :key="`node-tip-${tooltipScheduleKey}-${activeNodeId}`"
        :info="nodeScheduleInfo[activeNodeId]"
        :pos="nodePositions[activeNodeId]"
        :svg-width="svgWidth"
        :svg-height="layoutHeight"
        :timeline-bottom="timelineBottom"
        :pinned="selectedNode === activeNodeId && hoveredNode == null"
        :font-scale="fontScale"
      />
    </g>
  </svg>
  </div>
</template>

<style scoped>
.diagram-host {
  flex: 1;
  min-height: 600px;
  width: 100%;
  display: flex;
}

.diagram-svg {
  display: block;
  flex-shrink: 0;
}
</style>
