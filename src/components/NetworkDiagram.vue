<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import DiagramSVG from './DiagramSVG.vue'
import LegendItem from './LegendItem.vue'
import ScheduleDataPanel from './ScheduleDataPanel.vue'
import { parseMicrosoftProjectXml } from '@/lib/projectXml'
import {
  buildDiagramSchedule,
  dateToDay,
  getProjectSummary,
  PROJECT_START,
  STATUS_DATE} from '@/lib/schedule'
import {
  cloneTaskSources,
  cloneTasks,
  collectForkMergePairs,
  compileTasksToWorks,
  extractInitialTasks,
  sanitizeTasks,
  validateTasks} from '@/lib/taskNetwork'
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
} from '@/lib/diagramUtils'

const timeScale = ref(4.67)
const fontScale = ref(DEFAULT_FONT_SCALE)
const PROJECT_OPTIONS = [
  { name: '扬子中学新建楼', tag: '当前项目' },
  { name: '静安区95号C地块项目', tag: '施工计划' },
  { name: '长租房项目', tag: '施工计划' },
  { name: '华师大施工项目', tag: '施工计划' },
  { name: '闵行保障房项目', tag: '施工计划' },
  { name: '临港105-03地块项目', tag: '施工计划' },
]
const projectName = ref(PROJECT_OPTIONS[0].name)
const projectPickerOpen = ref(false)
const projectQuery = ref('')
const projectPickerRef = ref(null)
const currentTime = ref(new Date())
const DATA_STORAGE_KEY = 'network-topology-task-source-v2-js'
const PROJECT_STORAGE_KEY = 'network-topology-project-context-v1-js'
const LEGACY_DATA_STORAGE_KEY = 'network-topology-task-source-js'
const STATUS_DATE_STORAGE_KEY = 'network-topology-status-date-js'

function loadStatusDate() {
  try {
    const raw = localStorage.getItem(STATUS_DATE_STORAGE_KEY)
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  } catch {
    /* use default */
  }
  return STATUS_DATE
}

function loadProjectContext() {
  try {
    const raw = localStorage.getItem(PROJECT_STORAGE_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* use demo */
  }
  return {
    name: PROJECT_OPTIONS[0].name,
    projectStart: PROJECT_START,
    statusDate: loadStatusDate(),
    sourceFinish: null,
    calendarName: '连续日历',
    warnings: [],
  }
}

const projectContext = ref(loadProjectContext())
const projectStart = computed(() => projectContext.value.projectStart ?? PROJECT_START)
const scheduleCalendar = computed(() => ({
  date: projectStart.value,
  workingWeekDays: projectContext.value.workingWeekDays ?? [],
  nonWorkingDates: projectContext.value.nonWorkingDates ?? [],
  workingDates: projectContext.value.workingDates ?? [],
}))
const statusDate = ref(projectContext.value.statusDate ?? loadStatusDate())
const importInput = ref(null)
const importError = ref('')
const importWarnings = ref(projectContext.value.warnings ?? [])

function buildWorksFromTasks(tasks) {
  return compileTasksToWorks(tasks)
}

function buildForkMergePairs(tasks) {
  return collectForkMergePairs(tasks)
}

function loadSavedTasks() {
  try {
    const raw = localStorage.getItem(DATA_STORAGE_KEY)
      ?? localStorage.getItem(LEGACY_DATA_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const tasks = sanitizeTasks(parsed, scheduleCalendar.value)
        compileTasksToWorks(tasks)
        localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(cloneTaskSources(tasks)))
        localStorage.removeItem(LEGACY_DATA_STORAGE_KEY)
        return tasks
      }
    }
  } catch {
    /* use demo */
  }
  return cloneTasks(extractInitialTasks())
}

projectName.value = projectContext.value.name ?? PROJECT_OPTIONS[0].name
const draftTasks = ref(loadSavedTasks())
const savedWorks = ref(buildWorksFromTasks(draftTasks.value))
const savedForkPairs = ref(buildForkMergePairs(draftTasks.value))
const showSourceData = ref(false)
const saveError = ref('')
const summary = computed(() =>
  getProjectSummary(savedWorks.value, statusDate.value, scheduleCalendar.value, savedForkPairs.value),
)

const realWorks = computed(() => savedWorks.value.filter((work) => !work.isDummy))
const contractStart = computed(() => realWorks.value.reduce(
  (earliest, work) => work.plannedStart < earliest ? work.plannedStart : earliest,
  realWorks.value[0]?.plannedStart ?? projectStart.value,
))
const contractEnd = computed(() => realWorks.value.reduce(
  (latest, work) => (work.plannedEndDisplay ?? work.plannedEnd) > latest ? (work.plannedEndDisplay ?? work.plannedEnd) : latest,
  realWorks.value[0]?.plannedEndDisplay ?? realWorks.value[0]?.plannedEnd ?? projectStart.value,
))
const contractDays = computed(() => {
  const startDay = dateToDay(contractStart.value, scheduleCalendar.value)
  return realWorks.value.reduce(
    (latest, work) => Math.max(latest, dateToDay(work.plannedEnd, scheduleCalendar.value) - startDay),
    0,
  )
})
const diagramSchedule = computed(() => buildDiagramSchedule(
  savedWorks.value,
  statusDate.value,
  scheduleCalendar.value,
  savedForkPairs.value,
))
const completedWorks = computed(() => realWorks.value.filter((work) => work.actualEnd != null).length)
const activeWorks = computed(() => realWorks.value.filter((work) => work.actualStart != null && work.actualEnd == null).length)
const pendingWorks = computed(() => realWorks.value.length - completedWorks.value - activeWorks.value)
const criticalWorks = computed(() => diagramSchedule.value.resolvedWorks.filter((work) => !work.isDummy && work.critical).length)
const filteredProjects = computed(() => {
  const query = projectQuery.value.trim().toLowerCase()
  return PROJECT_OPTIONS.filter((project) => project.name.toLowerCase().includes(query))
})

function formatCurrentTime(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${year}.${month}.${day} ${hours}:${minutes}:${seconds}`
}

function toggleProjectPicker() {
  projectPickerOpen.value = !projectPickerOpen.value
  projectQuery.value = ''
}

function selectProject(name) {
  projectName.value = name
  projectPickerOpen.value = false
  projectQuery.value = ''
}

function handleRefresh() {
  window.location.reload()
}

function handleDocumentPointerDown(event) {
  if (!projectPickerRef.value?.contains(event.target)) projectPickerOpen.value = false
}

function handleDocumentKeyDown(event) {
  if (event.key === 'Escape') projectPickerOpen.value = false
}

let currentTimeTimer

function handleScaleUp() {
  timeScale.value = Math.min(timeScale.value + 0.5, 10)
}

function handleScaleDown() {
  timeScale.value = Math.max(timeScale.value - 0.5, 2)
}

function handleFontUp() {
  fontScale.value = Math.min(
    Math.round((fontScale.value + FONT_SCALE_STEP) * 10) / 10,
    FONT_SCALE_MAX,
  )
}

function handleFontDown() {
  fontScale.value = Math.max(
    Math.round((fontScale.value - FONT_SCALE_STEP) * 10) / 10,
    FONT_SCALE_MIN,
  )
}

function handleReset() {
  timeScale.value = 4.67
  fontScale.value = DEFAULT_FONT_SCALE
  statusDate.value = projectContext.value.statusDate ?? STATUS_DATE
  localStorage.removeItem(STATUS_DATE_STORAGE_KEY)
}

function handleStatusDateChange(event) {
  const value = event.target.value
  if (!value) return
  statusDate.value = value
  localStorage.setItem(STATUS_DATE_STORAGE_KEY, value)
  projectContext.value = { ...projectContext.value, statusDate: value }
  localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(projectContext.value))
}

function handleSaveData() {
  const error = validateTasks(draftTasks.value, scheduleCalendar.value)
  if (error) {
    saveError.value = error
    return
  }
  const normalized = sanitizeTasks(cloneTaskSources(draftTasks.value), scheduleCalendar.value)
  draftTasks.value = normalized
  savedWorks.value = buildWorksFromTasks(normalized)
  savedForkPairs.value = buildForkMergePairs(normalized)
  localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(cloneTaskSources(normalized)))
  saveError.value = ''
}

function handleRestoreData() {
  draftTasks.value = cloneTasks(extractInitialTasks())
  savedWorks.value = buildWorksFromTasks(draftTasks.value)
  savedForkPairs.value = buildForkMergePairs(draftTasks.value)
  localStorage.removeItem(DATA_STORAGE_KEY)
  localStorage.removeItem(LEGACY_DATA_STORAGE_KEY)
  localStorage.removeItem(PROJECT_STORAGE_KEY)
  projectContext.value = {
    name: PROJECT_OPTIONS[0].name,
    projectStart: PROJECT_START,
    statusDate: STATUS_DATE,
    sourceFinish: null,
    calendarName: '连续日历',
    warnings: [],
  }
  projectName.value = projectContext.value.name
  statusDate.value = STATUS_DATE
  importWarnings.value = []
  importError.value = ''
  saveError.value = ''
}

function openProjectXmlPicker() {
  importInput.value?.click()
}

async function handleProjectXmlImport(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  importError.value = ''
  try {
    const parsed = parseMicrosoftProjectXml(await file.text(), file.name)
    const importedCalendar = {
      date: parsed.project.projectStart,
      workingWeekDays: parsed.project.workingWeekDays ?? [],
      nonWorkingDates: parsed.project.nonWorkingDates ?? [],
      workingDates: parsed.project.workingDates ?? [],
    }
    const normalized = sanitizeTasks(parsed.tasks, importedCalendar)
    const error = validateTasks(normalized, importedCalendar)
    if (error) throw new Error(error)
    compileTasksToWorks(normalized)
    projectContext.value = { ...parsed.project, warnings: parsed.warnings }
    projectName.value = parsed.project.name
    statusDate.value = parsed.project.statusDate
    draftTasks.value = normalized
    savedWorks.value = buildWorksFromTasks(normalized)
    savedForkPairs.value = buildForkMergePairs(normalized)
    importWarnings.value = parsed.warnings
    localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(cloneTaskSources(normalized)))
    localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(projectContext.value))
    localStorage.setItem(STATUS_DATE_STORAGE_KEY, statusDate.value)
  } catch (error) {
    importError.value = error instanceof Error ? error.message : '导入 XML 失败'
  }
}

onMounted(() => {
  currentTimeTimer = window.setInterval(() => {
    currentTime.value = new Date()
  }, 1000)
  document.addEventListener('mousedown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeyDown)
})

onUnmounted(() => {
  window.clearInterval(currentTimeTimer)
  document.removeEventListener('mousedown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeyDown)
})
</script>

<template>
  <div class="page">
    <div class="network-shell">
    <header class="header">
      <div class="network-topbar-left">
        <h1 class="title">双代号网络图</h1>
        <div ref="projectPickerRef" class="project-picker">
          <button
            type="button"
            class="network-project-trigger"
            aria-haspopup="dialog"
            :aria-expanded="projectPickerOpen"
            @click.stop="toggleProjectPicker"
          >
            <span><b>项目名称：</b><strong>{{ projectName }}</strong></span>
            <span class="project-trigger-chevron" aria-hidden="true" />
          </button>

          <div v-if="projectPickerOpen" class="project-picker-popover" role="dialog" aria-label="选择项目" @click.stop>
            <div class="project-picker-head">
              <div>
                <strong>切换项目</strong>
                <span>选择后更新当前页面项目上下文</span>
              </div>
              <button type="button" class="project-picker-close" aria-label="关闭项目选择" @click="projectPickerOpen = false">×</button>
            </div>
            <label class="project-search">
              <span aria-hidden="true">⌕</span>
              <input v-model="projectQuery" autofocus placeholder="搜索项目名称" aria-label="搜索项目名称" />
            </label>
            <div class="project-option-list" role="listbox" aria-label="项目列表">
              <button
                v-for="project in filteredProjects"
                :key="project.name"
                type="button"
                class="project-option"
                :class="{ 'is-selected': project.name === projectName }"
                role="option"
                :aria-selected="project.name === projectName"
                @click="selectProject(project.name)"
              >
                <span class="project-option-main">
                  <strong>{{ project.name }}</strong>
                  <small>{{ project.tag }}</small>
                </span>
                <span v-if="project.name === projectName" class="project-option-check" aria-hidden="true">✓</span>
              </button>
              <div v-if="filteredProjects.length === 0" class="project-empty">未找到匹配的项目</div>
            </div>
          </div>
        </div>
        <div class="network-contract-meta" aria-label="合同信息">
          <span><b>理想开始：</b><strong>{{ contractStart }}</strong></span>
          <span><b>理想完成：</b><strong>{{ contractEnd }}</strong></span>
          <span><b>基准总工期：</b><strong>{{ contractDays }}天</strong></span>
        </div>
      </div>

      <div class="network-topbar-actions">
        <input ref="importInput" class="project-file-input" type="file" accept=".xml,text/xml,application/xml" @change="handleProjectXmlImport" />
        <button type="button" class="network-import-button" @click="openProjectXmlPicker">导入 Project XML</button>
        <button type="button" class="network-refresh-button" title="刷新" aria-label="刷新页面" @click="handleRefresh">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8.1 8.1 0 0 0-14.7-4.7L3 9m0 0V4m0 5h5M4 13a8.1 8.1 0 0 0 14.7 4.7L21 15m0 0v5m0-5h-5" /></svg>
          <span>刷新</span>
        </button>
        <time class="network-clock" :datetime="currentTime.toISOString()">
          <span class="network-live-dot" aria-hidden="true" />
          {{ formatCurrentTime(currentTime) }}
        </time>
      </div>
    </header>

    <p v-if="importError" class="network-import-message is-error">{{ importError }}</p>
    <details v-if="importWarnings.length" class="network-import-message">
      <summary>导入完成，{{ importWarnings.length }} 条提示</summary>
      <ul><li v-for="warning in importWarnings" :key="warning">{{ warning }}</li></ul>
    </details>

    <section class="network-summary-grid" aria-label="项目网络图摘要">
      <article class="network-summary-card tone-primary">
        <div class="network-summary-row"><span>网络工作总数</span><strong>{{ realWorks.length }}</strong></div>
      </article>
      <article class="network-summary-card tone-orange">
        <div class="network-summary-row"><span>关键路径工作</span><strong>{{ criticalWorks }}</strong></div>
      </article>
      <article class="network-summary-card tone-green">
        <div class="network-summary-row"><span>已完成</span><strong>{{ completedWorks }}</strong></div>
      </article>
      <article class="network-summary-card tone-red">
        <div class="network-summary-row"><span>进行中</span><strong>{{ activeWorks }}</strong></div>
      </article>
      <article class="network-summary-card tone-cyan">
        <div class="network-summary-row"><span>待开始</span><strong>{{ pendingWorks }}</strong></div>
      </article>
      <article class="network-summary-card tone-primary">
        <div class="network-summary-row"><span>预测总工期</span><strong>{{ summary.totalDays }}d</strong></div>
      </article>
    </section>

    <section class="network-card">
      <div class="canvas-wrap">
        <div class="canvas-inner" :style="{ minWidth: `${80 + summary.totalDays * timeScale + 100}px` }">
          <DiagramSVG
            :works="savedWorks"
            :fork-merge-pairs="savedForkPairs"
            :px-per-day="timeScale"
            :font-scale="fontScale"
            :status-date="statusDate"
            :project-start="scheduleCalendar"
          />
        </div>
      </div>

      <footer class="footer">
        <div class="legend">
          <LegendItem color="#c0392b" label="关键路径" thick />
          <LegendItem color="#2980b9" label="非关键" />
          <LegendItem color="#00897b" label="自由时差（波浪虚线）" wavy />
          <LegendItem color="#64748b" label="逻辑关系 / 竣工汇合（虚线）" />
          <div class="duration-deviation-legend">
            <span class="deviation-positive">+2d</span>
            <span class="deviation-separator">/</span>
            <span class="deviation-negative">-1d</span>
            <span>工期偏差</span>
          </div>
          <LegendItem color="#f59e0b" label="当前时间" status-line />
        </div>
        <div class="network-legend-controls">
          <button
            type="button"
            class="zoom-reset source-toggle"
            :class="{ active: showSourceData }"
            @click="showSourceData = !showSourceData"
          >{{ showSourceData ? '收起源数据' : '编辑源数据' }}</button>
          <div class="network-zoom" title="时间轴缩放" aria-label="时间轴缩放">
            <span class="zoom-label">时间</span>
            <button type="button" aria-label="缩小时间轴" @click="handleScaleDown">−</button>
            <strong>{{ Math.round((timeScale / 4.67) * 100) }}%</strong>
            <button type="button" aria-label="放大时间轴" @click="handleScaleUp">＋</button>
          </div>
          <div class="network-zoom" title="图内字号" aria-label="图内字号">
            <span class="zoom-label">字号</span>
            <button type="button" aria-label="缩小图内字号" @click="handleFontDown">−</button>
            <strong>{{ Math.round(fontScale * 100) }}%</strong>
            <button type="button" aria-label="放大图内字号" @click="handleFontUp">＋</button>
          </div>
          <button type="button" class="zoom-reset" @click="handleReset">重置</button>
        </div>
      </footer>
    </section>

    <ScheduleDataPanel
      v-if="showSourceData"
      :tasks="draftTasks"
      :save-error="saveError"
      :project-start="scheduleCalendar"
      @save="handleSaveData"
      @restore="handleRestoreData"
    />
    </div>
  </div>
</template>

<style scoped>
.page {
  min-height: 100vh;
  color: #1f2937;
  background:
    radial-gradient(circle at 4% 0%, rgba(61, 104, 245, 0.1), transparent 26%),
    radial-gradient(circle at 96% 7%, rgba(102, 136, 251, 0.06), transparent 24%),
    linear-gradient(180deg, #f8fbff 0%, #f1f5fb 100%);
}

.network-shell {
  width: min(100%, 1920px);
  min-height: 100vh;
  margin: 0 auto;
  padding: 20px 22px 24px;
}

.header {
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 16px;
}

.network-topbar-left {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  column-gap: 16px;
  row-gap: 9px;
}

.title {
  margin: 0;
  min-height: 38px;
  display: inline-flex;
  align-items: center;
  color: #293449;
  font-family: "Hiragino Sans GB", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 20px;
  font-style: italic;
  font-weight: 700;
  letter-spacing: 0.3px;
  line-height: 1;
  transform: skewX(-3deg);
}

.subtitle {
  margin: 2px 0 0;
  font-size: 12px;
  color: #9ca3af;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.network-topbar-tools {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 14px;
}

.project-file-input {
  display: none;
}

.network-import-button {
  border: 1px solid #8ca6f4;
  border-radius: 7px;
  background: #eef3ff;
  color: #3451a4;
  font-size: 12px;
  font-weight: 650;
  padding: 8px 11px;
}

.network-import-message {
  margin: -6px 0 12px;
  border: 1px solid #f0d58a;
  border-radius: 8px;
  background: #fffbeb;
  color: #854d0e;
  font-size: 12px;
  padding: 8px 12px;
}

.network-import-message.is-error {
  border-color: #fecaca;
  background: #fef2f2;
  color: #b91c1c;
}

.network-import-message summary {
  cursor: pointer;
  font-weight: 650;
}

.network-import-message ul {
  margin: 8px 0 0;
  padding-left: 20px;
}

.project-picker {
  position: relative;
  min-width: 0;
}

.network-project-trigger {
  width: max-content;
  max-width: min(100%, 360px);
  min-width: 0;
  height: 38px;
  padding: 0 11px;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  border: 1px solid #e5eaf4;
  border-radius: 9px;
  color: #445066;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 5px 14px rgba(61, 104, 245, 0.035);
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}

.network-project-trigger b {
  color: #6b7280;
  font-weight: 500;
}

.network-project-trigger strong {
  font-weight: 800;
}

.network-project-trigger:hover {
  color: #2f5ce8;
  border-color: #cbd9ff;
  background: #fff;
}

.project-trigger-chevron {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-right: 1.5px solid #9aa4b2;
  border-bottom: 1.5px solid #9aa4b2;
  transform: rotate(45deg) translateY(-2px);
}

.project-picker-popover {
  position: absolute;
  z-index: 40;
  top: calc(100% + 9px);
  left: 0;
  width: min(370px, calc(100vw - 36px));
  padding: 14px;
  border: 1px solid #e2e9f5;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.98);
  box-shadow: 0 18px 45px rgba(28, 44, 84, 0.16);
}

.project-picker-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 0 2px 11px;
}

.project-picker-head > div {
  display: grid;
  gap: 3px;
}

.project-picker-head strong {
  color: #1f2937;
  font-size: 14px;
}

.project-picker-head span {
  color: #9aa4b2;
  font-size: 11px;
}

.project-picker-close {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 7px;
  color: #9aa4b2;
  background: transparent;
  font-size: 19px;
  line-height: 1;
  cursor: pointer;
}

.project-picker-close:hover {
  color: #3d68f5;
  background: #eef3ff;
}

.project-search {
  height: 38px;
  padding: 0 11px;
  display: flex;
  align-items: center;
  gap: 7px;
  border: 1px solid #e5eaf4;
  border-radius: 10px;
  color: #8a94a3;
  background: #f8faff;
}

.project-search:focus-within {
  border-color: #9db5ff;
  box-shadow: 0 0 0 3px rgba(61, 104, 245, 0.1);
}

.project-search > span {
  font-size: 19px;
  line-height: 1;
  transform: rotate(-20deg);
}

.project-search input {
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: 0;
  color: #374151;
  background: transparent;
  font: inherit;
  font-size: 12px;
}

.project-search input::placeholder {
  color: #a6afbc;
}

.project-option-list {
  max-height: 272px;
  margin-top: 9px;
  overflow-y: auto;
}

.project-option {
  width: 100%;
  min-height: 52px;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: 0;
  border-radius: 10px;
  color: #374151;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.project-option:hover,
.project-option.is-selected {
  background: #f2f6ff;
}

.project-option-main {
  min-width: 0;
  display: grid;
  gap: 4px;
}

.project-option-main strong {
  overflow: hidden;
  color: #374151;
  font-size: 13px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-option-main small {
  color: #9aa4b2;
  font-size: 11px;
}

.project-option-check {
  flex-shrink: 0;
  color: #3d68f5;
  font-size: 16px;
  font-weight: 800;
}

.project-empty {
  padding: 22px 8px;
  color: #9aa4b2;
  font-size: 12px;
  text-align: center;
}

.network-contract-meta {
  min-width: 0;
  margin-left: 4px;
  display: flex;
  align-items: center;
  gap: 19px;
  color: #445066;
  font-size: 12px;
  white-space: nowrap;
}

.network-contract-meta span {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
}

.network-contract-meta b {
  color: #8a94a3;
  font-weight: 500;
}

.network-contract-meta strong {
  color: #445066;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.network-topbar-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 11px;
}

.network-refresh-button {
  height: 32px;
  padding: 0 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid #b8c8f7;
  border-radius: 9px;
  color: #3d68f5;
  background: rgba(255, 255, 255, 0.9);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}

.network-refresh-button svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2;
}

.network-refresh-button:hover {
  color: #fff;
  border-color: #3d68f5;
  background: #3d68f5;
  box-shadow: 0 8px 18px rgba(61, 104, 245, 0.22);
}

.network-clock {
  height: 32px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: #4b5563;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.network-live-dot {
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  border-radius: 999px;
  background: #24a269;
  box-shadow: 0 0 0 3px rgba(36, 162, 105, 0.12);
}

.network-summary-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}

.network-summary-card {
  --summary-color: #3d68f5;
  min-height: 70px;
  padding: 15px 21px 15px 17px;
  display: flex;
  align-items: center;
  border: 1px solid rgba(230, 236, 245, 0.95);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 12px 28px rgba(28, 44, 84, 0.08);
}

.network-summary-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}

.network-summary-row span {
  min-width: 0;
  overflow: hidden;
  color: #4b5563;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.network-summary-row strong {
  flex-shrink: 0;
  margin-left: auto;
  color: var(--summary-color);
  font-family: "DIN Alternate", "Arial Narrow", "Roboto Condensed", Arial, sans-serif;
  font-size: 26px;
  font-style: italic;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -1px;
  font-variant-numeric: tabular-nums;
}

.network-summary-card.tone-primary { --summary-color: #3d68f5; }
.network-summary-card.tone-orange { --summary-color: #f59e0b; }
.network-summary-card.tone-red { --summary-color: #e24b4b; }
.network-summary-card.tone-green { --summary-color: #1f9d68; }
.network-summary-card.tone-cyan { --summary-color: #12a3b4; }

.meta {
  display: none;
  gap: 16px;
  font-size: 12px;
  color: #6b7280;
}

@media (min-width: 1024px) {
  .meta {
    display: flex;
  }
}

.meta strong {
  color: #374151;
}

.meta .amber {
  color: #d97706;
}

.meta .red {
  color: #c0392b;
}

.status-date-control {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 1px solid #fde68a;
  border-radius: 8px;
  background: #fffbeb;
  cursor: pointer;
}

.status-date-input {
  height: 28px;
  padding: 0 6px;
  border: 1px solid #fcd34d;
  border-radius: 6px;
  background: #fff;
  font-size: 11px;
  color: #92400e;
  cursor: pointer;
}

.status-date-input:focus {
  outline: 2px solid #f59e0b;
  outline-offset: 1px;
}

.scale-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #f9fafb;
}

.control-label {
  padding: 0 2px 0 4px;
  font-size: 10px;
  color: #9ca3af;
  user-select: none;
}

.scale-controls button {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #6b7280;
  cursor: pointer;
}

.scale-controls button:hover {
  background: #e5e7eb;
}

.reset-btn {
  height: 36px;
  padding: 0 10px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #f9fafb;
  font-size: 10px;
  color: #6b7280;
  cursor: pointer;
}

.reset-btn:hover {
  background: #e5e7eb;
}

.data-btn {
  height: 36px;
  padding: 0 10px;
  border: 1px solid #b7d6d2;
  border-radius: 8px;
  background: #f0fdfa;
  color: #0f766e;
  font-size: 11px;
  cursor: pointer;
}

.data-btn:hover,
.data-btn.active {
  background: #ccfbf1;
}

.network-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid rgba(230, 236, 245, 0.95);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.95);
  box-shadow: 0 14px 34px rgba(28, 44, 84, 0.08);
}

.canvas-wrap {
  max-width: 100%;
  overflow: auto;
  background: linear-gradient(180deg, #fbfdff 0%, #f7faff 100%);
  scrollbar-color: #cad6ef transparent;
  scrollbar-width: thin;
}

.canvas-inner {
  min-height: 600px;
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
}

.canvas-inner :deep(svg) {
  display: block;
  min-width: 0;
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(39, 64, 113, 0.06);
}

.footer {
  min-height: 48px;
  padding: 10px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  border-top: 1px solid #edf1f7;
  font-size: 12px;
  color: #6b7280;
}

.legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 13px 19px;
}

.duration-deviation-legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.duration-deviation-legend .deviation-positive {
  color: #d97706;
  font-weight: 700;
}

.duration-deviation-legend .deviation-negative {
  color: #00897b;
  font-weight: 700;
}

.duration-deviation-legend .deviation-separator {
  color: #d1d5db;
}

.network-legend-controls {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.network-zoom {
  height: 34px;
  padding: 3px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  border: 1px solid #e5eaf4;
  border-radius: 11px;
  background: #f8faff;
}

.network-zoom button,
.network-zoom strong,
.network-zoom .zoom-label {
  height: 26px;
  min-width: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #5f6b7b;
  font-size: 14px;
  line-height: 1;
}

.network-zoom button {
  cursor: pointer;
}

.network-zoom button:hover {
  color: #3d68f5;
  background: #eaf0ff;
}

.network-zoom strong {
  min-width: 44px;
  color: #3d68f5;
  font-size: 11px;
  font-weight: 800;
}

.network-zoom .zoom-label {
  min-width: 34px;
  padding: 0 4px;
  color: #8a94a3;
  font-size: 11px;
}

.zoom-reset {
  height: 34px;
  padding: 0 10px;
  border: 1px solid #e5eaf4;
  border-radius: 11px;
  color: #8a94a3;
  background: #f8faff;
  font-size: 11px;
  cursor: pointer;
}

.zoom-reset:hover {
  color: #3d68f5;
  border-color: #cbd9ff;
  background: #eef3ff;
}

.source-toggle.active {
  color: #115e59;
  border-color: #99d5cd;
  background: #ecfdf5;
}

@media (max-width: 1180px) {
  .header {
    align-items: flex-start;
  }

  .network-contract-meta {
    flex-wrap: wrap;
    gap: 6px 14px;
    white-space: normal;
  }

  .network-summary-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .network-shell {
    padding: 12px 12px 18px;
  }

  .network-topbar-left {
    align-items: flex-start;
    flex-direction: column;
    gap: 9px;
  }

  .network-contract-meta {
    margin-left: 0;
  }

  .network-topbar-actions {
    gap: 8px;
  }

  .network-clock {
    font-size: 11px;
  }

  .network-summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 9px;
  }

  .network-summary-card {
    min-height: 64px;
    padding: 12px 16px 12px 12px;
  }

  .network-summary-row span {
    font-size: 12px;
  }

  .network-summary-row strong {
    font-size: 21px;
  }

  .footer {
    align-items: flex-start;
    flex-direction: column;
  }

  .network-legend-controls {
    width: 100%;
    justify-content: flex-end;
    margin-left: 0;
  }
}
</style>
