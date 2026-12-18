<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import MarkdownContent from './MarkdownContent.vue'
import ResizeHandle from './ResizeHandle.vue'
import TextSelectionSurface from './TextSelectionSurface.vue'
import { mindmapTrailingTimestamp, type AsciiTreeNode } from '../asciiDiagram'
import type { MarkdownUrlResolver } from '../markdown/shared'

const props = defineProps<{ indexCollapsed?: boolean; node: AsciiTreeNode; mode: 'modules' | 'matrix'; selected: string; title: string; split: boolean; expanded: boolean; resolveUrl?: MarkdownUrlResolver }>()
const emit = defineEmits<{
  'select-chapter': [path: string]
  'select-summary': [path: string]
  'jump-to-source': [regionId: string]
  'open-link': [url: string]
  'open-image': [image: HTMLImageElement]
}>()
const mode = computed(() => props.mode)
const matrixSidebarWidthKey = 'moyue:matrix-sidebar-width'
const matrixSidebarMinWidth = 28
const matrixSidebarMaxWidth = 60
const matrixSidebarDefaultWidth = 42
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
type MatrixSummary = { path: string; title: string; source: string; regionId?: string; html?: string }
const summary = ref<MatrixSummary>()
function showMatrixSummary(entry: MatrixSummary) {
  summary.value = entry
  emit('select-summary', entry.path)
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
const chapterList = ref<HTMLElement | null>(null)
const matrixCanvas = ref<HTMLElement | null>(null)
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
const currentChapter = computed(() => chapters.value[activeIndex.value])
watch([matrixCanvas, currentChapter, mode], ([canvas, chapter, view]) => {
  if (view !== 'matrix' || !canvas || !chapter) return
  const card = canvas.querySelector<HTMLElement>(`[data-mindmap-node="${chapter.path}"]`)
  if (!card) return
  const bounds = canvas.getBoundingClientRect()
  const target = card.getBoundingClientRect()
  const delta = target.top < bounds.top ? target.top - bounds.top : Math.max(0, target.bottom - bounds.bottom)
  if (delta) canvas.scrollBy({ top: delta, behavior: 'instant' })
}, { flush: 'post' })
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
const matrixSegments = ref<HTMLElement | null>(null)
watch([matrixSegments, activeGroupIndex], ([nav]) => {
  const selected = nav?.querySelector<HTMLElement>('button[aria-current="true"]')
  if (!nav || !selected) return
  const bounds = nav.getBoundingClientRect()
  const item = selected.getBoundingClientRect()
  nav.scrollLeft += item.left < bounds.left ? item.left - bounds.left : Math.max(0, item.right - bounds.right)
}, { flush: 'post' })
watch(activeGroupIndex, () => {
  showAll.value = false
})
const matrixSummaries = computed(() => {
  const group = active.value
  if (mode.value !== 'matrix' || !group) return []
  const entries: MatrixSummary[] = []
  function collect(node: AsciiTreeNode, path: string, parent?: AsciiTreeNode) {
    if (node.blockPreview) {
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
watch([currentChapter, () => props.selected], ([chapter, path]) => {
  if (summary.value && (path === chapter?.path || matrixChapterPath(summary.value.path) !== chapter?.path)) closeMatrixDetail()
})
const chapterDetails = computed(() => {
  const path = currentChapter.value?.path
  return matrixSummaries.value.filter(entry => path && (entry.path === path || entry.path.startsWith(path + '.')))
})
const displayedDetails = computed(() => summary.value ? [summary.value] : chapterDetails.value)
const detailRegionId = computed(() => summary.value?.regionId ?? currentChapter.value?.node.regionId)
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
  else if (view !== previousView || node !== previousNode || selected === '0') {
    matrixOpenChapter.value = undefined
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
function stepMatrixChapter(direction: -1 | 1) {
  const chapter = chapters.value[activeIndex.value + direction]
  if (chapter) selectIndexedChapter(chapter.path)
}
const matrixChapterControls = computed(() => {
  const counts = new Map<string, number>()
  for (const entry of matrixSummaries.value) {
    const chapter = matrixChapterPath(entry.path)
    counts.set(chapter, (counts.get(chapter) ?? 0) + 1)
  }
  return {
    counts,
    current: currentChapter.value?.path,
    pinned: matrixPinnedChapters.value,
    togglePin: toggleMatrixPin,
    selectChapter: selectIndexedChapter,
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
const chapterListCount = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) return active.value ? `${active.value.end - active.value.start} 章` : '0 章'
  const total = chapters.value.filter(chapter => chapter.node.label.toLowerCase().includes(needle)).length
  return total > matchingChapters.value.length ? `前 ${matchingChapters.value.length} / 共 ${total} 个` : `${total} 个`
})
function revealSelectedChapter() {
  const selected = chapterList.value?.querySelector<HTMLElement>('button[aria-current="true"]')
  if (!selected || typeof selected.scrollIntoView !== 'function') return
  selected.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
}
watch([chapterList, () => props.selected, activeGroupIndex, query], async () => {
  await nextTick()
  revealSelectedChapter()
}, { flush: 'post', immediate: true })
function jumpToGroup(index: number) {
  const group = groups.value[index]
  if (group) selectIndexedChapter(chapters.value[group.start].path)
}
function selectIndexedChapter(path: string) {
  if (mode.value === 'matrix') {
    closeMatrixDetail()
    openMatrixPath(path)
  }
  emit('select-chapter', path)
}
watch(mode, () => {
  showAll.value = false
  query.value = ''
  closeMatrixDetail()
})
function selectMatrixSearchResult(path: string) {
  query.value = ''
  selectIndexedChapter(path)
}
function selectMatrixChapter(path: string, event: Event) {
  selectIndexedChapter(path)
  if (event.currentTarget instanceof Element) closeChapterPicker(event.currentTarget.closest('details'))
}
function closeChapterPicker(picker: HTMLDetailsElement | null) {
  if (!picker?.open) return
  picker.open = false
  picker.querySelector('summary')?.focus()
}
function submitMatrixSearch(event: KeyboardEvent) {
  if (event.isComposing || !query.value.trim() || !matchingChapters.value.length) return
  event.preventDefault()
  selectMatrixSearchResult(matchingChapters.value[0].path)
}
</script>

<template>
  <section ref="modules" class="mindmap-modules" :class="{ 'has-matrix-navigation': mode === 'matrix' }" aria-label="模块导图">
    <div v-if="mode === 'matrix'" class="mindmap-matrix-navigation">
    <div v-if="active" class="mindmap-matrix-segment-bar">
      <nav ref="matrixSegments" aria-label="矩阵分段">
        <button v-for="(group, index) in groups" :key="group.start" type="button"
          :aria-current="activeGroupIndex === index ? 'true' : undefined"
          :title="group.name" @click="jumpToGroup(index)">
          第 {{ index + 1 }} 段 <small>({{ group.range }})</small>
        </button>
      </nav>
      <span class="mindmap-matrix-total">共 {{ chapters.length }} 节</span>
    </div>
    <div class="mindmap-matrix-toolbar">
      <details v-if="active" class="mindmap-matrix-chapter-picker" @keydown.esc.stop="closeChapterPicker($event.currentTarget as HTMLDetailsElement)">
        <summary aria-label="选择章节">
          <span class="mindmap-matrix-chapter-picker-title">{{ currentChapter?.title || '选择章节' }}</span>
          <small v-if="currentChapter?.time">{{ currentChapter.time }}</small>
          <AppIcon name="chevron-down" :size="14" />
        </summary>
        <nav :key="active.start" class="mindmap-matrix-chapter-menu" aria-label="本段章节">
          <button v-for="chapter in chapters.slice(active.start, active.end)" :key="chapter.path" type="button"
            :aria-current="chapter.path === currentChapter?.path ? 'true' : undefined"
            @click="selectMatrixChapter(chapter.path, $event)">
            <span>{{ chapter.title }}</span>
            <small v-if="chapter.time">{{ chapter.time }}</small>
          </button>
        </nav>
      </details>
      <div class="mindmap-matrix-search" @keydown.esc.stop="query = ''">
        <AppIcon name="search" :size="14" />
        <input v-model="query" type="search" aria-label="搜索章节标题" placeholder="搜索全文章节"
          @keydown.enter="submitMatrixSearch" />
        <nav v-if="query.trim()" class="mindmap-matrix-search-results" aria-label="章节搜索结果">
          <small>{{ chapterListCount }}</small>
          <button v-for="chapter in matchingChapters" :key="chapter.path" type="button" @click="selectMatrixSearchResult(chapter.path)">
            {{ chapter.title }} <small v-if="chapter.time">{{ chapter.time }}</small>
          </button>
          <span v-if="!matchingChapters.length">没有匹配的章节</span>
        </nav>
      </div>
    </div>
    </div>
    <div class="mindmap-modules-workspace" :class="{ 'index-collapsed': indexCollapsed && mode !== 'matrix', 'is-split': split, 'is-matrix': mode === 'matrix' }"
      :style="mode === 'matrix' ? { '--matrix-sidebar-ratio': matrixSidebarWidth / 100 } : undefined">
      <ResizeHandle v-if="mode === 'matrix'" class="mindmap-matrix-divider" :value="matrixSidebarWidth"
        :min="matrixSidebarMinWidth" :max="matrixSidebarMaxWidth" :reset-value="matrixSidebarDefaultWidth"
        reverse aria-label="调整矩阵内容栏宽度"
        title="向左拖宽内容栏，双击恢复默认宽度" @resize="matrixSidebarWidth = $event" @commit="saveMatrixSidebarWidth">
        <span aria-hidden="true" />
      </ResizeHandle>
      <aside v-if="mode !== 'matrix'" v-show="!indexCollapsed" class="mindmap-modules-index" aria-label="一级节点索引">
        <div class="mindmap-modules-index-body">
          <label class="mindmap-modules-index-search">
            <span class="chapter-index-heading">章节目录
              <small v-if="groups.length <= 1 && !query.trim()" class="mindmap-modules-chapter-count">{{ chapterListCount }}</small>
            </span>
            <input v-model="query" type="search" aria-label="搜索章节标题" placeholder="搜索章节标题" />
          </label>
          <div class="mindmap-modules-index-lists">
            <nav v-if="groups.length > 1 && !query.trim()" class="mindmap-modules-segments" aria-label="模块和章节范围">
              <h3>章节分段</h3>
              <button v-for="(group, index) in groups" :key="group.start" type="button" :aria-current="index === activeGroupIndex ? 'true' : undefined"
                :title="group.name" @click="jumpToGroup(index)"><small>{{ group.range }}</small><span>{{ group.name }}</span></button>
            </nav>
            <h3 v-if="groups.length > 1 || query.trim()" class="mindmap-modules-chapter-heading">
              <span>{{ query.trim() ? '搜索结果' : '本段章节' }}</span>
              <small class="mindmap-modules-chapter-count">{{ chapterListCount }}</small>
            </h3>
            <nav ref="chapterList" class="mindmap-modules-chapters" aria-label="章节快跳" tabindex="0">
              <button v-for="chapter in matchingChapters" :key="chapter.path" type="button"
                :aria-current="chapters[selectedIndex]?.path === chapter.path ? 'true' : undefined"
                :title="chapter.node.label"
                @click="selectIndexedChapter(chapter.path)">
                <span class="mindmap-modules-chapter-title">{{ chapter.title }}</span>
                <span v-if="chapter.time" class="mindmap-modules-chapter-time">{{ chapter.time }}</span>
              </button>
              <small v-if="query.trim() && !matchingChapters.length">没有匹配的章节</small>
            </nav>
          </div>
        </div>
      </aside>
      <div v-if="active" class="mindmap-modules-main">
        <div ref="matrixCanvas" class="mindmap-modules-canvas">
          <slot :positions="positions" :matrix="mode === 'matrix'" :title="active.name" :range="active.range" :summary-panel="summaryPanel"
            :matrix-expanded="matrixExpanded" :set-matrix-expanded="setMatrixExpanded" :matrix-chapter-controls="matrixChapterControls" />
        </div>
        <div v-if="mode !== 'matrix'" class="mindmap-modules-footer-spacer" aria-hidden="true"></div>
        <Teleport v-if="mode !== 'matrix'" to=".app-shell">
          <footer ref="footer" class="mindmap-modules-footer">
            <div class="mindmap-modules-footer-info">
              <span class="mindmap-modules-position" aria-live="polite">
                第 <strong>{{ activeIndex + 1 }}</strong> / {{ chapters.length }} 章
              </span>
              <button v-if="expanded && remaining" type="button" class="mindmap-module-more"
                :aria-expanded="showAll" @click="showAll = !showAll">
                {{ showAll ? '收起额外章节' : `显示其余 ${remaining} 章` }}
                <AppIcon :name="showAll ? 'chevron-up' : 'chevron-down'" :size="12" />
              </button>
            </div>
            <nav v-if="groups.length > 1" aria-label="切换章节分段" :class="{ 'many-groups': groups.length > 9 }">
              <select aria-label="选择章节分段" :value="activeGroupIndex" @change="jumpToGroup(Number(($event.target as HTMLSelectElement).value))">
                <option v-for="(group, index) in groups" :key="group.start" :value="index">第 {{ group.range }} 章</option>
              </select>
              <button v-for="(group, index) in groups" :key="group.start" type="button" :aria-label="`定位第 ${group.range} 章`"
                :aria-current="index === activeGroupIndex ? 'true' : undefined" @click="jumpToGroup(index)">
                {{ group.range }}
              </button>
            </nav>
          </footer>
        </Teleport>
      </div>
      <aside v-if="mode === 'matrix'" class="mindmap-modules-index mindmap-matrix-reading" aria-label="章节详情">
        <section v-if="currentChapter" :id="summaryPanelId" class="mindmap-matrix-detail">
            <div class="mindmap-matrix-detail-heading" :style="{ '--chapter-progress': (activeIndex + 1) / chapters.length }">
              <div class="mindmap-matrix-detail-navigation" role="group" aria-label="章节翻阅">
                <button type="button" class="text-button" :disabled="activeIndex === 0" @click="stepMatrixChapter(-1)"><AppIcon name="chevron-left" :size="12" />上一章</button>
                <span aria-live="polite" aria-atomic="true"><strong>{{ activeIndex + 1 }}</strong> / {{ chapters.length }}</span>
                <button type="button" class="text-button" :disabled="activeIndex + 1 === chapters.length" @click="stepMatrixChapter(1)">下一章<AppIcon name="chevron-right" :size="12" /></button>
              </div>
              <button v-if="detailRegionId" type="button" class="text-button" @click="emit('jump-to-source', detailRegionId)"><AppIcon name="focus" :size="15" />定位原文</button>
              <small v-else>此章节没有对应的原文位置</small>
            </div>
            <TextSelectionSurface :key="summary?.path ?? currentChapter.path" class="mindmap-matrix-detail-scroll" tabindex="0" role="region" aria-label="正文">
              <header class="region-heading">
                <div class="region-content">
                  <h3>{{ currentChapter.title }}</h3>
                </div>
              </header>
              <small v-if="currentChapter.time" class="mindmap-matrix-reading-time">{{ currentChapter.time }}</small>
              <button v-if="summary" type="button" class="text-button mindmap-matrix-all-details" @click="closeMatrixDetail">查看本章全部内容</button>
              <article v-for="entry in displayedDetails" :key="entry.path" class="mindmap-matrix-reading-entry region-content">
                <h4 v-if="entry.title !== currentChapter.title">{{ entry.title }}</h4>
                <MarkdownContent :html="entry.html" :source="entry.html === undefined ? entry.source : undefined" :resolve-url="resolveUrl" preview-images
                  @click.capture="openDetailLink" @open-image="emit('open-image', $event)" />
              </article>
              <ul v-if="!displayedDetails.length && currentChapter.node.children.length" class="mindmap-matrix-reading-outline">
                <li v-for="(child, index) in currentChapter.node.children" :key="index">{{ child.label }}</li>
              </ul>
              <p v-else-if="!displayedDetails.length" class="mindmap-matrix-reading-empty">本章暂无详情</p>
            </TextSelectionSurface>
        </section>
      </aside>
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
.mindmap-modules :is(button,input) { font: inherit; color: inherit; }
.mindmap-modules button:focus-visible,.mindmap-modules input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.mindmap-modules-footer button {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 30px; padding: 3px 8px;
  border: 0; border-radius: 6px; background: transparent; font-size: 12px; cursor: pointer;
}
.mindmap-modules :is(button[aria-pressed="true"],button[aria-current="true"]) { background: var(--accent-soft); color: var(--accent); }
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
.mindmap-modules-workspace.is-matrix { --module-index-width: clamp(300px, 34%, 480px); }
.mindmap-matrix-navigation {
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 1fr);
  align-items: center;
  gap: 6px 16px;
  padding: 8px 16px;
  border-block-end: 1px solid var(--border);
  background: var(--surface-raised);
}
@container (min-width: 1100px) {
  .mindmap-matrix-navigation { grid-template-columns: minmax(0, 1fr) minmax(360px, 29%); }
}
.mindmap-matrix-segment-bar {
  display: flex;
  align-items: center;
  min-inline-size: 0;
  gap: 8px;
  font: 12px/1.4 var(--ui-font);
}
.mindmap-matrix-segment-bar nav {
  display: flex;
  flex: 1 1 auto;
  min-inline-size: 0;
  gap: 3px;
  overflow-x: auto;
  scrollbar-width: thin;
}
.mindmap-matrix-segment-bar button {
  flex: none;
  min-block-size: 28px;
  padding: 3px 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.mindmap-matrix-segment-bar button[aria-current="true"] {
  border-color: color-mix(in srgb, var(--accent) 25%, var(--border));
  background: var(--accent-soft);
  color: var(--accent);
}
.mindmap-matrix-segment-bar button:hover { background: var(--accent-soft); }
.mindmap-matrix-segment-bar button:focus-visible { outline-offset: -2px; }
.mindmap-matrix-segment-bar small, .mindmap-matrix-total { font: 11px/1.4 var(--mono); }
.mindmap-matrix-total { flex: none; color: var(--muted); white-space: nowrap; }
.mindmap-matrix-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  min-inline-size: 0;
}
.mindmap-matrix-toolbar :is(select, input) {
  min-width: 0;
  padding: 6px 9px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--ink);
  font: 13px var(--ui-font);
}
.mindmap-matrix-chapter-picker {
  position: relative;
  flex: 1 1 360px;
  min-width: 0;
  max-width: min(560px, 58%);
}
.mindmap-matrix-chapter-picker summary {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 31px;
  padding: 4px 9px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-raised);
  font: 13px/1.4 var(--ui-font);
  cursor: pointer;
  list-style: none;
}
.mindmap-matrix-chapter-picker summary::-webkit-details-marker { display: none; }
.mindmap-matrix-chapter-picker summary > :last-child { flex: none; margin-inline-start: auto; color: var(--muted); }
.mindmap-matrix-chapter-picker-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mindmap-matrix-chapter-picker summary small { flex: none; color: var(--muted); font: 11px var(--mono); }
.mindmap-matrix-chapter-picker[open] summary { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 12%, transparent); }
.mindmap-matrix-chapter-menu {
  position: absolute;
  inset: calc(100% + 5px) 0 auto;
  z-index: 10;
  display: grid;
  gap: 2px;
  max-height: min(430px, 62cqb);
  overflow: auto;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised);
  box-shadow: 0 12px 28px color-mix(in srgb, var(--ink) 16%, transparent);
}
.mindmap-matrix-chapter-menu button {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  padding: 6px 8px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--ink);
  font: 12px/1.35 var(--ui-font);
  text-align: start;
  cursor: pointer;
}
.mindmap-matrix-chapter-menu button span { min-width: 0; overflow-wrap: anywhere; }
.mindmap-matrix-chapter-menu button small { flex: none; margin-inline-start: auto; color: var(--muted); font: 11px var(--mono); }
.mindmap-matrix-chapter-menu button:hover,
.mindmap-matrix-chapter-menu button[aria-current="true"] { background: var(--accent-soft); color: var(--accent); }
.mindmap-matrix-search { position: relative; flex: 1 1 160px; min-width: min(142px, 100%); max-width: 240px; margin-inline-start: auto; }
.mindmap-matrix-search > .app-icon { position: absolute; inset-inline-start: 9px; inset-block-start: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
.mindmap-matrix-search input { width: 100%; min-block-size: 31px; padding-inline-start: 29px; background: var(--surface); }
.mindmap-matrix-search-results {
  position: absolute;
  inset: calc(100% + 4px) 0 auto;
  z-index: 5;
  display: none;
  max-block-size: min(320px, 45cqb);
  overflow: auto;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-raised);
  box-shadow: 0 5px 16px color-mix(in srgb, var(--ink) 12%, transparent);
}
.mindmap-matrix-search:focus-within .mindmap-matrix-search-results { display: grid; }
.mindmap-matrix-search-results button { padding: 7px; border-radius: 4px; text-align: start; }
.mindmap-matrix-search-results button:hover { background: var(--accent-soft); }
.mindmap-matrix-search-results small { color: var(--muted); }
.mindmap-matrix-divider { display: none; }
@container (min-width: 630px) {
  .mindmap-modules.has-matrix-navigation { block-size: 100cqb; }
  .mindmap-modules-workspace.is-matrix {
    --matrix-divider-width: 12px;
    --module-index-width: max(min(300px, 45%), calc((100% - var(--matrix-divider-width)) * var(--matrix-sidebar-ratio)));
    grid-template-columns: minmax(0, 1fr) var(--matrix-divider-width) var(--module-index-width);
    grid-template-areas: "canvas divider index";
    flex: 1 1 auto;
    min-block-size: 280px;
    grid-template-rows: minmax(0, 1fr);
  }
  .is-matrix > .mindmap-matrix-reading {
    align-self: stretch;
    block-size: auto;
    max-block-size: none;
    inset-inline-start: 0;
  }
  .mindmap-modules-workspace.is-matrix > .mindmap-modules-main { min-height: 0; border-inline-end: 0; }
  .mindmap-matrix-divider {
    grid-area: divider;
    position: relative;
    z-index: 2;
    display: grid;
    place-items: center;
    align-self: stretch;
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
.mindmap-modules-index-lists { display: flex; flex: 1 1 auto; flex-direction: column; min-block-size: 0; overflow: hidden; padding: 8px 10px 12px; }
.mindmap-modules-index label { display: grid; gap: 6px; font: 600 13px/1.4 var(--ui-font); }
.chapter-index-heading { display: flex; align-items: baseline; justify-content: space-between; }
.mindmap-modules-index input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.mindmap-modules-index input {
  width: 100%; min-width: 0; padding: 7px 9px; border: 1px solid var(--border); border-radius: 6px;
  background: var(--surface-raised); font: 400 12px/1.4 var(--ui-font);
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
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex: none;
  padding-block: 2px 6px;
}
.mindmap-modules-segments + .mindmap-modules-chapter-heading {
  margin-block-start: 8px;
  border-block-start: 1px solid var(--border);
  padding-block-start: 7px;
}
.mindmap-modules-chapter-count {
  flex: none;
  color: var(--muted);
  font: 11px/1.4 var(--mono);
  font-weight: 400;
  white-space: nowrap;
}
.mindmap-modules-index .mindmap-modules-chapters { flex: 1 1 0; }
.mindmap-modules-index .mindmap-modules-chapters {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 4px 8px;
}
.mindmap-modules-chapters:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.mindmap-modules-index .mindmap-modules-chapters button {
  grid-template-columns: minmax(0, 1fr) auto;
  min-width: 0;
  min-height: 36px;
  gap: 8px;
  padding: 8px 10px;
}
.mindmap-modules-index .mindmap-modules-chapters button:hover {
  background: color-mix(in srgb, var(--accent-soft) 60%, transparent);
}
.mindmap-modules-index .mindmap-modules-chapters button[aria-current="true"] {
  color: var(--accent);
  background: var(--accent-soft);
  box-shadow: inset 3px 0 var(--accent);
}
.mindmap-modules-index .mindmap-modules-chapters .mindmap-modules-chapter-title {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.5;
}
.mindmap-modules-chapter-time {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  font: 11px/1.4 var(--mono);
  white-space: nowrap;
}
.mindmap-modules-chapters [aria-current="true"] .mindmap-modules-chapter-time { color: inherit; }
.mindmap-modules-main { grid-area: canvas; display: flex; min-width: 0; flex-direction: column; border-inline-start: 1px solid var(--border); background: var(--module-canvas); }
:is(.is-split, .is-matrix) > .mindmap-modules-index { inset-inline-start: calc(100% - var(--module-index-width)); }
:is(.is-split, .is-matrix) > .mindmap-modules-main { border-inline-start: 0; border-inline-end: 1px solid var(--border); }
.mindmap-modules-workspace.is-matrix > .mindmap-matrix-reading {
  position: relative;
  inset: auto;
  align-self: stretch;
  block-size: auto;
  min-block-size: 0;
  max-block-size: none;
}
.mindmap-matrix-detail,
.mindmap-matrix-detail-scroll { min-block-size: 0; }
.mindmap-matrix-detail {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  background: var(--surface-raised);
}
.mindmap-matrix-detail-heading {
  position: relative;
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  padding: 7px clamp(10px, 2.2cqi, 32px);
  border-block-end: 1px solid var(--border);
  font-size: 13px;
}
.mindmap-matrix-detail-heading::after {
  content: "";
  position: absolute;
  inset: auto 0 -1px;
  height: 2px;
  background: var(--accent);
  opacity: .65;
  transform-origin: left;
  transform: scaleX(var(--chapter-progress));
}
.mindmap-matrix-detail-navigation {
  display: flex;
  align-items: center;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: color-mix(in srgb, var(--accent-soft) 24%, var(--surface-raised));
}
.mindmap-matrix-detail-heading button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  color: var(--accent);
  font: 500 12px var(--ui-font);
  white-space: nowrap;
}
.mindmap-matrix-detail-heading button:hover:enabled { background: var(--accent-soft); }
.mindmap-matrix-detail-heading button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.mindmap-matrix-detail-navigation > span {
  min-width: 52px;
  padding-inline: 8px;
  border-inline: 1px solid var(--border);
  text-align: center;
  color: var(--muted);
  font: 12px/1.3 var(--ui-font);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.mindmap-matrix-detail-navigation strong { color: var(--ink); font-weight: 650; }
.mindmap-matrix-detail-navigation button:disabled { color: var(--muted); opacity: .52; cursor: default; }
.mindmap-matrix-detail-heading > small { color: var(--muted); }
.mindmap-matrix-detail-scroll { overflow: auto; overscroll-behavior: contain; padding: 18px clamp(14px, 2.2cqi, 32px); overflow-wrap: anywhere; }
.mindmap-matrix-reading-time { display: block; margin-block-start: 5px; color: var(--muted); font-family: var(--mono); }
.mindmap-matrix-reading-entry { margin-block-start: 16px; border-block-start: 1px solid var(--border); padding-block-start: 12px; }
.mindmap-matrix-reading-entry :deep(.table-scroll) { max-inline-size: 100%; overflow-x: auto; }
.mindmap-matrix-reading-entry :deep(.table-scroll :is(th, td)) { padding: 8px 10px; overflow-wrap: anywhere; }
.mindmap-matrix-reading-empty, .mindmap-matrix-all-details { margin-block-start: 12px; color: var(--muted); }
.is-matrix .mindmap-modules-canvas {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: clamp(12px, 1.5cqi, 24px);
  background: color-mix(in srgb, var(--surface-raised) 82%, var(--module-canvas));
}
.mindmap-modules-canvas {
  flex: 1 0 auto; min-height: 370px; padding: 9px 12px 12px;
}
.mindmap-modules-canvas :deep(.tree-diagram.is-module) {
  --node-width: clamp(156px, 23cqi, 268px);
  --branch-gap: clamp(30px, 3.5cqi, 48px);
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
  border-color: color-mix(in srgb, var(--border) 35%, transparent);
  background: var(--surface-raised);
}
.mindmap-modules-canvas :deep(.is-module > .tree-root-children > .tree-item > .tree-node-row) {
  border-color: color-mix(in srgb, var(--border) 65%, transparent);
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
.mindmap-modules-canvas :deep(.tree-diagram.is-module-matrix) { display: grid; width: 100%; min-height: 0; padding: 0; align-items: start; }
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children) {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 238px), 1fr));
  align-items: start;
  gap: 6px 8px;
  margin: 0;
  padding: 0;
  border: 0;
}
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item) {
  display: block;
  grid-column: auto;
  min-width: 0;
  padding: 0;
  margin: 0;
}
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item::before) { content: none; }
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item > :is(.tree-node-row, .tree-leaf-row)) {
  min-block-size: 44px;
  cursor: pointer;
  padding-inline: 3px 7px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-raised);
  transition: border-color 140ms, background-color 140ms;
}
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item > :is(.tree-node-row, .tree-leaf-row):hover) {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: color-mix(in srgb, var(--accent-soft) 32%, var(--surface-raised));
}
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-matrix-current-chapter > :is(.tree-node-row, .tree-leaf-row)) {
  border-color: color-mix(in srgb, var(--accent) 60%, var(--border));
  background: color-mix(in srgb, var(--accent-soft) 68%, var(--surface-raised));
  box-shadow: inset 3px 0 var(--accent);
}
.mindmap-modules .mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item > :is(.tree-node-row, .tree-leaf-row) > :is(.tree-branch-label, .tree-leaf)) {
  background: transparent;
  font-size: .9em;
  font-weight: 600;
  line-height: 1.5;
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
.mindmap-modules .mindmap-modules-canvas :deep(.is-module-matrix .tree-matrix-current-chapter > :is(.tree-node-row, .tree-leaf-row) > .is-mindmap-selected:not(:focus-visible)) {
  outline: none;
}
.mindmap-modules .mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item > .tree-node-row:has(> .tree-branch-label)) {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 0 3px;
  padding: 4px 6px 2px 10px;
}
.mindmap-modules .mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item > .tree-node-row > .tree-branch-label) {
  flex: 0 0 100%;
  min-width: 0;
  min-height: 20px;
  padding: 0;
  text-align: start;
  font-size: 14px;
  text-wrap: wrap;
  word-break: normal;
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-node-row > .tree-module-time) {
  margin: 0 auto 0 0;
  pointer-events: none;
}
.mindmap-modules-canvas :deep(.tree-root-children > .tree-item > .tree-node-row > .tree-block-preview) {
  flex: 0 0 100%;
  box-sizing: border-box;
  padding: 6px 9px 9px;
  border: 0;
  border-radius: 7px;
  background: color-mix(in srgb, var(--muted) 7%, var(--surface-raised));
}
.mindmap-modules-canvas :deep(.tree-root-children > .tree-item > .tree-node-row > .tree-block-preview :is(.tree-block-preview-bar, pre, code)) {
  font-size: 12px;
  line-height: 1.6;
}
.mindmap-modules-canvas :deep(.is-module-matrix > .tree-root-children > .tree-item > .tree-node-row > :is(.tree-expand-step, .tree-expand-all, .tree-matrix-pin)) {
  display: inline-grid;
  place-items: center;
  align-self: center;
  inline-size: 28px;
  min-block-size: 28px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--muted);
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-node-row > :is(.tree-expand-step, .tree-expand-all, .tree-matrix-pin):is(:hover, :focus-visible, [aria-pressed="true"])) {
  background: var(--accent-soft);
  color: var(--accent);
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-node-row > button:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.mindmap-modules-canvas :deep(.tree-matrix-detail-count) {
  white-space: nowrap;
  pointer-events: none;
  margin-inline-end: auto;
  color: var(--muted);
  font: 12px/1.4 var(--ui-font);
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-node-row),
.mindmap-modules-canvas :deep(.is-module-matrix .tree-leaf-row) { box-sizing: border-box; width: 100%; min-width: 0; }
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children:not(.tree-root-children)) {
  display: grid; gap: 5px; margin: 6px 0 0; padding: 0 0 0 12px;
  border: 0; border-inline-start: 1px solid color-mix(in srgb, var(--map-line) 58%, transparent);
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children:not(.tree-root-children) > .tree-item) {
  position: relative;
  display: block; min-width: 0; margin: 0; padding: 3px 0;
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children:not(.tree-root-children) > .tree-item::before) {
  position: absolute;
  inset-block-start: 20px;
  inset-inline-end: 100%;
  inline-size: 12px;
  border-block-start: 1px solid var(--map-line);
  content: "";
}
.mindmap-modules-canvas :deep(.tree-matrix-branches:has(> .tree-matrix-branch-list)) {
  display: grid;
  gap: 20px;
  min-inline-size: 0;
  margin-block-start: 16px;
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-matrix-branch-list) {
  gap: 2px;
  margin: 0;
  padding: 0 0 0 12px;
  border-inline-start-color: var(--map-line);
}
.mindmap-modules-canvas :deep(.tree-matrix-branch-caption) {
  margin: 0 0 5px;
  padding: 9px 12px;
  border-radius: 8px;
  background: var(--accent-soft);
  overflow-wrap: anywhere;
  color: var(--ink);
  font: 650 13px/1.45 var(--ui-font);
  list-style: none;
}
.mindmap-modules-canvas :deep(.tree-matrix-branch-list :is(.tree-node-row, .tree-leaf-row)) {
  border-color: transparent;
  background: transparent;
}
.mindmap-modules-canvas :deep(.tree-matrix-branch-list .tree-node-row > :is(.tree-expand-step, .tree-expand-all)) {
  align-self: center;
  min-block-size: 28px;
  border: 0;
  border-radius: 4px;
}
.mindmap-modules-canvas :deep(.tree-matrix-branch-list .tree-branch-label) {
  min-block-size: 34px;
  padding: 5px 8px;
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children .tree-summary-leaf:not(.is-summary-open)) {
  border-color: transparent;
  background: transparent;
}
.mindmap-modules-canvas :deep(.is-module-matrix .tree-children .tree-summary-leaf:hover) {
  border-color: var(--border);
  background: var(--accent-soft);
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
  container: module-footer / inline-size;
  gap: 4px 12px;
  padding: 5px 14px;
  width: var(--module-footer-width, 100%);
  border-block-start: 1px solid color-mix(in srgb, var(--border) 65%, transparent);
  background: color-mix(in srgb, var(--surface) 97%, var(--accent) 3%);
  font: 12px/1.4 var(--ui-font);
  color: var(--muted);
}
.mindmap-modules-footer-spacer { flex: 0 0 var(--module-footer-height, 41px); }
.mindmap-modules-footer-info { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 12px; }
.mindmap-modules-position { white-space: nowrap; font-variant-numeric: tabular-nums; }
.mindmap-modules-position strong { color: var(--ink); }
.mindmap-modules-footer nav { display: flex; align-items: center; gap: 2px; margin-inline-start: auto; }
.mindmap-modules-footer nav button {
  min-width: 44px;
  white-space: nowrap;
  color: var(--muted);
  font: 12px/1.4 var(--ui-font);
  font-variant-numeric: tabular-nums;
}
.mindmap-modules-footer button:hover { background: var(--accent-soft); }
.mindmap-modules-footer nav button[aria-current="true"] {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.mindmap-modules-footer .mindmap-module-more { color: var(--accent); white-space: nowrap; }
.mindmap-modules-footer select {
  display: none;
  background: transparent;
  border: 0;
  color: var(--accent);
  font: inherit;
  height: 30px;
  cursor: pointer;
}
.mindmap-modules-footer .many-groups select { display: block; }
.mindmap-modules-footer .many-groups button { display: none; }
@container module-footer (max-width: 850px) {
  .mindmap-modules-footer nav select { display: block; }
  .mindmap-modules-footer nav button { display: none; }
}
.mindmap-modules-footer button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@container (width < 630px) {
  .mindmap-matrix-toolbar { flex-wrap: wrap; }
  .mindmap-matrix-chapter-picker, .mindmap-matrix-search { min-width: 0; max-width: 100%; }
  .mindmap-modules-workspace, .mindmap-modules-workspace:is(.is-split, .is-matrix) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "index" "canvas";
  }
  .mindmap-modules-index { max-block-size: min(220px, 42cqb); border-block-end: 1px solid var(--border); }
  .mindmap-modules-workspace.is-matrix { grid-template-areas: "canvas" "index"; }
  .is-matrix .mindmap-modules-canvas { flex-basis: clamp(150px, 35cqb, 300px); }
  .mindmap-modules-index.mindmap-matrix-reading { position: static; block-size: auto; max-block-size: none; }
  .mindmap-matrix-detail-scroll { max-block-size: max(190px, 55cqb); }
  .mindmap-modules-index .mindmap-modules-segments { max-block-size: 12cqb; }
  :is(.is-split, .is-matrix) > .mindmap-modules-index { inset-inline-start: 0; }
  .mindmap-modules-main, :is(.is-split, .is-matrix) > .mindmap-modules-main { border-inline: 0; }
  .mindmap-modules-index nav { grid-template-columns: repeat(auto-fit, minmax(min(100%, 130px), 1fr)); }
}
.mindmap-modules-workspace.index-collapsed:not(.is-matrix) {
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "canvas";
}
.index-collapsed > .mindmap-modules-main { border-inline: 0; }
</style>
