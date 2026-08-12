<script setup>
import { computed } from 'vue'
import {
  formatDeviationDays,
  PROJECT_START,
  STATUS_DATE,
  dateToDay} from '@/lib/schedule'
import {
  computeTooltipLayout,
  DEFAULT_FONT_SCALE,
  formatActualRange,
  formatForecastRange,
  formatPlannedRange,
  measureTooltipHeight,
  NODE_R,
  scaledFontSize,
} from '@/lib/diagramUtils'

function workStatus(
  work,
  statusDate,
  projectStart,
) {
  const T = dateToDay(statusDate, projectStart)
  if (work.actualEnd && dateToDay(work.actualEnd, projectStart) <= T) return 'completed'
  if (work.actualStart && dateToDay(work.actualStart, projectStart) <= T) return 'in_progress'
  return 'not_started'
}

const props = defineProps({
  work: { type: Object, required: true },
  anchorX: { type: Number, required: true },
  anchorY: { type: Number, required: true },
  svgWidth: { type: Number, required: true },
  svgHeight: { type: Number, required: true },
  fontScale: { type: Number, default: DEFAULT_FONT_SCALE },
  statusDate: { type: String, default: STATUS_DATE },
  projectStart: { type: [String, Object], default: PROJECT_START },
})

const fs = (base) => scaledFontSize(base, props.fontScale)
const tw = computed(() => Math.round(220 * props.fontScale))
const rowStep = computed(() => 17 * props.fontScale)
const sourceRowStep = computed(() => 15 * props.fontScale)
const headerBodyTop = computed(() => 34 * props.fontScale)
const headerTitleY = computed(() => 15 * props.fontScale)
const padX = computed(() => 10 * props.fontScale)

const title = computed(() =>
  props.work.label || (props.work.isDummy
    ? `自由时差 ${props.work.from}→${props.work.to}`
    : `工作 ${props.work.from}→${props.work.to}`),
)

const rows = computed(() => {
  if (props.work.isDummy) {
    const list = [
      { label: '计划自由时差', value: `${props.work.plannedDurationDays}d` },
      {
        label: '实际自由时差',
        value: `${props.work.actualDurationDays}d`,
        color: props.work.durationDeviationDays !== 0
          ? (props.work.durationDeviationDays > 0 ? '#00897b' : '#d97706')
          : '#374151',
      },
    ]
    if (props.work.durationDeviationDays !== 0) {
      list.push({
        label: '自由时差偏差',
        value: formatDeviationDays(props.work.durationDeviationDays),
        color: props.work.durationDeviationDays > 0 ? '#00897b' : '#d97706',
      })
    }
    return list
  }

  const status = workStatus(props.work, props.statusDate, props.projectStart)
  const plannedRange = formatPlannedRange(props.work.plannedStart, props.work.plannedEndDisplay ?? props.work.plannedEnd)
  const latestRange = formatPlannedRange(
    props.work.latestStart ?? props.work.plannedStart,
    props.work.latestEndDisplay ?? props.work.latestEnd ?? props.work.plannedEndDisplay ?? props.work.plannedEnd,
  )
  const cpmRows = [
    { label: '理想时间 ES/EF', value: plannedRange },
    { label: '最迟时间 LS/LF', value: latestRange },
    {
      label: '总时差',
      value: `${props.work.totalFloatDays ?? 0}d`,
      color: props.work.totalFloatDays === 0 ? '#b91c1c' : '#0f766e',
    },
  ]
  const relationTypes = [...new Set(
    (props.work.predecessorConstraints ?? []).map((constraint) => constraint.relationType ?? 'FS'),
  )]
  if (relationTypes.length > 0) {
    cpmRows.splice(2, 0, { label: '前置关系类型', value: relationTypes.join('/') })
  }
  const forecastRange = formatForecastRange(props.work, props.projectStart)
  const forecastDiffers = forecastRange !== plannedRange

  if (status === 'completed') {
    const actualRange = formatActualRange(props.work.actualStart, props.work.actualEnd)
    const list = [
      ...cpmRows,
      { label: '实际时间', value: actualRange.text, color: actualRange.color },
    ]
    if (forecastDiffers) {
      list.push({ label: '预测时间', value: forecastRange, color: '#374151' })
    }
    if (props.work.startDeviationDays > 0) {
      list.push({
        label: '开工偏差',
        value: formatDeviationDays(props.work.startDeviationDays),
        color: '#d97706',
      })
    }
    list.push(
      { label: '计划工期', value: `${props.work.plannedDurationDays}d` },
      {
        label: '实际工期',
        value: `${props.work.actualDurationDays}d`,
        color: props.work.durationDeviationDays !== 0
          ? (props.work.durationDeviationDays > 0 ? '#d97706' : '#00897b')
          : '#374151',
      },
    )
    if (props.work.durationDeviationDays !== 0) {
      list.push({
        label: '工期偏差',
        value: formatDeviationDays(props.work.durationDeviationDays),
        color: props.work.durationDeviationDays > 0 ? '#d97706' : '#00897b',
      })
    }
    return list
  }

  if (status === 'in_progress') {
    const actualRange = formatActualRange(props.work.actualStart, null)
    const list = [
      ...cpmRows,
      { label: '实际时间', value: actualRange.text, color: actualRange.color },
      {
        label: '预测时间',
        value: forecastRange,
        color: forecastDiffers ? '#d97706' : '#374151',
      },
      { label: '计划工期', value: `${props.work.plannedDurationDays}d` },
      {
        label: '预测工期',
        value: `${props.work.actualDurationDays}d`,
        color: props.work.endDeviationDays !== 0 ? '#d97706' : '#374151',
      },
    ]
    if (props.work.endDeviationDays !== 0) {
      list.push({
        label: '预测完工偏差',
        value: formatDeviationDays(props.work.endDeviationDays),
        color: props.work.endDeviationDays > 0 ? '#d97706' : '#00897b',
      })
    }
    return list
  }

  const list = [
    ...cpmRows,
    {
      label: '预测时间',
      value: forecastRange,
      color: forecastDiffers ? '#d97706' : '#374151',
    },
    { label: '计划工期', value: `${props.work.plannedDurationDays}d` },
  ]
  if (props.work.endDeviationDays !== 0) {
    list.push({
      label: '预测完工偏差',
      value: formatDeviationDays(props.work.endDeviationDays),
      color: props.work.endDeviationDays > 0 ? '#d97706' : '#00897b',
    })
  }
  return list
})

const sources = computed(() => props.work.deviationSources ?? [])
const hasSources = computed(() => props.work.isDummy && sources.value.length > 0)

const layout = computed(() => {
  const th = measureTooltipHeight(rows.value.length, {
    rowHeight: rowStep.value,
    padding: 8 * props.fontScale,
    sourceCount: hasSources.value ? sources.value.length : 0,
    sourceRowHeight: 15 * props.fontScale,
    sourceHeaderHeight: 18 * props.fontScale,
    dividerHeight: 8 * props.fontScale,
    headerHeight: 36 * props.fontScale,
  })
  return {
    ...computeTooltipLayout(props.anchorX, props.anchorY, tw.value, th, props.svgWidth, props.svgHeight, NODE_R),
    th,
    bodyTop: 0,
  }
})

const bodyTop = computed(() => layout.value.ty + headerBodyTop.value)
</script>

<template>
  <g pointer-events="none">
    <rect
      :x="layout.tx"
      :y="layout.ty"
      :width="tw"
      :height="layout.th"
      rx="8"
      fill="white"
      stroke="#e5e7eb"
      stroke-width="1.5"
      filter="url(#tooltipShadow)"
    />
    <rect :x="layout.tx" :y="layout.ty" :width="tw" :height="22 * fontScale" rx="8" fill="#f9fafb" />
    <rect :x="layout.tx" :y="layout.ty + 14 * fontScale" :width="tw" :height="8 * fontScale" fill="#f9fafb" />
    <text :x="layout.tx + tw / 2" :y="layout.ty + headerTitleY" text-anchor="middle" :font-size="fs(9)" font-weight="600" fill="#374151">
      {{ title }}
    </text>
    <g v-for="(row, i) in rows" :key="`${row.label}-${i}`">
      <text :x="layout.tx + padX" :y="bodyTop + i * rowStep" :font-size="fs(8)" fill="#9ca3af">
        {{ row.label }}
      </text>
      <text
        :x="layout.tx + tw - padX"
        :y="bodyTop + i * rowStep"
        text-anchor="end"
        :font-size="fs(8.5)"
        font-weight="500"
        :fill="row.color ?? '#374151'"
      >
        {{ row.value }}
      </text>
    </g>
    <template v-if="hasSources">
      <line
        :x1="layout.tx + 8 * fontScale"
        :y1="bodyTop + rows.length * rowStep + 2 * fontScale"
        :x2="layout.tx + tw - 8 * fontScale"
        :y2="bodyTop + rows.length * rowStep + 2 * fontScale"
        stroke="#f3f4f6"
        stroke-width="1"
      />
      <text :x="layout.tx + padX" :y="bodyTop + rows.length * rowStep + 16 * fontScale" :font-size="fs(8)" font-weight="600" fill="#374151">
        偏差来源
        <tspan v-if="work.durationDeviationDays !== 0" fill="#9ca3af" font-weight="500">
          {{ `（合计 ${formatDeviationDays(work.durationDeviationDays)}）` }}
        </tspan>
      </text>
      <text
        v-for="(src, j) in sources"
        :key="`${src.label}-${j}`"
        :x="layout.tx + padX"
        :y="bodyTop + rows.length * rowStep + 32 * fontScale + j * sourceRowStep"
        :font-size="fs(7.5)"
        fill="#4b5563"
      >
        {{ src.label }}
        <tspan :fill="src.deviationDays > 0 ? '#d97706' : src.deviationDays < 0 ? '#00897b' : '#6b7280'">
          {{ ` · ${src.detail}` }}
        </tspan>
      </text>
    </template>
    <polygon :points="layout.arrowPoints" fill="white" stroke="#e5e7eb" stroke-width="1" />
  </g>
</template>
