<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import MarkdownContent from './MarkdownContent.vue'
import ResizeHandle from './ResizeHandle.vue'
import TextSelectionSurface from './TextSelectionSurface.vue'
import { mindmapTrailingTimestamp, type AsciiTreeNode } from '../asciiDiagram'
import type { MarkdownUrlResolver } from '../markdown/shared'

const props = defineProps<{ node: AsciiTreeNode; selected: string; title: string; split: boolean; linked: boolean; expanded: boolean; resolveUrl?: MarkdownUrlResolver }>()
const emit = defineEmits<{
  'select-chapter': [path: string]
  'select-summary': [path: string, reveal: boolean]
  'toggle-link': []
  'jump-to-source': [regionId: string]
  'open-link': [url: string]
  'open-image': [image: HTMLImageElement]
}>()
type ModuleDisplayMode = 'modules' | 'matrix'
const moduleDisplayModeKey = 'moyue:mindmap-module-display-mode'
function loadModuleDisplayMode(): ModuleDisplayMode {
  try {
    const saved = localStorage.getItem(moduleDisplayModeKey)
    if (saved === 'modules' || saved === 'matrix') return saved
  } catch { /* Storage may be unavailable in private sessions. */ }
  return 'modules'
}
const mode = ref(loadModuleDisplayMode())
const matrixSidebarWidthKey = 'moyue:matrix-sidebar-width'
const matrixSidebarMinWidth = 28
const matrixSidebarMaxWidth = 60
const matrixSidebarDefaultWidth = 35
function loadMatrixSidebarWidth() {
  try {
    const saved = Number(localStorage.getItem(matrixSidebarWidthKey) ?? matrixSidebarDefaultWidth)
    if (saved >= matrixSidebarMinWidth && saved <= matrixSidebarMaxWidth) return saved
  } catch { /* Storage may be unavailable in private sessions. */ }
  return matrixSidebarDefaultWidth
}
const matrixSidebarWidth = ref(loadMatrixSidebarWidth())
function saveMatrixSidebarWidth() {
  try { localStorage.setItem(matrixSidebarWidthKey, String(matrixSidebarWidth.value)) }
  catch { /* Keep the width for the current view. */ }
}
const indexOpen = ref(true)
const matrixIndexId = useId()
type MatrixSummary = { path: string; title: string; source: string; regionId?: string; html?: string }
const summary = ref<MatrixSummary>()
function showMatrixSummary(entry: MatrixSummary, reveal = false) {
  summary.value = entry
  emit('select-summary', entry.path, reveal)
}
const summaryPanelId = useId()
const summaryPanel = computed(() => mode.value === 'matrix' ? {
  id: summaryPanelId,
  path: summary.value?.path,
  show(path: string, source: string, regionId?: string, title?: string, html?: string) {
    const known = matrixSummaries.value.find(entry => entry.path === path)
    showMatrixSummary(known ? { ...known, source: source || known.source, html: html ?? known.html, regionId: regionId ?? known.regionId } : {
      path,
      title: title || '卡片内容',
      source,
      regionId,
      html,
    })
  },
} : undefined)
function closeMatrixDetail() {
  summary.value = undefined
  indexOpen.value = true
}
watch(() => props.node, closeMatrixDetail)
function openDetailLink(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
  const url = link?.getAttribute('href')
  if (!url) return
  event.preventDefault()
  event.stopPropagation()
  emit('open-link', url)
}
const query = ref('')
const showAll = ref(false)
const modules = ref<HTMLElement | null>(null)
const footer = ref<HTMLElement | null>(null)
watch([modules, footer, () => props.split], ([element, panel], _, onCleanup) => {
  if (!element || !panel) return
  const viewport = element.closest<HTMLElement>('.reader-mindmap-scroll, .reader-split-mindmap-scroll')
  const main = element.querySelector<HTMLElement>('.mindmap-modules-main')
  if (!viewport || !main) return
  const update = () => {
    const bounds = viewport.getBoundingClientRect()
    const section = element.getBoundingClientRect()
    const content = main.getBoundingClientRect()
    const left = Math.max(bounds.left, content.left)
    const right = Math.min(bounds.right, content.right)
    const visible = bounds.width > 0 && bounds.height > 0 && section.bottom > bounds.top && section.top < bounds.bottom && right > left
    panel.style.setProperty('--module-footer-left', `${left}px`)
    panel.style.setProperty('--module-footer-width', `${Math.max(0, right - left)}px`)
    panel.style.setProperty('--module-footer-bottom', `${Math.max(0, window.innerHeight - Math.min(bounds.bottom, window.innerHeight))}px`)
    panel.style.visibility = visible ? 'visible' : 'hidden'
    element.style.setProperty('--module-footer-height', `${panel.getBoundingClientRect().height}px`)
  }
  update()
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
  observer?.observe(element)
  observer?.observe(viewport)
  observer?.observe(main)
  observer?.observe(panel)
  window.addEventListener('resize', update)
  window.addEventListener('scroll', update, true)
  onCleanup(() => {
    observer?.disconnect()
    window.removeEventListener('resize', update)
    window.removeEventListener('scroll', update, true)
  })
}, { flush: 'post' })
const chapters = computed(() => props.node.children.flatMap((node, index) => {
  if (node.detail !== undefined) return []
  const time = mindmapTrailingTimestamp(node.label)
  return [{ node, index, path: `0.${index}`, title: node.label.slice(0, time?.index).trim(), time: time?.[1] ?? time?.[2] }]
}))
const selectedIndex = computed(() => chapters.value.findIndex(chapter => props.selected === chapter.path || props.selected.startsWith(chapter.path + '.')))
const activeIndex = computed(() => Math.max(0, selectedIndex.value))
const groups = computed(() => {
  const size = 18
  return Array.from({ length: Math.ceil(chapters.value.length / size) }, (_, index) => {
    const start = index * size
    const end = Math.min(start + size, chapters.value.length)
    const name = chapters.value[start].title
      .replace(/^(?:第[一二三四五六七八九十百零\d]+[章节篇]\s*|[一二三四五六七八九十百零\d]+[、.．)）]\s*)/, '')
    return { start, end, name, range: `${start + 1}–${end}` }
  })
})
const activeGroupIndex = computed(() => groups.value.findIndex(group => activeIndex.value >= group.start && activeIndex.value < group.end))
const active = computed(() => groups.value[activeGroupIndex.value])
watch(activeGroupIndex, () => {
  showAll.value = false
  closeMatrixDetail()
})
const matrixSummaries = computed(() => {
  const group = active.value
  if (mode.value !== 'matrix' || !group) return []
  const entries: MatrixSummary[] = []
  function collect(node: AsciiTreeNode, path: string, parent?: AsciiTreeNode) {
    if (node.blockPreview?.type === 'table') {
      const timestamp = mindmapTrailingTimestamp(node.label)
      entries.push({
        path,
        title: (timestamp ? node.label.slice(0, timestamp.index) : node.label).trim(),
        source: '',
        html: node.blockPreview.html,
        regionId: node.blockPreview.id,
      })
    }
    if (!node.children.length && /^(?:内容|导读)：/.test(node.label)) {
      const card = parent ?? node
      const timestamp = mindmapTrailingTimestamp(card.label)
      entries.push({
        path,
        title: (timestamp ? card.label.slice(0, timestamp.index) : card.label).trim(),
        source: node.detail || node.label.replace(/^(?:内容|导读)：/, ''),
        regionId: node.regionId,
      })
    }
    node.children.forEach((child, index) => collect(child, `${path}.${index}`, node))
  }
  for (const chapter of chapters.value.slice(group.start, group.end)) collect(chapter.node, chapter.path)
  return entries
})
const summaryIndex = computed(() => matrixSummaries.value.findIndex(entry => entry.path === summary.value?.path))
function stepMatrixSummary(direction: -1 | 1) {
  if (summaryIndex.value < 0) return
  const entry = matrixSummaries.value[summaryIndex.value + direction]
  if (entry) showMatrixSummary(entry, true)
}
const matrixOpenChapter = ref<string>()
const matrixPinnedChapters = ref(new Set<string>())
const matrixOpenBranches = ref(new Set(['0']))
const matrixExpanded = computed(() => new Set([
  ...matrixOpenBranches.value,
  ...matrixPinnedChapters.value,
  ...(matrixOpenChapter.value ? [matrixOpenChapter.value] : []),
]))
const matrixChapterPath = (path: string) => path.split('.').slice(0, 2).join('.')
function openMatrixPath(path: string) {
  const chapter = matrixChapterPath(path)
  if (!chapter.startsWith('0.')) return
  matrixOpenChapter.value = chapter
  matrixOpenBranches.value.add('0')
  for (let end = path.lastIndexOf('.'); end > chapter.length; end = path.lastIndexOf('.', end - 1)) {
    matrixOpenBranches.value.add(path.slice(0, end))
  }
}
watch([mode, () => props.node, () => props.selected], ([view, node, selected], [previousView, previousNode]) => {
  if (node !== previousNode) {
    matrixPinnedChapters.value.clear()
    matrixOpenBranches.value = new Set(['0'])
  }
  if (view !== 'matrix') return
  if (selected.startsWith('0.')) openMatrixPath(selected)
  else if (view !== previousView || node !== previousNode) {
    const group = active.value
    matrixOpenChapter.value = group
      ? chapters.value.slice(group.start, group.end).find(chapter => chapter.node.children.length)?.path
      : undefined
    matrixOpenBranches.value.add('0')
  }
}, { immediate: true })
function toggleMatrixPin(path: string) {
  if (matrixPinnedChapters.value.delete(path)) return
  matrixPinnedChapters.value.add(path)
}
function setMatrixExpanded(path: string, open: boolean, all: boolean) {
  const chapter = matrixChapterPath(path)
  const update = (key: string) => {
    if (key === chapter && chapter !== '0') return
    if (open) matrixOpenBranches.value.add(key)
    else matrixOpenBranches.value.delete(key)
  }
  if (path === chapter && chapter !== '0') {
    if (open && !matrixPinnedChapters.value.has(chapter)) matrixOpenChapter.value = chapter
    else if (!open) {
      matrixPinnedChapters.value.delete(chapter)
      if (matrixOpenChapter.value === chapter) matrixOpenChapter.value = undefined
    }
  }
  if (!all) {
    update(path)
    return
  }
  const node = path.split('.').slice(1).reduce<AsciiTreeNode | undefined>(
    (parent, index) => parent?.children[Number(index)], props.node)
  function updateSubtree(branch: AsciiTreeNode, key: string) {
    if (!branch.children.length) return
    update(key)
    branch.children.forEach((child, index) => updateSubtree(child, `${key}.${index}`))
  }
  if (node) updateSubtree(node, path)
}
const matrixChapterIndex = computed(() => chapters.value.findIndex(chapter => chapter.path === matrixOpenChapter.value))
function stepMatrixChapter(direction: -1 | 1) {
  const group = active.value
  const index = matrixChapterIndex.value + direction
  if (!group || index < group.start || index >= group.end) return
  const path = chapters.value[index].path
  const entry = matrixSummaries.value.find(item => matrixChapterPath(item.path) === path)
  if (entry) showMatrixSummary(entry, true)
  else {
    closeMatrixDetail()
    openMatrixPath(path)
    emit('select-summary', path, true)
  }
}
const matrixChapterControls = computed(() => {
  const counts = new Map<string, number>()
  for (const entry of matrixSummaries.value) {
    const chapter = matrixChapterPath(entry.path)
    counts.set(chapter, (counts.get(chapter) ?? 0) + 1)
  }
  const group = active.value
  return {
    counts,
    current: matrixOpenChapter.value,
    pinned: matrixPinnedChapters.value,
    togglePin: toggleMatrixPin,
    hasPrevious: !!group && matrixChapterIndex.value > group.start,
    hasNext: !!group && matrixChapterIndex.value >= group.start && matrixChapterIndex.value < group.end - 1,
    step: stepMatrixChapter,
  }
})
const windowStart = computed(() => active.value
  ? Math.max(active.value.start, Math.min(activeIndex.value - 3, active.value.end - 7)) : 0)
const visibleChapters = computed(() => {
  const group = active.value
  if (!group) return []
  if (mode.value === 'matrix' || showAll.value) return chapters.value.slice(group.start, group.end)
  return chapters.value.slice(windowStart.value, Math.min(group.end, windowStart.value + 7))
})
const positions = computed(() => visibleChapters.value.map(chapter => chapter.index))
const remaining = computed(() => Math.max(0, (active.value ? active.value.end - active.value.start : 0) - 7))
const matchingChapters = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) {
    const group = active.value
    return group ? chapters.value.slice(group.start, group.end) : []
  }
  return chapters.value.filter(chapter => chapter.node.label.toLowerCase().includes(needle)).slice(0, 10)
})
function jumpToGroup(index: number) {
  const group = groups.value[index]
  if (group) selectIndexedChapter(chapters.value[group.start].path)
}
function selectIndexedChapter(path: string) {
  if (mode.value === 'matrix') openMatrixPath(path)
  emit('select-chapter', path)
}
function setMode(value: ModuleDisplayMode) {
  mode.value = value
  try { localStorage.setItem(moduleDisplayModeKey, value) }
  catch { /* Keep the choice for the current view. */ }
  showAll.value = false
  if (value !== 'matrix') closeMatrixDetail()
}
</script>

<template>
  <section ref="modules" class="mindmap-modules" aria-label="模块导图">
    <Teleport defer to="#mindmap-module-controls">
      <header class="mindmap-modules-header">
        <div class="mindmap-modules-document">
          <AppIcon name="file" :size="20" />
          <div><strong :title="title">{{ title }}</strong><small>{{ chapters.length }} 个一级节点</small></div>
        </div>
        <div class="mindmap-modules-controls">
          <div class="mindmap-modules-modes" role="group" aria-label="模块显示方式">
            <button type="button" :aria-pressed="mode === 'modules'" @click="setMode('modules')">模块聚合</button>
            <button type="button" :aria-pressed="mode === 'matrix'" @click="setMode('matrix')">矩阵</button>
          </div>
          <button class="mindmap-modules-link" type="button" :aria-pressed="split && linked" @click="emit('toggle-link')"><AppIcon name="link" :size="14" />双向联动</button>
        </div>
      </header>
    </Teleport>
    <div class="mindmap-modules-workspace" :class="{ 'is-split': split, 'is-matrix': mode === 'matrix' }"
      :style="mode === 'matrix' ? { '--matrix-sidebar-ratio': matrixSidebarWidth / 100 } : undefined">
      <ResizeHandle v-if="mode === 'matrix'" class="mindmap-matrix-divider" :value="matrixSidebarWidth"
        :min="matrixSidebarMinWidth" :max="matrixSidebarMaxWidth" :reset-value="matrixSidebarDefaultWidth"
        reverse aria-label="调整矩阵内容栏宽度"
        title="向左拖宽内容栏，双击恢复默认宽度" @resize="matrixSidebarWidth = $event" @commit="saveMatrixSidebarWidth">
        <span aria-hidden="true" />
      </ResizeHandle>
      <aside class="mindmap-modules-index" :class="{ 'has-matrix-detail': mode === 'matrix' && summary }"
        :aria-label="mode === 'matrix' ? '矩阵侧栏' : '一级节点索引'">
        <button v-if="mode === 'matrix'" type="button" class="mindmap-matrix-index-toggle" :aria-expanded="indexOpen"
          :aria-controls="matrixIndexId" @click="indexOpen = !indexOpen">
          <AppIcon :name="indexOpen ? 'chevron-down' : 'chevron-right'" :size="13" />
          章节索引
        </button>
        <div v-show="mode !== 'matrix' || indexOpen" :id="matrixIndexId" class="mindmap-modules-index-body">
          <label class="mindmap-modules-index-search">
            <span v-if="mode !== 'matrix'">一级节点索引</span>
            <input v-model="query" type="search" aria-label="搜索章节标题" :placeholder="`搜索全部 ${chapters.length} 个标题`" />
          </label>
          <div class="mindmap-modules-index-lists">
            <nav class="mindmap-modules-segments" aria-label="模块和章节范围">
              <h3>章节分段</h3>
              <button v-for="(group, index) in groups" :key="group.start" type="button" :aria-current="index === activeGroupIndex ? 'true' : undefined"
                :title="group.name" @click="jumpToGroup(index)"><small>{{ group.range }}</small><span>{{ group.name }}</span></button>
            </nav>
            <h3 class="mindmap-modules-chapter-heading">{{ query.trim() ? '搜索结果' : '本段章节' }}</h3>
            <nav class="mindmap-modules-chapters" aria-label="章节快跳" tabindex="0">
              <button v-for="chapter in matchingChapters" :key="chapter.path" type="button"
                :aria-current="chapters[selectedIndex]?.path === chapter.path ? 'true' : undefined"
                :title="chapter.node.label"
                @click="selectIndexedChapter(chapter.path)">
                <span>{{ chapter.title }}</span>
                <span v-if="chapter.time" class="mindmap-modules-chapter-time">{{ chapter.time }}</span>
              </button>
              <small v-if="query.trim() && !matchingChapters.length">没有匹配的章节</small>
            </nav>
          </div>
        </div>
        <section v-if="mode === 'matrix'" v-show="summary" :id="summaryPanelId" class="mindmap-matrix-detail" aria-label="卡片内容">
          <template v-if="summary">
            <div class="mindmap-matrix-detail-heading">
              <strong>卡片内容</strong>
              <div v-if="summaryIndex >= 0" class="mindmap-matrix-detail-navigation" role="group" aria-label="本段详情翻阅">
                <button type="button" class="text-button" :disabled="summaryIndex === 0" @click="stepMatrixSummary(-1)">上一条</button>
                <span aria-live="polite">{{ summaryIndex + 1 }} / {{ matrixSummaries.length }}</span>
                <button type="button" class="text-button" :disabled="summaryIndex + 1 === matrixSummaries.length" @click="stepMatrixSummary(1)">下一条</button>
              </div>
              <button v-if="summary.regionId" type="button" class="text-button" @click="emit('jump-to-source', summary.regionId)">定位原文</button>
              <button type="button" class="text-button mindmap-matrix-detail-close" aria-label="收起卡片内容" title="收起卡片内容" @click="closeMatrixDetail">×</button>
            </div>
            <div class="mindmap-matrix-detail-title" :title="summary.title">{{ summary.title }}</div>
            <TextSelectionSurface :key="summary.path" class="mindmap-matrix-detail-scroll" tabindex="0" role="region" aria-label="正文">
            <MarkdownContent v-if="summary.html" class="tree-summary-markdown" :html="summary.html" :resolve-url="resolveUrl" preview-images
                @click.capture="openDetailLink" @open-image="emit('open-image', $event)" />
            <MarkdownContent v-else class="tree-summary-markdown" :source="summary.source" :resolve-url="resolveUrl" preview-images
                @click.capture="openDetailLink" @open-image="emit('open-image', $event)" />
            </TextSelectionSurface>
          </template>
        </section>
      </aside>
      <div v-if="active" class="mindmap-modules-main">
        <div class="mindmap-modules-canvas">
          <slot :positions="positions" :matrix="mode === 'matrix'" :title="active.name" :range="active.range" :summary-panel="summaryPanel"
            :matrix-expanded="matrixExpanded" :set-matrix-expanded="setMatrixExpanded" :matrix-chapter-controls="matrixChapterControls" />
        </div>
        <div class="mindmap-modules-footer-spacer" aria-hidden="true"></div>
        <Teleport to=".app-shell">
          <footer ref="footer" class="mindmap-modules-footer">
            <div class="mindmap-modules-footer-info">
              <span class="mindmap-modules-position" aria-live="polite">
                <span>本段 <strong>{{ active.range }}</strong></span>
                <span>第 <strong>{{ activeIndex + 1 }}</strong> / {{ chapters.length }} 章</span>
              </span>
              <button v-if="expanded && remaining && mode !== 'matrix'" type="button" class="mindmap-module-more"
                :aria-expanded="showAll" @click="showAll = !showAll">
                {{ showAll ? '收起额外章节' : `显示其余 ${remaining} 章` }}
                <AppIcon :name="showAll ? 'chevron-up' : 'chevron-down'" :size="12" />
              </button>
            </div>
            <nav aria-label="切换章节分段">
              <button v-for="(group, index) in groups" :key="group.start" type="button" :aria-label="`定位第 ${group.range} 章`"
                :aria-current="index === activeGroupIndex ? 'true' : undefined" @click="jumpToGroup(index)">
                {{ group.range }}
              </button>
            </nav>
          </footer>
        </Teleport>
      </div>
    </div>
  </section>
</template>

<style scoped>
.mindmap-modules {
  --module-paper: color-mix(in srgb, var(--surface-raised) 91%, var(--accent) 9%);
  --module-canvas: color-mix(in srgb, var(--surface) 96%, var(--accent) 4%);
  --module-root: color-mix(in srgb, var(--accent) 40%, #204637);
  --module-root-ink: #f5fff9;
  display: flex;
  min-width: 0;
  min-block-size: 100cqb;
  flex-direction: column;
  color: var(--ink);
}
.mindmap-modules-header {
  --module-paper: color-mix(in srgb, var(--surface-raised) 91%, var(--accent) 9%);
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
  padding-inline-start: 8px;
  border-inline-start: 1px solid var(--border);
  background: transparent;
}
.mindmap-modules-document { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: min(32vw, 26rem); flex: 0 1 auto; }
.mindmap-modules-document > :deep(.app-icon) {
  display: grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: transparent;
  color: var(--accent);
}
.mindmap-modules-document div { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.mindmap-modules-document strong { overflow: hidden; font: 600 13px/1.35 var(--ui-font); text-overflow: ellipsis; white-space: nowrap; }
.mindmap-modules-document small { flex: none; color: var(--muted); font: 11px/1.35 var(--ui-font); font-variant-numeric: tabular-nums; }
.mindmap-modules-controls { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; max-width: 100%; }
.mindmap-modules-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--module-paper);
}
.mindmap-modules :is(button,input) { font: inherit; color: inherit; }
.mindmap-modules button:focus-visible,.mindmap-modules input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.mindmap-modules-controls button,.mindmap-modules-footer button {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 30px; padding: 3px 8px;
  border: 0; border-radius: 6px; background: transparent; font-size: 12px; cursor: pointer;
}
.mindmap-modules :is(button[aria-pressed="true"],button[aria-current="true"]) { background: var(--accent-soft); color: var(--accent); }
.mindmap-modules-modes button[aria-pressed="true"] {
  background: var(--surface-raised);
  box-shadow: inset 0 0 0 1px var(--border);
  font-weight: 650;
}
.mindmap-modules-controls .mindmap-modules-link { border: 1px solid var(--border); }
.mindmap-modules-link[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
.mindmap-modules-controls button:hover:not([aria-pressed="true"]) { background: var(--accent-soft); }
.mindmap-modules-workspace {
  --module-index-width: clamp(170px, 22%, 292px);
  display: grid;
  flex: 1 0 auto;
  grid-template-columns: var(--module-index-width) minmax(0, 1fr);
  grid-template-areas: "index canvas";
  background: var(--module-paper);
}
.mindmap-modules-workspace:is(.is-split, .is-matrix) {
  grid-template-columns: minmax(0, 1fr) var(--module-index-width);
  grid-template-areas: "canvas index";
}
.mindmap-modules-workspace.is-matrix { --module-index-width: clamp(235px, 30%, 400px); }
.mindmap-matrix-divider { display: none; }
@container (min-width: 630px) {
  .mindmap-modules-workspace.is-matrix {
    --matrix-divider-width: 12px;
    --module-index-width: calc((100% - var(--matrix-divider-width)) * var(--matrix-sidebar-ratio));
    grid-template-columns: minmax(0, 1fr) var(--matrix-divider-width) var(--module-index-width);
    grid-template-areas: "canvas divider index";
  }
  .mindmap-modules-workspace.is-matrix > .mindmap-modules-main { border-inline-end: 0; }
  .mindmap-matrix-divider {
    grid-area: divider;
    position: sticky;
    inset-block-start: 0;
    inset-inline-start: calc(100% - var(--module-index-width) - var(--matrix-divider-width));
    z-index: 2;
    display: grid;
    place-items: center;
    align-self: start;
    block-size: 100cqb;
    border-inline-start: 1px solid var(--border);
    cursor: col-resize;
    touch-action: none;
    user-select: none;
  }
  .mindmap-matrix-divider > span {
    inline-size: 2px;
    block-size: 42px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--accent) 45%, var(--border));
  }
  .mindmap-matrix-divider:is(:hover, :focus-visible, .is-dragging) > span {
    inline-size: 4px;
    background: var(--accent);
  }
}
.mindmap-modules-index {
  grid-area: index;
  position: sticky;
  inset-block-start: 0;
  inset-inline-start: 0;
  z-index: 1;
  align-self: start;
  display: flex;
  flex-direction: column;
  min-width: 0;
  block-size: 100cqb;
  max-block-size: 100cqb;
  overflow: hidden;
  background: var(--module-paper);
  cursor: auto;
}
.mindmap-modules-index-search { flex: none; padding: 14px 12px 10px; border-block-end: 1px solid var(--border); }
.mindmap-modules-index-body { display: flex; flex: 1 1 auto; flex-direction: column; min-block-size: 0; overflow: hidden; }
.has-matrix-detail .mindmap-modules-index-body { flex: 0 1 36%; }
.is-matrix .mindmap-modules-index-search { padding-block: 8px; }
.mindmap-modules-index-lists { display: flex; flex: 1 1 auto; flex-direction: column; min-block-size: 0; overflow: hidden; padding: 8px 10px 12px; }
.mindmap-modules-index label { display: grid; gap: 6px; font: 600 13px/1.4 var(--ui-font); }
.mindmap-modules-index input {
  width: 100%; min-width: 0; padding: 5px 7px; border: 1px solid var(--border); border-radius: 6px;
  background: var(--surface-raised); font-size: 12px;
}
.mindmap-modules-index nav { display: grid; gap: 3px; align-content: start; }
.mindmap-modules-index .mindmap-modules-segments {
  flex: none;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, max(156px, calc((100% - 12px) / 3))), 1fr));
  gap: 5px 6px;
  max-block-size: min(180px, 18cqb);
}
.mindmap-modules-index-lists > nav { min-block-size: 0; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.mindmap-modules-segments button { min-width: 0; }
.mindmap-modules-index h3 { grid-column: 1 / -1; margin: 0; padding: 4px 6px; color: var(--muted); font: 600 11px/1.4 var(--ui-font); }
.mindmap-modules-index nav button {
  display: grid; grid-template-columns: 46px minmax(0, 1fr); gap: 6px; align-items: center;
  width: 100%; min-height: 30px; padding: 4px 7px; text-align: start; border: 0; border-radius: 6px;
  background: transparent; cursor: pointer; font: 12px/1.35 var(--ui-font);
}
.mindmap-modules-index nav button:hover { background: var(--accent-soft); }
.mindmap-modules-index nav button[aria-current="true"] { box-shadow: inset 2px 0 var(--accent); font-weight: 600; }
.mindmap-modules-index nav button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mindmap-modules-index nav button small { padding: 3px 0; border-radius: 4px; background: var(--surface-raised); color: var(--muted); text-align: center; font: 11px var(--mono); }
.mindmap-modules-index .mindmap-modules-chapter-heading {
  flex: none;
  margin-block-start: 8px;
  border-block-start: 1px solid var(--border);
  padding-block-start: 7px;
}
.mindmap-modules-index .mindmap-modules-chapters { flex: 1 1 0; }
.mindmap-modules-chapters:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.mindmap-modules-index .mindmap-modules-chapters button { grid-template-columns: minmax(0, 1fr) auto; }
.mindmap-modules-chapter-time { color: var(--muted); font: 11px/1.4 var(--mono); }
.mindmap-modules-chapters [aria-current="true"] .mindmap-modules-chapter-time { color: inherit; }
.mindmap-modules-main { grid-area: canvas; display: flex; min-width: 0; flex-direction: column; border-inline-start: 1px solid var(--border); background: var(--module-canvas); }
:is(.is-split, .is-matrix) > .mindmap-modules-index { inset-inline-start: calc(100% - var(--module-index-width)); }
:is(.is-split, .is-matrix) > .mindmap-modules-main { border-inline-start: 0; border-inline-end: 1px solid var(--border); }
.mindmap-matrix-index-toggle {
  display: flex;
  align-items: center;
  flex: none;
  gap: 7px;
  min-height: 38px;
  padding: 6px 12px;
  border: 0;
  border-block-end: 1px solid var(--border);
  background: var(--module-paper);
  font-size: 13px;
  font-weight: 600;
  text-align: start;
  cursor: pointer;
}
.mindmap-matrix-index-toggle:hover { background: var(--accent-soft); }
.mindmap-matrix-index-toggle:focus-visible { outline-offset: -2px; }
.mindmap-modules-index.has-matrix-detail { block-size: 100cqb; }
.mindmap-matrix-detail,
.mindmap-matrix-detail-scroll { min-block-size: 0; }
.mindmap-matrix-detail {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  border-block-start: 1px solid var(--border);
  background: var(--surface-raised);
}
.mindmap-matrix-detail-heading {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-block-end: 1px solid var(--border);
  font-size: 13px;
}
.mindmap-matrix-detail-heading button { color: var(--accent); font-size: 12px; }
.mindmap-matrix-detail-heading strong { margin-inline-end: auto; }
.mindmap-matrix-detail-navigation { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.mindmap-matrix-detail-navigation span { color: var(--muted); font: 11px/1.4 var(--mono); }
.mindmap-matrix-detail-navigation button:disabled { opacity: .45; cursor: default; }
.mindmap-matrix-detail-heading .mindmap-matrix-detail-close { min-width: 28px; font-size: 19px; line-height: 1; }
.mindmap-matrix-detail-title {
  flex: none;
  padding: 10px 12px 9px;
  border-block-end: 1px solid var(--border);
  color: var(--ink);
  font-size: 14px;
  font-weight: 650;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  text-wrap: pretty;
}
.mindmap-matrix-detail-scroll { overflow: auto; overscroll-behavior: contain; padding: 12px; overflow-wrap: anywhere; }
.mindmap-modules-canvas {
  flex: 1 0 auto; min-height: 370px; padding: 9px 12px 12px; background-image: radial-gradient(var(--border) .65px, transparent .65px);
  background-size: 18px 18px;
}
.mindmap-modules-canvas :deep(.tree-diagram.is-module) {
  --node-width: clamp(156px, 23cqi, 268px);
  --branch-gap: clamp(22px, 2.5cqi, 38px);
  min-height: 330px;
  padding: 18px 9px;
}
.mindmap-modules-canvas :deep(.is-module .tree-root) {
  flex: 0 0 var(--node-width); display: grid; gap: 5px; align-content: center;
  padding: 14px; border: 0; border-radius: 11px; background: var(--module-root);
  color: var(--module-root-ink); text-align: start;
}
.mindmap-modules-canvas :deep(.is-module .tree-root::after) { display: none; }
.mindmap-modules-canvas :deep(.tree-module-range) { font: 12px/1.5 var(--mono); opacity: .88; }
.mindmap-modules-canvas :deep(.is-module .tree-branch-label),
.mindmap-modules-canvas :deep(.is-module .tree-leaf) { text-wrap: pretty; overflow-wrap: anywhere; }
.mindmap-modules-canvas :deep(.is-module .tree-node-row),
.mindmap-modules-canvas :deep(.is-module .tree-leaf-row) {
  border-color: color-mix(in srgb, var(--map-line) 49%, transparent);
  background: var(--surface-raised);
}
.mindmap-modules-canvas :deep(.is-module > .tree-root-children > .tree-item > .tree-node-row) {
  border-color: color-mix(in srgb, var(--accent) 36%, var(--border));
}
.mindmap-modules-canvas :deep(.is-module > .tree-root-children > .tree-item > .tree-node-row > .tree-branch-label) { font-weight: 650; }
.mindmap-modules-canvas :deep(.is-module .tree-module-time) {
  display: block;
  margin-block-start: 3px;
  color: var(--muted);
  font: 11px/1.4 var(--mono);
}
.mindmap-modules-canvas :deep(.is-module .tree-summary-leaf) { border-radius: 7px; }
.mindmap-modules-canvas :deep(.tree-diagram.is-module:not(.is-module-matrix) .tree-item > :is(.tree-node-row, .tree-leaf-row)) {
  flex: 0 0 var(--node-width);
}
.mindmap-modules-canvas :deep(.tree-diagram.is-module:not(.is-module-matrix) .tree-item > .tree-children) {
  flex: 0 0 max-content;
}
.mindmap-modules-canvas :deep(.is-module .tree-connection-active) { stroke: var(--accent); }
.mindmap-modules-canvas :deep(.tree-diagram.is-module-matrix) { display: grid; width: 100%; align-items: start; gap: 10px; }
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children) {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 165px), 1fr)); gap: 7px; padding: 0;
}
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item) { display: block; grid-column: auto; min-width: 0; }
.mindmap-modules-canvas :deep(.tree-matrix-current-chapter) {
  position: sticky;
  inset-block-start: 0;
  z-index: 1;
  box-shadow: 0 2px 5px color-mix(in srgb, var(--ink) 10%, transparent);
}
.mindmap-modules-canvas :deep(.tree-node-row > .tree-matrix-chapter-jump) {
  grid-column: 1 / -1;
  grid-row: 2;
  display: flex;
  justify-content: space-between;
  gap: 2px;
  padding: 2px 5px;
  border-block-start: 1px solid var(--border);
}
.mindmap-modules-canvas :deep(.has-block-preview > .tree-matrix-chapter-jump) { grid-row: 3; }
.mindmap-modules-canvas :deep(.tree-matrix-chapter-jump button) { min-height: 26px; color: var(--accent); font-size: 12px; white-space: nowrap; }
.mindmap-modules-canvas :deep(.tree-matrix-chapter-jump button:disabled) { opacity: .4; cursor: default; }
.mindmap-modules-canvas :deep(.tree-matrix-chapter-meta) {
  display: flex;
  align-items: center;
  gap: 5px;
  padding-inline-start: 7px;
  color: var(--muted);
  font-size: 11px;
}
.mindmap-modules-canvas :deep(.tree-matrix-chapter-meta button) { margin-inline-start: auto; min-width: 28px; min-height: 26px; }
.mindmap-modules-canvas :deep(.tree-matrix-chapter-meta button[aria-pressed="true"]) { color: var(--accent); background: var(--accent-soft); }
.mindmap-modules-canvas :deep(.is-module-matrix .tree-node-row),
.mindmap-modules-canvas :deep(.is-module-matrix .tree-leaf-row) { box-sizing: border-box; width: 100%; min-width: 0; }
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children) {
  display: grid; gap: 5px; margin: 6px 0 0; padding: 0 0 0 12px;
  border: 0; border-inline-start: 1px solid color-mix(in srgb, var(--map-line) 58%, transparent);
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children > .tree-item) {
  display: block; min-width: 0; margin: 0; padding: 3px 0;
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-connection-canvas) { display: none; }
.mindmap-modules-footer {
  position: fixed;
  inset-block-end: var(--module-footer-bottom, 0px);
  inset-inline-start: var(--module-footer-left, 0px);
  z-index: 8;
  display: flex;
  box-sizing: border-box;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-block-start: auto;
  padding: 6px 12px;
  width: var(--module-footer-width, 100%);
  border-block-start: 1px solid var(--border);
  background: var(--surface-raised);
  box-shadow: 0 -5px 14px color-mix(in srgb, var(--ink) 5%, transparent);
  font-size: 12px;
  color: var(--muted);
}
.mindmap-modules-footer-spacer { flex: 0 0 var(--module-footer-height, 48px); }
.mindmap-modules-footer-info { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
.mindmap-modules-position { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px 9px; font-variant-numeric: tabular-nums; }
.mindmap-modules-position strong { color: var(--ink); }
.mindmap-modules-position > :first-child { padding-inline-end: 9px; border-inline-end: 1px solid var(--border); }
.mindmap-modules-footer nav { display: flex; gap: 2px; max-width: 100%; overflow: auto; padding: 2px; border: 1px solid var(--border); border-radius: 8px; }
.mindmap-modules-footer nav button { flex: none; min-width: 44px; min-height: 28px; color: var(--muted); font: 12px/1.2 var(--mono); white-space: nowrap; }
.mindmap-modules-footer button:hover { background: var(--accent-soft); }
.mindmap-modules-footer nav button[aria-current="true"] { background: var(--accent-soft); color: var(--accent); font-weight: 700; }
.mindmap-modules-footer .mindmap-module-more { border: 1px solid var(--border); color: var(--accent); white-space: nowrap; }
.mindmap-modules-footer button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@container (width < 630px) {
  .mindmap-modules-workspace, .mindmap-modules-workspace:is(.is-split, .is-matrix) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "index" "canvas";
  }
  .mindmap-modules-index { max-block-size: min(220px, 42cqb); border-block-end: 1px solid var(--border); }
  .mindmap-modules-index.has-matrix-detail { max-block-size: min(420px, 65cqb); }
  .mindmap-modules-index .mindmap-modules-segments { max-block-size: 12cqb; }
  :is(.is-split, .is-matrix) > .mindmap-modules-index { inset-inline-start: 0; }
  .mindmap-modules-main, :is(.is-split, .is-matrix) > .mindmap-modules-main { border-inline: 0; }
  .mindmap-modules-index nav { grid-template-columns: repeat(auto-fit, minmax(min(100%, 130px), 1fr)); }
}
</style>
