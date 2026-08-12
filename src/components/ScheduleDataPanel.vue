<script setup>
import { computed, ref } from 'vue'
import { RELATION_TYPES } from '@/lib/cpm'

const props = defineProps({
  tasks: { type: Array, required: true },
  saveError: { type: String, default: '' },
  projectStart: { type: [String, Object], required: true },
})

const emit = defineEmits(['save', 'restore'])

const modalTaskId = ref(null)
const draftPredecessors = ref([])
const relationOptions = [
  { value: 'FS', label: 'FS 完成→开始' },
  { value: 'SS', label: 'SS 开始→开始' },
  { value: 'FF', label: 'FF 完成→完成' },
  { value: 'SF', label: 'SF 开始→完成' },
].filter((option) => RELATION_TYPES.includes(option.value))

const modalTask = computed(() =>
  props.tasks.find((t) => t.id === modalTaskId.value) ?? null,
)

function draftPredecessorLabel() {
  if (draftPredecessors.value.length === 0) return '无前置'
  const names = draftPredecessors.value.map((link) => {
    const name = props.tasks.find((task) => task.id === link.taskId)?.label ?? link.taskId
    const relation = link.relationType ?? 'FS'
    const lag = link.lagDays > 0 ? ` +${link.lagDays}` : link.lagDays < 0 ? ` ${link.lagDays}` : ''
    return `${name}（${relation}${lag}天）`
  })
  return names.join('、')
}

function predecessorLabel(task) {
  if (task.predecessors.length === 0) return '无前置'
  const names = task.predecessors.map((link) => {
    const name = props.tasks.find((candidate) => candidate.id === link.taskId)?.label ?? link.taskId
    const relation = link.relationType ?? 'FS'
    const lag = link.lagDays > 0 ? ` +${link.lagDays}` : link.lagDays < 0 ? ` ${link.lagDays}` : ''
    return `${name}（${relation}${lag}天）`
  })
  return names.join('、')
}

function availablePredecessors(task) {
  return props.tasks.filter((candidate) => candidate.id !== task.id)
}

function isDraftSelected(predId) {
  return draftPredecessors.value.some((link) => link.taskId === predId)
}

function draftLink(predId) {
  return draftPredecessors.value.find((link) => link.taskId === predId) ?? null
}

function toggleDraftPredecessor(predId) {
  const index = draftPredecessors.value.findIndex((link) => link.taskId === predId)
  if (index >= 0) {
    draftPredecessors.value.splice(index, 1)
  } else {
    draftPredecessors.value.push({ taskId: predId, relationType: 'FS', lagDays: 0 })
  }
}

function clearDraftPredecessors() {
  draftPredecessors.value = []
}

function setDraftLag(predId, value) {
  const link = draftLink(predId)
  if (!link) return
  const lag = Number(value)
  link.lagDays = Number.isFinite(lag) ? Math.round(lag) : 0
}

function setDraftRelation(predId, value) {
  const link = draftLink(predId)
  if (link) link.relationType = RELATION_TYPES.includes(value) ? value : 'FS'
}

function openModal(task) {
  modalTaskId.value = task.id
  draftPredecessors.value = task.predecessors.map((link) => ({ ...link }))
}

function confirmModal() {
  const task = modalTask.value
  if (task) {
    task.predecessors.splice(
      0,
      task.predecessors.length,
      ...draftPredecessors.value.map((link) => ({ ...link })),
    )
  }
  closeModal()
}

function closeModal() {
  modalTaskId.value = null
  draftPredecessors.value = []
}

function emptyToNull(task, key) {
  if (!task[key]) task[key] = null
}

function normalizeDuration(task) {
  const duration = Number(task.durationDays)
  if (Number.isFinite(duration)) task.durationDays = Math.max(0, Math.round(duration))
}
</script>

<template>
  <section class="data-panel">
    <div class="panel-heading">
      <div>
        <p class="eyebrow">SOURCE DATA</p>
        <h2>网络计划源数据</h2>
        <p>只编辑工期、前置关系类型及间隔；计划日期与时差由 CPM 正推/反推生成。</p>
        <p class="baseline-note">项目基准开始：<strong>{{ typeof projectStart === 'string' ? projectStart : projectStart.date }}</strong></p>
      </div>
      <div class="panel-actions">
        <button type="button" class="secondary" @click="emit('restore')">恢复示例</button>
        <button type="button" class="primary" @click="emit('save')">保存并重算</button>
      </div>
    </div>

    <p v-if="saveError" class="save-error">{{ saveError }}</p>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>工作</th>
            <th>工期（天）</th>
            <th>前置任务 / 关系 / 间隔</th>
            <th>理想开始（ES）</th>
            <th>理想结束（EF）</th>
            <th>最迟开始（LS）</th>
            <th>最迟结束（LF）</th>
            <th>总时差</th>
            <th>实际开始</th>
            <th>实际结束</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="task in tasks" :key="task.id">
            <td class="work-name">{{ task.label }}</td>
            <td>
              <input
                v-model.number="task.durationDays"
                class="source-number"
                type="number"
                min="0"
                step="1"
                aria-label="工期（天）"
                @blur="normalizeDuration(task)"
              />
            </td>
            <td class="predecessor-cell">
              <button
                type="button"
                class="predecessor-trigger"
                @click="openModal(task)"
              >
                <span class="predecessor-summary">{{ predecessorLabel(task) }}</span>
                <span class="edit-hint">选择</span>
              </button>
            </td>
            <td class="derived-date">{{ task.plannedStart }}</td>
            <td class="derived-date">{{ task.plannedEndDisplay ?? task.plannedEnd }}</td>
            <td class="derived-date">{{ task.latestStart }}</td>
            <td class="derived-date">{{ task.latestEndDisplay ?? task.latestEnd }}</td>
            <td class="float-cell" :class="{ critical: task.totalFloatDays === 0 }">
              {{ task.totalFloatDays }} 天
            </td>
            <td><input v-model="task.actualStart" type="date" aria-label="实际开始" @change="emptyToNull(task, 'actualStart')" /></td>
            <td><input v-model="task.actualEnd" type="date" aria-label="实际结束" @change="emptyToNull(task, 'actualEnd')" /></td>
          </tr>
        </tbody>
      </table>
    </div>

    <Teleport to="body">
      <div
        v-if="modalTask"
        class="modal-backdrop"
        role="presentation"
        @click.self="closeModal"
      >
        <div class="modal" role="dialog" aria-modal="true" :aria-labelledby="`pred-modal-${modalTask.id}`">
          <header class="modal-header">
            <div>
              <p class="modal-eyebrow">前置任务</p>
              <h3 :id="`pred-modal-${modalTask.id}`">{{ modalTask.label }}</h3>
              <p class="modal-sub">可多选；可分别设置 FS、SS、FF、SF 关系和前置间隔。</p>
            </div>
            <button type="button" class="modal-close" aria-label="关闭" @click="closeModal">×</button>
          </header>

          <div class="modal-selected">
            已选：{{ draftPredecessorLabel() }}
          </div>

          <div class="modal-list">
            <div
              v-for="candidate in availablePredecessors(modalTask)"
              :key="candidate.id"
              class="modal-option"
            >
              <label class="modal-option-main">
                <input
                  type="checkbox"
                  :checked="isDraftSelected(candidate.id)"
                  @change="toggleDraftPredecessor(candidate.id)"
                />
                <span>{{ candidate.label }}</span>
              </label>
              <select
                class="relation-select"
                :disabled="!isDraftSelected(candidate.id)"
                :value="draftLink(candidate.id)?.relationType ?? 'FS'"
                :aria-label="`${candidate.label}前置关系类型`"
                @change="setDraftRelation(candidate.id, $event.target.value)"
              >
                <option v-for="option in relationOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
              <label class="lag-editor" :class="{ disabled: !isDraftSelected(candidate.id) }">
                <span>间隔</span>
                <input
                  type="number"
                  min="-9999"
                  step="1"
                  :disabled="!isDraftSelected(candidate.id)"
                  :value="draftLink(candidate.id)?.lagDays ?? 0"
                  :aria-label="`${candidate.label}前置间隔`"
                  @input="setDraftLag(candidate.id, $event.target.value)"
                />
                <span>天</span>
              </label>
            </div>
          </div>

          <footer class="modal-footer">
            <button type="button" class="secondary" @click="clearDraftPredecessors">清空前置</button>
            <button type="button" class="secondary" @click="closeModal">取消</button>
            <button type="button" class="primary" @click="confirmModal">确定</button>
          </footer>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.data-panel {
  border-top: 1px solid #dbe3e8;
  background: #f5f8fa;
  padding: 16px 24px 20px;
  max-height: 42vh;
  overflow: auto;
}

.panel-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 14px;
}

.eyebrow {
  margin: 0 0 3px;
  color: #0f766e;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .12em;
}

h2 {
  margin: 0;
  color: #1f2937;
  font-family: Georgia, "Songti SC", serif;
  font-size: 17px;
}

.panel-heading p:not(.eyebrow) {
  margin: 4px 0 0;
  color: #6b7280;
  font-size: 12px;
}

.panel-heading .baseline-note {
  color: #0f766e;
}

.panel-actions { display: flex; gap: 8px; flex-shrink: 0; }
button { border-radius: 6px; padding: 8px 12px; font-size: 12px; cursor: pointer; }
.primary { border: 1px solid #0f766e; background: #0f766e; color: #fff; }
.secondary { border: 1px solid #cbd5e1; background: #fff; color: #475569; }
.save-error { margin: 0 0 12px; color: #b91c1c; font-size: 12px; }
.table-wrap { overflow: auto; border: 1px solid #dbe3e8; border-radius: 8px; background: #fff; }
table { border-collapse: collapse; min-width: 1480px; width: 100%; font-size: 12px; }
th { position: sticky; top: 0; background: #eaf1f3; color: #475569; font-size: 11px; font-weight: 700; text-align: left; }
th, td { border-bottom: 1px solid #edf1f4; padding: 7px 8px; white-space: nowrap; }
tr:last-child td { border-bottom: 0; }
tr:hover td { background: #f8fbfc; }
input { width: 100%; min-width: 72px; border: 1px solid #d7e0e5; border-radius: 4px; background: #fff; color: #334155; padding: 5px 6px; font: inherit; }
input:focus { border-color: #0f766e; outline: 2px solid #ccfbf1; }
.work-name { min-width: 124px; color: #334155; font-weight: 600; }
.source-number { min-width: 64px; width: 72px; text-align: right; }
.predecessor-cell { min-width: 220px; }
.predecessor-fixed { color: #94a3b8; font-size: 12px; }
.derived-date {
  color: #475569;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  text-align: center;
}
.float-cell {
  color: #475569;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  text-align: center;
}
.float-cell.critical { color: #b91c1c; font-weight: 700; }
.predecessor-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 30px;
  border: 1px solid #b9d9d5;
  border-radius: 5px;
  background: #f0fdfa;
  color: #115e59;
  cursor: pointer;
  padding: 5px 8px;
  text-align: left;
}
.predecessor-summary {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.edit-hint {
  flex-shrink: 0;
  color: #0f766e;
  font-size: 11px;
  font-weight: 600;
}
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.45);
  padding: 24px;
}

.modal {
  width: min(540px, 100%);
  max-height: min(72vh, 560px);
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 24px 48px rgba(15, 23, 42, 0.22);
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid #edf1f4;
}

.modal-eyebrow {
  margin: 0 0 4px;
  color: #0f766e;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.modal-header h3 {
  margin: 0;
  color: #1f2937;
  font-size: 16px;
  font-weight: 700;
}

.modal-sub {
  margin: 6px 0 0;
  color: #64748b;
  font-size: 12px;
}

.modal-close {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: #f1f5f9;
  color: #64748b;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.modal-selected {
  margin: 0 18px;
  padding: 10px 12px;
  border-radius: 8px;
  background: #f0fdfa;
  color: #115e59;
  font-size: 12px;
  line-height: 1.5;
}

.modal-list {
  flex: 1;
  overflow: auto;
  margin: 12px 0;
  padding: 0 10px;
}

.modal-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border-radius: 8px;
  padding: 10px 8px;
  color: #334155;
  font-size: 13px;
}

.modal-option:hover {
  background: #f8fafc;
}

.modal-option-main {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  cursor: pointer;
}

.modal-option-main input {
  width: 16px;
  min-width: auto;
  accent-color: #0f766e;
}

.relation-select {
  width: 132px;
  min-width: 132px;
  padding: 4px 5px;
  color: #334155;
  font-size: 11px;
}

.relation-select:disabled { opacity: 0.45; }

.lag-editor {
  display: flex;
  align-items: center;
  gap: 5px;
  color: #64748b;
  font-size: 12px;
}

.lag-editor.disabled { opacity: 0.45; }

.lag-editor input {
  width: 62px;
  min-width: 62px;
  padding: 4px 5px;
  text-align: right;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px 16px;
  border-top: 1px solid #edf1f4;
}
</style>
