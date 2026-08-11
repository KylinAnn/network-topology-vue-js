# CPM 正推、反推与关键路径计算

本文面向维护调度计算代码的开发者，解释本项目如何根据工期、前置关系和间隔天数计算 ES/EF/LS/LF、时差和关键工作。

## 1. 代码边界

与 CPM 相关的职责分布如下：

| 文件 | 职责 |
|---|---|
| `src/lib/cpm.js` | 纯 CPM 内核：关系归一化、拓扑排序、正推、反推、时差 |
| `src/lib/taskNetwork.js` | 源数据清洗、日期映射、双代号节点分配、网图编译 |
| `src/lib/schedule.js` | 日期与天数互转、实际进度预测和偏差传导 |
| `src/components/ScheduleDataPanel.vue` | 工期、前置关系、关系类型和 Lag 的编辑界面 |

`cpm.js` 只计算基准计划，不读取实际开工/完工日期，也不负责网图的几何布局。这个边界很重要：基准计划必须是工期和逻辑关系的唯一派生结果，不能再由人工日期反向覆盖。

## 2. 时间模型

内核不直接计算日期，而是计算相对项目开始时刻的“天数偏移”。

- 项目开始时刻为第 `0` 天。
- 工作使用半开区间 `[start, finish)`。
- 工期公式始终为 `finish = start + duration`。

例如，工作 A 在第 2 天开始，工期为 3 天：

```text
ES = 2
EF = 2 + 3 = 5
时间区间 = [2, 5)
```

`taskNetwork.js` 最后通过 `dayToDate()` 将数值映射为日期。目前 `schedule.js` 使用自然日加减，不会自动跳过周末和节假日。

> 重要：`plannedEnd` 对应 EF 时刻，是半开区间的右边界，不是“包含式的最后一个施工日”。

## 3. 输入和输出

源任务的最小结构：

```js
{
  id: 'B',
  label: '工作 B',
  durationDays: 5,
  predecessors: [
    {
      taskId: 'A',
      relationType: 'FS',
      lagDays: 2,
    },
  ],
}
```

CPM 为每项工作派生：

| 字段 | 含义 |
|---|---|
| `earlyStartDay` / ES | 最早开始时刻 |
| `earlyFinishDay` / EF | 最早完成时刻 |
| `lateStartDay` / LS | 不影响项目完成的最晚开始时刻 |
| `lateFinishDay` / LF | 不影响项目完成的最晚完成时刻 |
| `totalFloatDays` / TF | 总时差，`LS - ES` |
| `freeFloatDays` / FF | 不推迟任一直接后续工作的可用时间 |
| `critical` | `totalFloatDays === 0` |

这些都是派生字段，不应当作源数据持久化。

## 4. 关系的统一表达

设：

- `P` 是前置工作，`S` 是后续工作。
- `D(P)` 和 `D(S)` 是两项工作的工期。
- `L` 是该条关系的 `lagDays`。
- `startOffset(D) = 0`。
- `finishOffset(D) = D`。

对任意关系 `XY`，`X` 是前置工作的锚点，`Y` 是后续工作的锚点：

```text
S.start + offset(Y, D(S))
    >= P.start + offset(X, D(P)) + L
```

移项后，所有关系都能变成同一种“后续开始下界”：

```text
S.start >= P.start + weight

weight = offset(X, D(P)) - offset(Y, D(S)) + L
```

| 关系 | 业务含义 | `weight` | 正推对 S.ES 的约束 |
|---|---|---:|---|
| FS | 前置完成 → 后续开始 | `D(P) + L` | `S.ES >= P.EF + L` |
| SS | 前置开始 → 后续开始 | `L` | `S.ES >= P.ES + L` |
| FF | 前置完成 → 后续完成 | `D(P) - D(S) + L` | `S.ES >= P.EF + L - D(S)` |
| SF | 前置开始 → 后续完成 | `-D(S) + L` | `S.ES >= P.ES + L - D(S)` |

代码中没有直接保存 `weight`，而是在 `forwardConstraintStartDay()` 中通过“前置锚点 - 后续完成偏移”得到同样的结果。

## 5. 拓扑排序

正推之前必须确保：计算任务时，它的所有前置任务已经计算完成。

`topologicallySortTasks()` 使用 Kahn 算法：

1. 统计每项任务的入度，即有多少个前置任务。
2. 将入度为 0 的任务放入就绪队列。
3. 取出一项任务，将它的后续任务入度减 1。
4. 某个后续任务入度降为 0 时，加入就绪队列。
5. 重复直到队列为空。

如果排序结果数量小于任务数量，说明存在循环依赖，例如 `A → B → C → A`。这种网络没有可用的正推顺序，内核会直接抛错。

## 6. 正推：计算 ES/EF

正推按拓扑顺序遍历任务。

无前置任务：

```text
ES = 0
EF = ES + duration
```

有前置任务：

```text
ES = max(0, 所有前置关系计算出的开始下界)
EF = ES + duration
```

多个前置必须取最大值，因为后续工作要等所有约束都满足，真正决定它开始时间的是“最晚释放”的那条关系。

所有工作正推完成后：

```text
forwardFinish = max(所有工作的 EF)
```

当调用方传入 `requiredFinishDay` 时，当前代码使用：

```text
requiredFinishDay = max(传入值, forwardFinish)
```

因此，当前实现只会表达“比最早完成更宽松的要求”，不会产生负时差。如果后续需要表达合同日期早于计算工期的不可行状态，这一处不能再强制取 `max`。

## 7. 反推：计算 LS/LF

反推按拓扑顺序的倒序遍历任务。先给每项工作加上项目完成上界：

```text
LF <= requiredFinishDay
```

对于关系 `P → S`，将正推的关系约束反向移项，得到前置工作的最晚完成上界：

| 关系 | P 的 LF 上界 |
|---|---|
| FS | `S.LS - L` |
| SS | `S.LS - L + D(P)` |
| FF | `S.LF - L` |
| SF | `S.LF - L + D(P)` |

一项工作有多个后续约束时：

```text
LF = min(requiredFinishDay, 所有后续关系给出的 LF 上界)
LS = LF - duration
```

这里必须取最小值，因为前置工作不能破坏任何一条后续约束，最早到期的那个上界最严格。

`backwardPredecessorFinishBound()` 就是这张表的代码实现。

## 8. 时差与关键工作

总时差：

```text
TF = LS - ES
TF = LF - EF
```

当前数据模型只允许整数工期和非负整数 Lag，因此内核直接使用 `totalFloatDays === 0` 判断关键工作。如果将来支持小时或小数天，应改为容差判断：

```js
Math.abs(totalFloatDays) < 1e-9
```

自由时差按所有直接后续关系的最小余量计算。对单条关系：

```text
关系余量
  = 后续工作的对应最早锚点
  - Lag
  - 前置工作的对应最早锚点
```

任务的 `freeFloatDays` 是所有后续关系余量与项目完成余量的最小值。

> `TF = 0` 能识别关键工作。如果要连成一条关键路径，还应确保相邻工作之间的关系余量为 0，不能只把所有零总时差工作无条件串起来。

## 9. 混合关系示例

任务：

| 工作 | 工期 |
|---|---:|
| A | 4 |
| B | 3 |
| C | 5 |
| D | 2 |

关系：

```text
A --FS+1--> B
A --SS+2--> C
B --FF+0--> D
C --FS+0--> D
```

正推：

```text
A: ES=0, EF=4
B: ES=4+1=5, EF=8
C: ES=0+2=2, EF=7
D 受两条约束：
  B --FF--> D  => D.ES >= B.EF - D(D) = 8-2 = 6
  C --FS--> D  => D.ES >= C.EF      = 7
  因此 D.ES=max(6,7)=7, D.EF=9
```

项目最早完成时刻为 9。从 9 反推：

| 工作 | ES | EF | LS | LF | TF |
|---|---:|---:|---:|---:|---:|
| A | 0 | 4 | 0 | 4 | 0 |
| B | 5 | 8 | 6 | 9 | 1 |
| C | 2 | 7 | 2 | 7 | 0 |
| D | 7 | 9 | 7 | 9 | 0 |

这个例子中，`A → C → D` 是控制项目完成时间的关键链，B 有 1 天总时差。

## 10. 算法伪代码

```text
sorted = topologicalSort(tasks)

# 正推
for task in sorted:
    lowerBounds = [0]
    for relation in task.predecessors:
        lowerBounds.add(forwardConstraint(relation))
    task.ES = max(lowerBounds)
    task.EF = task.ES + task.duration

projectFinish = max(all task.EF)

# 反推
for task in reverse(sorted):
    upperBounds = [projectFinish]
    for relation in task.successors:
        upperBounds.add(backwardFinishBound(relation))
    task.LF = min(upperBounds)
    task.LS = task.LF - task.duration

# 时差
for task in tasks:
    task.TF = task.LS - task.ES
    task.FF = min(all outgoing relation slack)
    task.critical = task.TF == 0
```

## 11. 开发时必须保持的不变式

修改计算内核后，至少应验证：

```text
EF - ES = duration
LF - LS = duration
TF = LS - ES = LF - EF
projectDurationDays >= 每项工作的 EF
```

对每条 `P --XY+L--> S` 关系，正推结果必须满足：

```text
S 的 Y 锚点 >= P 的 X 锚点 + L
```

建议至少覆盖以下场景：

1. 单链 FS。
2. 多前置汇合，验证正推取最大值。
3. 多后续分叉，验证反推取最小值。
4. FS、SS、FF、SF 各一条。
5. 同一后续工作混合多种关系。
6. Lag 为 0 和正整数。
7. 零工期里程碑。
8. 互不相连的多个子网络。
9. 循环依赖、无效前置 ID、重复任务 ID。

## 12. 当前实现限制

- 工期与 Lag 以自然日计算，尚无工作日历。
- UI 和 `validateTasks()` 只允许非负整数 Lag，尚无 Lead（负 Lag）。
- `requiredFinishDay` 会被夹到不早于正推完成时刻，尚无负时差/不可行工期表达。
- 拓扑排序要求关系图无环，循环依赖会直接报错。
- 当前关键判断假定时间值为整数；支持小数时需改为容差比较。

