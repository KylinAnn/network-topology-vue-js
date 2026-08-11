<script setup>
import { computed } from 'vue'
import { formatDeviationDays} from '@/lib/schedule'
import {
  actualTimeLabel,
  computeNodeTooltipLayout,
  DEFAULT_FONT_SCALE,
  measureTooltipHeight,
  scaledFontSize,
} from '@/lib/diagramUtils'

const props = defineProps({
  info: { type: Object, required: true },
  pos: { type: Object, required: true },
  svgWidth: { type: Number, required: true },
  svgHeight: { type: Number, required: true },
  timelineBottom: { type: Number, required: true },
  pinned: { type: Boolean, required: true },
  fontScale: { type: Number, default: DEFAULT_FONT_SCALE },
})

const fs = (base) => scaledFontSize(base, props.fontScale)
const tw = computed(() => Math.round(220 * props.fontScale))
const rowStep = computed(() => 18 * props.fontScale)
const sourceRowStep = computed(() => 15 * props.fontScale)
const headerBodyTop = computed(() => 34 * props.fontScale)
const headerTitleY = computed(() => 15 * props.fontScale)
const padX = computed(() => 10 * props.fontScale)

const rows = computed(() => {
  const list = [{ label: '理想时间（正推）', value: props.info.plannedDate }]

  if (props.info.forecastDate !== props.info.plannedDate) {
    list.push({
      label: '预测时间',
      value: props.info.forecastDate,
      color: '#374151',
    })
  }

  list.push({
    label: '实际时间',
    value: actualTimeLabel(props.info),
    color:
      props.info.actualStatus === 'completed'
        ? '#374151'
        : props.info.actualStatus === 'in_progress'
          ? '#d97706'
          : '#9ca3af',
  })

  return list
})

const hasSources = computed(() => props.info.deviationSources.length > 0)
const fallbackDeviationRow = computed(() => (!hasSources.value && props.info.deviationDays !== 0 ? 1 : 0))

const layout = computed(() => {
  const th = measureTooltipHeight(rows.value.length + fallbackDeviationRow.value, {
    rowHeight: rowStep.value,
    padding: 12 * props.fontScale,
    sourceCount: hasSources.value ? props.info.deviationSources.length : 0,
    sourceRowHeight: sourceRowStep.value,
    sourceHeaderHeight: 18 * props.fontScale,
    dividerHeight: 8 * props.fontScale,
    headerHeight: 36 * props.fontScale,
  })
  return {
    ...computeNodeTooltipLayout(
      props.pos.x,
      props.pos.y,
      tw.value,
      th,
      props.svgWidth,
      props.svgHeight,
      props.timelineBottom + 4,
    ),
    th,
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
      :stroke="pinned ? '#93c5fd' : '#e5e7eb'"
      :stroke-width="pinned ? 1.5 : 1"
      filter="url(#tooltipShadow)"
    />
    <rect :x="layout.tx" :y="layout.ty" :width="tw" :height="22 * fontScale" rx="8" fill="#f9fafb" />
    <rect :x="layout.tx" :y="layout.ty + 14 * fontScale" :width="tw" :height="8 * fontScale" fill="#f9fafb" />
    <text :x="layout.tx + tw / 2" :y="layout.ty + headerTitleY" text-anchor="middle" :font-size="fs(9)" font-weight="600" fill="#374151">
      节点 {{ info.nodeId }}{{ pinned ? ' · 已选中' : '' }}
    </text>
    <g v-for="(row, i) in rows" :key="row.label">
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
        <tspan v-if="info.deviationDays !== 0" fill="#9ca3af" font-weight="500">
          {{ `（合计 ${formatDeviationDays(info.deviationDays)}）` }}
        </tspan>
      </text>
      <text
        v-for="(src, j) in info.deviationSources"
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
    <g v-else-if="info.deviationDays !== 0">
      <text :x="layout.tx + padX" :y="bodyTop + rows.length * rowStep" :font-size="fs(8)" fill="#9ca3af">
        节点偏差
      </text>
      <text
        :x="layout.tx + tw - padX"
        :y="bodyTop + rows.length * rowStep"
        text-anchor="end"
        :font-size="fs(8.5)"
        font-weight="500"
        :fill="info.deviationDays > 0 ? '#d97706' : '#00897b'"
      >
        {{ formatDeviationDays(info.deviationDays) }}
      </text>
    </g>
    <polygon :points="layout.arrowPoints" fill="white" :stroke="pinned ? '#93c5fd' : '#e5e7eb'" stroke-width="1" />
  </g>
</template>
