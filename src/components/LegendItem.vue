<script setup>
defineProps({
  color: { type: String, required: true },
  label: { type: String, required: true },
  thick: Boolean,
  wavy: Boolean,
  statusLine: Boolean,
  badge: Boolean,
  dashed: Boolean,
})
</script>

<template>
  <div class="legend-item">
    <span
      v-if="badge"
      class="legend-badge"
      :style="{ color, borderColor: color }"
    >+3d</span>
    <svg v-else width="24" height="8" class="legend-icon">
      <path
        v-if="wavy"
        d="M 0 4 Q 3 1 6 4 Q 9 7 12 4 Q 15 1 18 4 Q 21 7 24 4"
        fill="none"
        :stroke="color"
        stroke-width="1.5"
      />
      <line
        v-else-if="statusLine"
        x1="10"
        y1="0"
        x2="10"
        y2="8"
        :stroke="color"
        stroke-width="2"
        stroke-dasharray="2 2"
      />
      <line
        v-else-if="dashed"
        x1="0"
        y1="4"
        x2="24"
        y2="4"
        :stroke="color"
        stroke-width="1.5"
        stroke-dasharray="4 3"
        opacity="0.75"
      />
      <template v-else>
        <line x1="0" y1="4" x2="20" y2="4" :stroke="color" :stroke-width="thick ? 2.5 : 1.5" />
        <polygon points="20 2, 24 4, 20 6" :fill="color" />
      </template>
    </svg>
    <span>{{ label }}</span>
  </div>
</template>

<style scoped>
.legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.legend-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 14px;
  padding: 0 4px;
  border: 1px solid;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 700;
}

.legend-icon {
  flex-shrink: 0;
}
</style>
