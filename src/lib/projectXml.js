const RELATION_TYPE_BY_XML = {
  0: 'FF',
  1: 'FS',
  2: 'SF',
  3: 'SS',
}

const SUPPORTED_CONSTRAINT_TYPES = new Set([0, 2, 3, 4, 5, 6, 7])

function childText(element, name) {
  if (!element) return ''
  for (const child of element.children) {
    if (child.localName === name) return child.textContent?.trim() ?? ''
  }
  return ''
}

function directChildren(element, name) {
  return [...(element?.children ?? [])].filter((child) => child.localName === name)
}

function firstDirectChild(element, name) {
  return directChildren(element, name)[0] ?? null
}

function datePart(value) {
  const match = String(value ?? '').match(/^\d{4}-\d{2}-\d{2}/)
  return match?.[0] ?? null
}

function durationHours(value) {
  const match = String(value ?? '').match(
    /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/,
  )
  if (!match) return null
  return Number(match[1] ?? 0) * 24
    + Number(match[2] ?? 0)
    + Number(match[3] ?? 0) / 60
    + Number(match[4] ?? 0) / 3600
}

function roundWorkingDays(value, minutesPerDay) {
  const hours = durationHours(value)
  if (hours == null || minutesPerDay <= 0) return null
  return Math.round(hours / (minutesPerDay / 60))
}

function exactWorkingDays(value, minutesPerDay) {
  const hours = durationHours(value)
  return hours == null || minutesPerDay <= 0 ? null : hours / (minutesPerDay / 60)
}

function parseActualDate(taskElement, field, percentComplete) {
  const value = datePart(childText(taskElement, field))
  if (!value || value === '1984-01-01') return null
  if (field === 'ActualFinish' && percentComplete < 100) return null
  return value
}

function taskDescriptor(taskElement, minutesPerDay) {
  const percentComplete = Number(childText(taskElement, 'PercentComplete')) || 0
  return {
    uid: childText(taskElement, 'UID'),
    id: Number(childText(taskElement, 'ID')) || 0,
    label: childText(taskElement, 'Name') || `未命名任务 ${childText(taskElement, 'UID')}`,
    active: childText(taskElement, 'Active') !== '0',
    manual: childText(taskElement, 'Manual') === '1',
    summary: childText(taskElement, 'Summary') === '1',
    milestone: childText(taskElement, 'Milestone') === '1',
    outlineLevel: Number(childText(taskElement, 'OutlineLevel')) || 0,
    outlineNumber: childText(taskElement, 'OutlineNumber'),
    wbs: childText(taskElement, 'WBS'),
    durationDays: roundWorkingDays(childText(taskElement, 'Duration'), minutesPerDay),
    exactDurationDays: exactWorkingDays(childText(taskElement, 'Duration'), minutesPerDay),
    sourceStart: datePart(childText(taskElement, 'Start')),
    sourceFinish: datePart(childText(taskElement, 'Finish')),
    actualStart: parseActualDate(taskElement, 'ActualStart', percentComplete),
    actualEnd: parseActualDate(taskElement, 'ActualFinish', percentComplete),
    constraintType: Number(childText(taskElement, 'ConstraintType')) || 0,
    constraintDate: datePart(childText(taskElement, 'ConstraintDate')),
    constraintFinishInclusive: /T(?!00:00:00)/.test(childText(taskElement, 'ConstraintDate')),
    calendarUid: childText(taskElement, 'CalendarUID'),
    predecessorElements: directChildren(taskElement, 'PredecessorLink'),
  }
}

function leafDescendantUids(summary, descriptors) {
  const result = []
  for (const candidate of descriptors) {
    if (candidate.id <= summary.id) continue
    if (candidate.outlineLevel <= summary.outlineLevel) break
    if (!candidate.active || candidate.summary || candidate.uid === '0') continue
    result.push(candidate.uid)
  }
  return result
}

function summaryAnchorUids(summary, descriptors, anchor) {
  const leafUids = leafDescendantUids(summary, descriptors)
  const byUid = new Map(descriptors.map((task) => [task.uid, task]))
  const leaves = leafUids.map((uid) => byUid.get(uid)).filter(Boolean)
  const field = anchor === 'start' ? 'sourceStart' : 'sourceFinish'
  const summaryDate = summary[field]
  const exact = summaryDate ? leaves.filter((task) => task[field] === summaryDate) : []
  if (exact.length > 0) return exact.map((task) => task.uid)
  const dated = leaves.filter((task) => task[field])
  if (dated.length === 0) return anchor === 'finish' ? leafUids : leafUids.slice(0, 1)
  const boundary = anchor === 'start'
    ? dated.reduce((value, task) => task[field] < value ? task[field] : value, dated[0][field])
    : dated.reduce((value, task) => task[field] > value ? task[field] : value, dated[0][field])
  return dated.filter((task) => task[field] === boundary).map((task) => task.uid)
}

function uniqueLinks(links) {
  const seen = new Set()
  return links.filter((link) => {
    const key = `${link.taskId}|${link.relationType}|${link.lagDays}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function hierarchyPath(task, descriptors) {
  const parents = []
  for (const candidate of descriptors) {
    if (candidate.id >= task.id) break
    if (candidate.summary && candidate.outlineLevel < task.outlineLevel) {
      parents[candidate.outlineLevel] = candidate.label
      parents.length = candidate.outlineLevel + 1
    }
  }
  return parents.filter(Boolean).join(' / ')
}

function addUtcDays(date, count) {
  const result = new Date(`${date}T00:00:00Z`)
  result.setUTCDate(result.getUTCDate() + count)
  return result.toISOString().slice(0, 10)
}

function projectCalendarInfo(calendarElement, calendarsByUid, seen = new Set()) {
  if (!calendarElement) {
    return { name: '', workingByDayType: new Map(), dateOverrides: new Map(), unsupportedExceptions: 0 }
  }
  const uid = childText(calendarElement, 'UID')
  if (seen.has(uid)) throw new Error(`日历 ${uid} 的基础日历存在循环引用`)
  const nextSeen = new Set(seen).add(uid)
  const baseUid = childText(calendarElement, 'BaseCalendarUID')
  const base = baseUid && baseUid !== '-1'
    ? projectCalendarInfo(calendarsByUid.get(baseUid), calendarsByUid, nextSeen)
    : { workingByDayType: new Map(), dateOverrides: new Map(), unsupportedExceptions: 0 }
  const workingByDayType = new Map(base.workingByDayType)
  const weekDays = firstDirectChild(calendarElement, 'WeekDays')
  for (const weekDay of directChildren(weekDays, 'WeekDay')) {
    const dayType = Number(childText(weekDay, 'DayType'))
    const working = childText(weekDay, 'DayWorking')
    if (dayType >= 1 && dayType <= 7 && ['0', '1'].includes(working)) {
      workingByDayType.set(dayType, working === '1')
    }
  }

  const dateOverrides = new Map(base.dateOverrides)
  let unsupportedExceptions = base.unsupportedExceptions
  const exceptions = firstDirectChild(calendarElement, 'Exceptions')
  for (const exception of directChildren(exceptions, 'Exception')) {
    const recurrenceFields = ['Occurrences', 'Month', 'MonthItem', 'MonthPosition', 'DayItem']
      .some((field) => childText(exception, field))
    const period = firstDirectChild(exception, 'TimePeriod')
    const fromDate = datePart(childText(period, 'FromDate'))
    const toDate = datePart(childText(period, 'ToDate')) ?? fromDate
    const dayWorking = childText(exception, 'DayWorking')
    if (recurrenceFields || !fromDate || !toDate || !['0', '1'].includes(dayWorking)) {
      unsupportedExceptions += 1
      continue
    }
    let cursor = fromDate
    let guard = 0
    while (cursor <= toDate && guard < 36600) {
      dateOverrides.set(cursor, dayWorking === '1')
      cursor = addUtcDays(cursor, 1)
      guard += 1
    }
    if (guard >= 36600) unsupportedExceptions += 1
  }

  return {
    name: childText(calendarElement, 'Name'),
    workingByDayType,
    dateOverrides,
    unsupportedExceptions,
  }
}

function lagDaysForLink(predecessorElement, predecessor, minutesPerDay) {
  const rawLag = Number(childText(predecessorElement, 'LinkLag')) || 0
  const format = Number(childText(predecessorElement, 'LagFormat')) || 7
  const exactDays = [19, 20].includes(format)
    ? (predecessor?.exactDurationDays ?? predecessor?.durationDays ?? 0) * rawLag / 1000
    : rawLag / (minutesPerDay * 10)
  return { exactDays, roundedDays: Math.round(exactDays), format }
}

export function parseMicrosoftProjectXml(xmlText, fileName = '') {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml')
  const parserError = document.querySelector('parsererror')
  if (parserError) throw new Error('无法解析 XML，请确认文件来自 Microsoft Project XML 导出')
  const root = document.documentElement
  if (root?.localName !== 'Project') throw new Error('不是 Microsoft Project XML 文件')

  const minutesPerDay = Number(childText(root, 'MinutesPerDay')) || 480
  const projectStart = datePart(childText(root, 'StartDate'))
    ?? datePart(childText(root, 'CreationDate'))
  if (!projectStart) throw new Error('XML 缺少项目开始日期')

  const taskContainer = firstDirectChild(root, 'Tasks')
  const taskElements = directChildren(taskContainer, 'Task')
  const descriptors = taskElements.map((task) => taskDescriptor(task, minutesPerDay))
  const byUid = new Map(descriptors.map((task) => [task.uid, task]))
  const importable = descriptors.filter((task) => task.uid !== '0' && task.active && !task.summary)
  if (importable.length === 0) throw new Error('XML 中没有可导入的非汇总任务')

  const warnings = []
  const calendarContainer = firstDirectChild(root, 'Calendars')
  const calendars = directChildren(calendarContainer, 'Calendar')
  const calendarsByUid = new Map(calendars.map((calendar) => [childText(calendar, 'UID'), calendar]))
  const projectCalendarUid = childText(root, 'CalendarUID')
  const projectCalendar = calendarsByUid.get(projectCalendarUid)
    ?? calendars.find((calendar) => childText(calendar, 'IsBaseCalendar') === '1')
    ?? calendars[0]
  const calendarInfo = projectCalendarInfo(projectCalendar, calendarsByUid)
  if (!projectCalendar) {
    warnings.push('XML 未提供项目日历，当前按连续日历计算')
  }
  if (calendarInfo.unsupportedExceptions > 0) {
    warnings.push(`${calendarInfo.unsupportedExceptions} 条重复或不完整的日历例外无法无损导入`)
  }
  const taskCalendarTasks = importable.filter((task) => task.calendarUid && task.calendarUid !== '-1' && task.calendarUid !== projectCalendarUid)
  if (taskCalendarTasks.length > 0) {
    warnings.push(`${taskCalendarTasks.length} 个工作使用任务级日历，当前统一按项目日历计算`)
  }

  const inheritedSummaryLinks = new Map()
  let summarySuccessorExpansions = 0
  for (const summary of descriptors.filter((task) => task.active && task.summary && task.uid !== '0')) {
    for (const predecessorElement of summary.predecessorElements) {
      const relationType = RELATION_TYPE_BY_XML[Number(childText(predecessorElement, 'Type'))] ?? 'FS'
      const anchor = relationType === 'FF' || relationType === 'SF' ? 'finish' : 'start'
      const successorUids = anchor === 'start'
        ? leafDescendantUids(summary, descriptors)
        : summaryAnchorUids(summary, descriptors, 'finish')
      for (const successorUid of successorUids) {
        const links = inheritedSummaryLinks.get(successorUid) ?? []
        links.push(predecessorElement)
        inheritedSummaryLinks.set(successorUid, links)
      }
      if (successorUids.length > 0) summarySuccessorExpansions += 1
    }
  }

  let summaryLinkExpansions = 0
  const tasks = importable.map((task) => {
    const links = []
    const predecessorElements = [
      ...task.predecessorElements,
      ...(inheritedSummaryLinks.get(task.uid) ?? []),
    ]
    for (const predecessorElement of predecessorElements) {
      const predecessorUid = childText(predecessorElement, 'PredecessorUID')
      const predecessor = byUid.get(predecessorUid)
      if (!predecessor) {
        warnings.push(`「${task.label}」引用了不存在的前置 UID ${predecessorUid}`)
        continue
      }
      const relationType = RELATION_TYPE_BY_XML[Number(childText(predecessorElement, 'Type'))] ?? 'FS'
      const lag = lagDaysForLink(predecessorElement, predecessor, minutesPerDay)
      if (Math.abs(lag.exactDays - lag.roundedDays) > 1e-6) {
        warnings.push(`「${task.label}」的前置间隔 ${lag.exactDays} 天已四舍五入为 ${lag.roundedDays} 天`)
      }
      if ([4, 6, 8, 10, 12, 20].includes(lag.format)) {
        warnings.push(`「${task.label}」使用经过时间间隔，当前按工作日间隔近似计算`)
      }
      let predecessorUids = predecessor.summary
        ? (relationType === 'SS' || relationType === 'SF'
            ? summaryAnchorUids(predecessor, descriptors, 'start')
            : leafDescendantUids(predecessor, descriptors))
        : [predecessor.uid]
      if (predecessor.summary && predecessorUids.includes(task.uid)) {
        predecessorUids = predecessorUids.filter((uid) => uid !== task.uid)
        warnings.push(`「${task.label}」的汇总前置「${predecessor.label}」已排除任务自身后展开`)
      }
      if (predecessor.summary) summaryLinkExpansions += 1
      for (const taskId of predecessorUids) {
        const predecessorTask = byUid.get(taskId)
        if (!predecessorTask?.active || predecessorTask.summary || taskId === '0') {
          warnings.push(`「${task.label}」的前置「${predecessor.label}」没有可导入的有效叶子工作`)
          continue
        }
        links.push({ taskId, relationType, lagDays: lag.roundedDays })
      }
    }
    if (task.durationDays == null) {
      throw new Error(`「${task.label}」的工期格式无法解析`)
    }
    if (Math.abs(task.exactDurationDays - task.durationDays) > 1e-6) {
      warnings.push(`「${task.label}」的小数工期 ${task.exactDurationDays} 天已四舍五入为 ${task.durationDays} 天`)
    }
    if (!SUPPORTED_CONSTRAINT_TYPES.has(task.constraintType)) {
      warnings.push(`「${task.label}」的约束类型 ${task.constraintType} 暂按无约束处理`)
    }
    if (task.manual) warnings.push(`「${task.label}」是手动计划任务，当前按工期和逻辑关系自动重算`)
    return {
      id: task.uid,
      label: task.label,
      durationDays: task.durationDays,
      predecessors: uniqueLinks(links),
      constraintType: SUPPORTED_CONSTRAINT_TYPES.has(task.constraintType) ? task.constraintType : 0,
      constraintDate: task.constraintDate,
      constraintFinishInclusive: task.constraintFinishInclusive,
      wbs: hierarchyPath(task, descriptors),
      outlineNumber: task.outlineNumber,
      sourceStart: task.sourceStart,
      sourceFinish: task.sourceFinish,
      finishInclusive: true,
      actualStart: task.actualStart,
      actualEnd: task.actualEnd,
      annotations: [],
    }
  })
  if (summaryLinkExpansions > 0) {
    warnings.push(`${summaryLinkExpansions} 条汇总任务前置关系已展开到其叶子工作`)
  }
  if (summarySuccessorExpansions > 0) {
    warnings.push(`${summarySuccessorExpansions} 条指向汇总任务的关系已展开到其边界叶子工作`)
  }

  const workingWeekDays = [...calendarInfo.workingByDayType]
    .filter(([, working]) => working)
    .map(([dayType]) => dayType)
    .sort((a, b) => a - b)
  const nonWorkingDates = [...calendarInfo.dateOverrides]
    .filter(([, working]) => !working)
    .map(([date]) => date)
    .sort()
  const workingDates = [...calendarInfo.dateOverrides]
    .filter(([, working]) => working)
    .map(([date]) => date)
    .sort()

  return {
    project: {
      name: childText(root, 'Title') || childText(root, 'Name') || fileName.replace(/\.xml$/i, ''),
      fileName,
      projectStart,
      sourceFinish: datePart(childText(root, 'FinishDate')),
      statusDate: datePart(childText(root, 'CurrentDate')) ?? projectStart,
      minutesPerDay,
      calendarName: calendarInfo.name,
      workingWeekDays,
      nonWorkingDates,
      workingDates,
      finishInclusive: true,
    },
    tasks,
    warnings: [...new Set(warnings)],
  }
}
