# Vue 双代号网络图前端（JavaScript 版）

本目录为 **TypeScript 主版本的 JavaScript 副本**，业务逻辑与 `app/vue-frontend` 对齐，便于在不使用 TypeScript 的环境中集成或二次开发。

完整概念说明见仓库根目录 [README.md](../../README.md)。

## 与 TS 版的区别

| 项目 | `vue-frontend`（TS） | `vue-frontend-js`（JS） |
|------|----------------------|-------------------------|
| 语言 | Vue 3 + TypeScript | Vue 3 + JavaScript |
| 开发端口 | 3001 | **3002** |
| 构建 | `vue-tsc` + Vite | 仅 Vite |
| localStorage 键 | `network-topology-*` | `network-topology-task-source-v2-js` |
| 源码扩展名 | `.ts` | `.js` |

两版可同时运行，localStorage 数据互不影响。

## 本地运行

```bash
npm install
npm run dev    # http://localhost:3002
```

生产构建：

```bash
npm run build
npm run preview
```

## 源码入口

| 路径 | 说明 |
|------|------|
| `src/main.js` | 应用挂载 |
| `src/App.vue` | 根组件 → `NetworkDiagram` |
| `src/components/NetworkDiagram.vue` | 页面壳、工具栏、localStorage |
| `src/components/DiagramSVG.vue` | SVG 网络图 |
| `src/data/demoTasks.js` | 演示任务数据 |
| `src/lib/taskNetwork.js` | 任务 → 双代号箭线 |
| `src/lib/schedule.js` | 调度与关键路径 |
| `src/lib/diagramLayout.js` | 节点行布局 |
| `src/lib/diagramUtils.js` | SVG 路径与标签 |

## 源数据模型

`demoTasks.js` 和 localStorage 只保存计划的真正源数据：工期、FS 前置关系及每条关系的前置间隔。实际起止是执行状态，不是基准计划的输入。一条任务示例：

```js
{
  id: 'B区1F结构',
  label: 'B区1F结构',
  durationDays: 15,
  predecessors: [
    { taskId: 'B区基础结构及回填', lagDays: 2 },
  ],
  actualStart: '2025-06-19',
  actualEnd: '2025-07-04',
}
```

当前关系类型固定为 FS（前置完成 → 本工作开始）；`lagDays` 是前置完成到本工作开始之间的等待天数。计划日期和 CPM 结果均不可编辑：

- 正推：`ES = max(前置 EF + 关系间隔)`，`EF = ES + 工期`。
- 反推：末端工作以正推完成日为反推锺点，计算 LS/LF。
- 总时差：`TF = LS - ES`；`TF = 0` 的工作是基准关键工作。
- `endNode`、计划起止日、最迟起止日和关键性都是派生字段，不应手写或持久化。

## 扩展任务数据

在 `demoTasks.js` 增加任务条目，或通过 UI「源数据」编辑。注意：

1. `id` 唯一，`predecessors[].taskId` 引用已有 `id`。
2. `durationDays` 为非负整数；`lagDays` 为非负整数。
3. 不要手写 `plannedStart`/`plannedEnd`/`latestStart`/`latestEnd`/`endNode`；保存后会自动正推、反推并分配节点。
4. 多前置任务会自动生成汇合关系余量虚线（见 `collectForkMergePairs`）。

旧版以 `plannedStart`/`plannedEnd` 和 `predecessorIds` 保存的 localStorage 数据会在首次加载时迁移：工期取旧日期差，旧前置关系的间隔默认为 0；旧日期不会被误当作新的关系间隔。

## 维护说明

本目录由 TS 版复制并转换而来。若需同步 TS 版改动，可重新 emit/转换 lib 与 Vue 组件，或直接在 JS 版中平行修改。
