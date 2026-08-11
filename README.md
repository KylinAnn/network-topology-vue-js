# Vue 双代号网络图前端（JavaScript 版）

本目录为 **TypeScript 主版本的 JavaScript 副本**，业务逻辑与 `app/vue-frontend` 对齐，便于在不使用 TypeScript 的环境中集成或二次开发。

完整概念说明见仓库根目录 [README.md](../../README.md)。

## 与 TS 版的区别

| 项目 | `vue-frontend`（TS） | `vue-frontend-js`（JS） |
|------|----------------------|-------------------------|
| 语言 | Vue 3 + TypeScript | Vue 3 + JavaScript |
| 开发端口 | 3001 | **3002** |
| 构建 | `vue-tsc` + Vite | 仅 Vite |
| localStorage 键 | `network-topology-*` | `network-topology-*-js`（互不冲突） |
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

## 扩展任务数据

在 `demoTasks.js` 增加任务条目，或通过 UI「源数据」编辑。注意：

1. `id` 唯一，`predecessorIds` 引用已有 `id`。
2. 不要手写 `endNode`；保存时自动 `assignTaskEndNodes`。
3. 多前置任务会自动生成汇合 FF 虚箭（见 `collectForkMergePairs`）。

## 维护说明

本目录由 TS 版复制并转换而来。若需同步 TS 版改动，可重新 emit/转换 lib 与 Vue 组件，或直接在 JS 版中平行修改。
