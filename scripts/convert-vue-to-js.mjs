import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')

function convertScript(src) {
  let s = src
  s = s.replace(/<script setup lang="ts">/, '<script setup>')
  s = s.replace(/^import type \{[^}]+\} from [^\n]+\n/gm, '')
  s = s.replace(/,\s*type [A-Za-z,\s|]+(?=\} from)/g, '')
  s = s.replace(/\btype [A-Za-z]+ = \{[\s\S]*?\}\n\n/g, '')
  s = s.replace(/:\s*ReturnType<typeof [^>]+>/g, '')
  s = s.replace(/:\s*'completed' \| 'in_progress' \| 'not_started'/g, '')
  s = s.replace(/:\s*'actualStart' \| 'actualEnd'/g, '')
  s = s.replace(/:\s*TooltipRow\[\]/g, '')
  s = s.replace(/:\s*ResolvedWork\b/g, '')
  s = s.replace(/:\s*WorkSchedule\[\]/g, '')
  s = s.replace(/:\s*ForkMergePair\[\]/g, '')
  s = s.replace(/:\s*TaskInput\[\]/g, '')
  s = s.replace(/:\s*TaskInput\b/g, '')
  s = s.replace(/:\s*TaskSource\[\]/g, '')
  s = s.replace(/:\s*string\b/g, '')
  s = s.replace(/:\s*number\b/g, '')
  s = s.replace(/:\s*boolean\b/g, '')
  s = s.replace(/:\s*Event\b/g, '')
  s = s.replace(/:\s*MouseEvent\b/g, '')
  s = s.replace(/:\s*HTMLElement \| null/g, '')
  s = s.replace(/:\s*ResizeObserver \| null/g, '')
  s = s.replace(/:\s*Record<number, \{ x: number; y: number \}>/g, '')
  s = s.replace(/ as TaskSource\[\]/g, '')
  s = s.replace(/ as HTMLInputElement/g, '')
  s = s.replace(/\(name\): name is string =>/g, '(name) =>')
  s = s.replace(/\(p\): p is TaskInput =>/g, '(p) =>')
  s = s.replace(/\(t\): t is TaskInput =>/g, '(t) =>')
  s = s.replace(/\(id: string \| number\)/g, '(id)')
  s = s.replace(/\): EdgeCtx =>/g, ') =>')
  s = s.replace(/ref<string \| null>\(null\)/g, 'ref(null)')
  s = s.replace(/ref<number \| null>\(null\)/g, 'ref(null)')
  s = s.replace(/ref<string\[\]>\(\[\]\)/g, 'ref([])')

  // defineProps generic -> runtime (LegendItem)
  s = s.replace(
    /defineProps<\{[\s\S]*?\}>\(\)/,
    `defineProps({
  color: { type: String, required: true },
  label: { type: String, required: true },
  thick: Boolean,
  wavy: Boolean,
  statusLine: Boolean,
  badge: Boolean,
  dashed: Boolean,
})`,
  )

  // ScheduleDataPanel props/emits
  s = s.replace(
    /defineProps<\{\s*tasks: TaskInput\[\]\s*saveError: string\s*\}>\(\)/,
    `defineProps({
  tasks: { type: Array, required: true },
  saveError: { type: String, default: '' },
})`,
  )
  s = s.replace(
    /defineEmits<\{\s*save: \[\]\s*restore: \[\]\s*\}>\(\)/,
    "defineEmits(['save', 'restore'])",
  )

  // WorkEdgeTooltip props
  s = s.replace(
    /withDefaults\(\s*defineProps<\{[\s\S]*?\}>\(\),\s*\{[\s\S]*?\}\s*\)/,
    `defineProps({
  work: { type: Object, required: true },
  anchorX: { type: Number, required: true },
  anchorY: { type: Number, required: true },
  svgWidth: { type: Number, required: true },
  svgHeight: { type: Number, required: true },
  fontScale: { type: Number, default: 1 },
  statusDate: { type: String, default: undefined },
  projectStart: { type: String, default: undefined },
})`,
  )

  // NodeTimeTooltip props
  s = s.replace(
    /withDefaults\(\s*defineProps<\{[\s\S]*?fontScale\?: number\s*\}>\(\),\s*\{\s*fontScale: DEFAULT_FONT_SCALE,\s*\}\s*\)/,
    `defineProps({
  info: { type: Object, required: true },
  pos: { type: Object, required: true },
  svgWidth: { type: Number, required: true },
  svgHeight: { type: Number, required: true },
  timelineBottom: { type: Number, required: true },
  pinned: { type: Boolean, required: true },
  fontScale: { type: Number, default: 1 },
})`,
  )

  // DiagramSVG props
  s = s.replace(
    /withDefaults\(\s*defineProps<\{[\s\S]*?projectStart\?: string\s*\}>\(\),\s*\{[\s\S]*?projectStart: PROJECT_START,\s*\}\s*\)/,
    `defineProps({
  works: { type: Array, required: true },
  forkMergePairs: { type: Array, default: () => [] },
  pxPerDay: { type: Number, required: true },
  fontScale: { type: Number, default: DEFAULT_FONT_SCALE },
  statusDate: { type: String, default: STATUS_DATE },
  projectStart: { type: String, default: PROJECT_START },
})`,
  )

  return s
}

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    if (fs.statSync(p).isDirectory()) walk(p)
    else if (name.endsWith('.vue')) {
      const raw = fs.readFileSync(p, 'utf8')
      const m = raw.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)
      if (!m) continue
      const converted = convertScript(`<script setup lang="ts">${m[1]}</script>`)
      const out = raw.replace(/<script setup lang="ts">[\s\S]*?<\/script>/, converted)
      fs.writeFileSync(p, out)
      console.log('converted', path.relative(root, p))
    }
  }
}

walk(root)
