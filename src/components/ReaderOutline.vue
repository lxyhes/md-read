<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRowSelection } from '../useRowSelection'
import type { HeadingItem } from '../types'
import AppIcon from './AppIcon.vue'
import Input from './AppInput.vue'

const props = defineProps<{
  headings: readonly HeadingItem[]
  activeHeadingId?: string | null
  label: string
}>()
const emit = defineEmits<{ jump: [regionId: string] }>()
const outlineQuery = defineModel<string>('query', { default: '' })
const collapsedOutlineHeadingIds = defineModel<Set<string>>('collapsedIds', { default: () => new Set() })

const outlineTreeRows = computed(() => {
  const headings = props.headings
  const parents: HeadingItem[] = []
  return headings.map((heading, index) => {
    while (parents.length && parents[parents.length - 1].depth >= heading.depth) parents.pop()
    const level = parents.length
    const parentId = parents[level - 1]?.id ?? null
    parents.push(heading)
    return {
      heading,
      ancestors: parents.slice(0, -1).map(parent => parent.id),
      time: heading.text.match(/\s+((?:\d+:)?\d{1,3}:[0-5]\d)$/)?.[1],
      level,
      parentId,
      hasChildren: headings[index + 1]?.depth > heading.depth,
    }
  })
})
const outlineCharacterColors = ['#74bfad', '#e6a7b0', '#edb77b', '#a4bd80', '#b2a0de', '#ce9c85', '#8eb8e8', '#e3cb78', '#86c6ce']
const outlineCharacterShapeCount = 12
const outlineCharacterFaceCount = 5
const outlineChapterCharacters = computed(() => {
  const rows = outlineTreeRows.value
  const roots = rows.filter(row => row.level === 0)
  const sections = roots.length === 1 && roots[0].heading.depth === 1 && roots[0].hasChildren
    ? rows.filter(row => row.level === 1)
    : roots
  return new Map(sections.map((row, index) => {
    const shape = index % outlineCharacterShapeCount
    const group = Math.floor(index / outlineCharacterShapeCount)
    const colorIndex = (shape * 2 + group) % outlineCharacterColors.length
    const face = (shape * 2 + colorIndex * 2 + Math.floor(group / outlineCharacterColors.length)) % outlineCharacterFaceCount
    return [row.heading.id, { shape, color: outlineCharacterColors[colorIndex], face }]
  }))
})
const outlineChapterByHeading = computed(() => {
  const chapters = new Map<string, string>()
  for (const { heading, parentId } of outlineTreeRows.value) {
    const chapterId = outlineChapterCharacters.value.has(heading.id) ? heading.id : chapters.get(parentId ?? '')
    if (chapterId) chapters.set(heading.id, chapterId)
  }
  return chapters
})
const activeOutlineChapterId = computed(() => outlineChapterByHeading.value.get(props.activeHeadingId ?? ''))
const list = ref<HTMLElement>()
const menu = ref<HTMLDetailsElement>()
const query = computed(() => outlineQuery.value.trim().toLowerCase())
const matches = computed(() => query.value
  ? outlineTreeRows.value.filter(row => row.heading.text.toLowerCase().includes(query.value))
  : [])
const selected = ref(-1)
watch(matches, () => { selected.value = -1 })
const active = computed(() => outlineTreeRows.value.find(row => row.heading.id === props.activeHeadingId))
const maxLevel = computed(() => outlineTreeRows.value.reduce((n, row) => Math.max(n, row.level + 1), 0))
const focusMode = ref(false)
const focusedFolds = ref(new Set<string>())
const folds = computed(() => focusMode.value ? focusedFolds.value : collapsedOutlineHeadingIds.value)
const outlineRows = computed(() => {
  const visible = new Set(matches.value.flatMap(row => [...row.ancestors, row.heading.id]))
  return outlineTreeRows.value.filter(row => query.value
    ? visible.has(row.heading.id)
    : !row.ancestors.some(id => folds.value.has(id))
  ).map(row => ({
    ...row,
    character: outlineChapterCharacters.value.get(row.heading.id),
    insideChapter: outlineChapterByHeading.value.has(row.heading.id) && !outlineChapterCharacters.value.has(row.heading.id),
    collapsed: folds.value.has(row.heading.id),
    title: row.time ? row.heading.text.slice(0, -row.time.length).trimEnd() : row.heading.text,
  }))
})

function highlight(value: string) {
  const start = query.value ? value.toLowerCase().indexOf(query.value) : -1
  if (start < 0) return [value]
  const end = start + query.value.length
  return [value.slice(0, start), value.slice(start, end), value.slice(end)]
}

function setFolds(next: Set<string>) {
  if (focusMode.value) focusedFolds.value = next
  else collapsedOutlineHeadingIds.value = next
}

function toggleOutlineHeading(id: string, recursive: boolean) {
  const next = new Set(folds.value)
  const collapse = !next.has(id)
  for (const row of outlineTreeRows.value) {
    if (row.hasChildren && (row.heading.id === id || (recursive && row.ancestors.includes(id)))) {
      if (collapse) next.add(row.heading.id)
      else next.delete(row.heading.id)
    }
  }
  setFolds(next)
}

function closeMenu() {
  if (menu.value) menu.value.open = false
}

function setLevel(level: number) {
  closeMenu()
  focusMode.value = false
  setFolds(new Set(outlineTreeRows.value.filter(row => row.hasChildren && row.level >= level - 1).map(row => row.heading.id)))
}

function focusChapter() {
  focusedFolds.value = new Set([...outlineChapterCharacters.value.keys()].filter(id => id !== activeOutlineChapterId.value))
}
watch(activeOutlineChapterId, () => {
  if (focusMode.value && activeOutlineChapterId.value) focusChapter()
})

function toggleFocus() {
  closeMenu()
  focusMode.value = !focusMode.value
  if (focusMode.value) {
    focusChapter()
    void locate()
  }
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
let wheelTarget = 0
let wheelAt = -Infinity

function scrollOutline(event: WheelEvent) {
  const panel = list.value
  const delta = event.deltaY
  // Keep high-resolution trackpad gestures and browser zoom native.
  const coarse = event.deltaMode !== 0 || (Number.isInteger(delta) && Math.abs(delta) >= 80)
  if (!panel || !coarse || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
      Math.abs(delta) <= Math.abs(event.deltaX) || reduceMotion()) {
    wheelAt = -Infinity
    return
  }
  const max = panel.scrollHeight - panel.clientHeight
  if (max <= 0) return
  const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? panel.clientHeight : 1
  const now = performance.now()
  const continuing = now - wheelAt < 180 && (wheelTarget - panel.scrollTop) * delta > 0
  const start = continuing ? wheelTarget : panel.scrollTop
  wheelTarget = Math.max(0, Math.min(max, start + delta * unit))
  wheelAt = now
  event.preventDefault()
  panel.scrollTo({ top: wheelTarget, behavior: 'smooth' })
}

// Only move the outline. Scrolling an ancestor here can disturb the reading position.
function revealRow(row: HTMLElement | null | undefined, center = false) {
  const panel = list.value
  if (!panel || !row || panel.scrollHeight <= panel.clientHeight) return
  const bounds = panel.getBoundingClientRect()
  const rect = row.getBoundingClientRect()
  const top = rect.top - bounds.top - panel.clientTop
  const bottom = top + rect.height
  if (!center && top >= 0 && bottom <= panel.clientHeight) return
  const offset = center ? (top + bottom - panel.clientHeight) / 2
    : top < 0 ? top : bottom - panel.clientHeight
  wheelAt = -Infinity
  panel.scrollTo({
    top: panel.scrollTop + offset,
    behavior: reduceMotion() ? 'instant' : 'smooth',
  })
}

useRowSelection(list, () => props.activeHeadingId, id => outlineChapterByHeading.value.get(id))

watch([list, () => props.activeHeadingId], ([panel, id]) => {
  if (!panel || !id || query.value) return
  const row = panel.querySelector<HTMLElement>('.outline-row.active')
    ?? Array.from(panel.querySelectorAll<HTMLElement>('.outline-row.in-path')).pop()
  revealRow(row)
}, { flush: 'post' })

async function locate() {
  outlineQuery.value = ''
  const next = new Set(folds.value)
  active.value?.ancestors.forEach(id => next.delete(id))
  setFolds(next)
  await nextTick()
  revealRow(list.value?.querySelector<HTMLElement>('.outline-row.active'), true)
}

let savedScroll = 0
watch(query, (_, previous) => {
  if (!previous) savedScroll = list.value?.scrollTop ?? 0
})
watch(query, value => {
  if (list.value) list.value.scrollTop = value ? 0 : savedScroll
}, { flush: 'post' })

function searchKey(event: KeyboardEvent) {
  if (event.isComposing || !query.value) return
  const count = matches.value.length
  if (event.key === 'Escape') outlineQuery.value = ''
  else if (count && event.key === 'Enter') emit('jump', matches.value[Math.max(0, selected.value)].heading.regionId)
  else if (count && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    const down = event.key === 'ArrowDown'
    selected.value = selected.value < 0 ? (down ? 0 : count - 1) : (selected.value + (down ? 1 : -1) + count) % count
    nextTick(() => revealRow(list.value?.querySelector<HTMLElement>('.search-selected')))
  } else return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div class="outline-view">
    <div class="outline-toolbar">
      <Input v-model="outlineQuery" class="outline-search" @keydown="searchKey" allow-clear placeholder="搜索章节…" :input-attrs="{ 'aria-label': '筛选章节' }"><template #prefix><AppIcon name="search" :size="13" /></template></Input>
      <div v-if="headings.length" class="outline-actions">
        <span v-if="query" class="outline-count" role="status">{{ selected >= 0 ? (selected + 1) + ' / ' : '' }}{{ matches.length }} 项</span>
        <details v-else-if="maxLevel > 1" ref="menu" @keydown.esc.stop="closeMenu" @focusout="!menu?.contains($event.relatedTarget as Node) && closeMenu()">
          <summary @click="menu?.querySelector('summary')?.focus()" :class="{ focused: focusMode }">{{ focusMode ? '聚焦' : '层级' }} <AppIcon name="chevron-down" :size="10" /></summary>
          <div class="outline-levels" @mousedown.prevent>
            <button aria-label="折叠全部章节" @click="setLevel(1)">仅看一级</button>
            <button v-for="n in maxLevel - 2" :key="n" @click="setLevel(n + 1)">展开至{{ '一二三四五六'[n] }}级</button>
            <button aria-label="展开全部章节" @click="setLevel(maxLevel)">全部展开</button>
            <button v-if="outlineChapterCharacters.size > 1" :disabled="!activeOutlineChapterId && !focusMode" :aria-pressed="focusMode" @click="toggleFocus">{{ focusMode ? '退出聚焦' : '聚焦当前章节' }}</button>
          </div>
        </details>
        <button type="button" :disabled="!active" aria-label="回到当前阅读位置" title="回到当前阅读位置" @click="locate"><AppIcon name="focus" :size="16" /></button>
      </div>
    </div>
    <nav v-if="headings.length" ref="list" class="outline-list" @wheel="scrollOutline" :aria-label="label">
      <div v-for="row in outlineRows" :key="row.heading.id" class="outline-row"
        :class="{ 'outline-root': row.level === 0, 'outline-subchapter': row.insideChapter, active: activeHeadingId === row.heading.id,
          'in-path': active?.ancestors.includes(row.heading.id), 'search-selected': matches[selected]?.heading.id === row.heading.id }" :style="{ '--outline-level': row.level }">
        <span v-if="!row.character && activeHeadingId === row.heading.id" class="row-selection outline-selection" aria-hidden="true" />
        <button v-if="row.hasChildren && !query" class="outline-toggle" type="button" :aria-expanded="!row.collapsed" :aria-label="`${row.collapsed ? '展开' : '折叠'} ${row.heading.text}`" title="按住 Alt / Option 同时操作子章节" @click="toggleOutlineHeading(row.heading.id, $event.altKey)">
          <AppIcon name="chevron-right" :size="11" />
        </button>
        <span v-else class="outline-toggle-spacer" aria-hidden="true" />
        <button class="outline-heading-button" :data-outline-id="row.heading.id" type="button" :title="row.heading.text" :aria-label="row.heading.text"
          :class="{ active: activeHeadingId === row.heading.id, 'has-character': row.character !== undefined, 'active-chapter': activeOutlineChapterId === row.heading.id }"
          :aria-current="activeHeadingId === row.heading.id ? 'location' : undefined" @click="emit('jump', row.heading.regionId)">
          <span v-if="row.character" class="outline-character" :data-shape="row.character.shape" :data-face="row.character.face"
            :style="{ '--character-hue': row.character.color }" aria-hidden="true" />
          <span v-for="(part, i) in row.time ? [row.title, row.time] : [row.title]" :key="i" :class="i ? 'outline-time' : 'outline-heading-label'">
            <template v-for="(piece, j) in highlight(part)" :key="j"><mark v-if="j === 1">{{ piece }}</mark><template v-else>{{ piece }}</template></template>
          </span>
        </button>
      </div>
      <p v-if="!outlineRows.length" class="outline-empty">没有匹配的章节</p>
    </nav>
    <p v-else class="outline-empty">这篇文档还没有标题。</p>
  </div>
</template>
