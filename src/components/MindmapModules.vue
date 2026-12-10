<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import type { AsciiTreeNode } from '../asciiDiagram'

const props = defineProps<{ node: AsciiTreeNode; selected: string; title: string; split: boolean; linked: boolean; expanded: boolean }>()
const emit = defineEmits<{ 'select-chapter': [path: string]; 'toggle-link': [] }>()
const mode = ref<'modules' | 'pages' | 'matrix'>('modules')
const query = ref('')
const showAll = ref(false)
const modules = ref<HTMLElement | null>(null)
const footer = ref<HTMLElement | null>(null)
watch([modules, footer], ([element, panel], _, onCleanup) => {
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
const chapters = computed(() => props.node.children.flatMap((node, index) => node.detail === undefined ? [{ node, index, path: `0.${index}` }] : []))
const selectedIndex = computed(() => chapters.value.findIndex(chapter => props.selected === chapter.path || props.selected.startsWith(chapter.path + '.')))
const activeIndex = computed(() => Math.max(0, selectedIndex.value))
const groups = computed(() => {
  const size = mode.value === 'pages' ? 20 : 18
  return Array.from({ length: Math.ceil(chapters.value.length / size) }, (_, index) => {
    const start = index * size
    const end = Math.min(start + size, chapters.value.length)
    const name = chapters.value[start].node.label
      .replace(/^(?:第[一二三四五六七八九十百零\d]+[章节篇]\s*|[一二三四五六七八九十百零\d]+[、.．)）]\s*)/, '')
      .replace(/\s+\[?\d{1,2}:\d{2}(?::\d{2})?\]?$/, '')
    return { start, end, name: mode.value === 'pages' ? `第 ${index + 1} 段` : name, range: `${start + 1}–${end}` }
  })
})
const activeGroupIndex = computed(() => groups.value.findIndex(group => activeIndex.value >= group.start && activeIndex.value < group.end))
const active = computed(() => groups.value[activeGroupIndex.value])
watch(activeGroupIndex, () => { showAll.value = false })
const windowStart = computed(() => active.value
  ? Math.max(active.value.start, Math.min(activeIndex.value - 3, active.value.end - 7)) : 0)
const positions = computed(() => {
  const group = active.value
  if (!group) return []
  if (mode.value === 'matrix' || showAll.value) return chapters.value.slice(group.start, group.end).map(chapter => chapter.index)
  return chapters.value.slice(windowStart.value, Math.min(group.end, windowStart.value + 7)).map(chapter => chapter.index)
})
const remaining = computed(() => Math.max(0, (active.value ? active.value.end - active.value.start : 0) - 7))
const matchingChapters = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (!needle) return chapters.value.slice(windowStart.value, Math.min(active.value?.end ?? 0, windowStart.value + 7))
  return chapters.value.filter(chapter => chapter.node.label.toLowerCase().includes(needle)).slice(0, 10)
})
function jumpToGroup(index: number) {
  const group = groups.value[index]
  if (group) emit('select-chapter', chapters.value[group.start].path)
}
function setMode(value: typeof mode.value) {
  mode.value = value
  showAll.value = false
}
</script>

<template>
  <section ref="modules" class="mindmap-modules" aria-label="模块导图">
    <Teleport defer to=".reader-mindmap-heading.is-module-toolbar">
      <header class="mindmap-modules-header">
        <div class="mindmap-modules-document">
          <AppIcon name="file" :size="20" />
          <div><strong>{{ title }}</strong><small>{{ chapters.length }} 个一级节点</small></div>
        </div>
        <div class="mindmap-modules-controls">
          <div class="mindmap-modules-modes" role="group" aria-label="模块显示方式">
            <button type="button" :aria-pressed="mode === 'modules'" @click="setMode('modules')">模块聚合</button>
            <button type="button" :aria-pressed="mode === 'pages'" @click="setMode('pages')">分段浏览</button>
            <button type="button" :aria-pressed="mode === 'matrix'" @click="setMode('matrix')">矩阵</button>
          </div>
          <button class="mindmap-modules-link" type="button" :aria-pressed="split && linked" @click="emit('toggle-link')"><AppIcon name="link" :size="14" />双向联动</button>
        </div>
      </header>
    </Teleport>
    <div class="mindmap-modules-workspace">
      <aside class="mindmap-modules-index" aria-label="一级节点索引">
        <label>一级节点索引
          <input v-model="query" type="search" :placeholder="`搜索全部 ${chapters.length} 个标题`" />
        </label>
        <nav aria-label="模块和章节范围">
          <button v-for="(group, index) in groups" :key="group.start" type="button" :aria-current="index === activeGroupIndex ? 'true' : undefined"
            :title="group.name" @click="jumpToGroup(index)"><small>{{ group.range }}</small><span>{{ group.name }}</span></button>
        </nav>
        <nav class="mindmap-modules-chapters" aria-label="章节快跳">
          <button v-for="chapter in matchingChapters" :key="chapter.path" type="button"
            :aria-current="chapters[selectedIndex]?.path === chapter.path ? 'true' : undefined"
            @click="emit('select-chapter', chapter.path)">{{ chapter.node.label }}</button>
          <small v-if="query && !matchingChapters.length">没有匹配的章节</small>
        </nav>
      </aside>
      <div v-if="active" class="mindmap-modules-main">
        <div class="mindmap-modules-canvas">
          <slot :positions="positions" :matrix="mode === 'matrix'" :title="active.name" :range="active.range" />
        </div>
        <div class="mindmap-modules-footer-spacer" aria-hidden="true"></div>
        <Teleport to=".app-shell">
          <footer ref="footer" class="mindmap-modules-footer">
            <div class="mindmap-modules-footer-info">
              <span aria-live="polite">当前范围 {{ active.range }} · 第 {{ activeIndex + 1 }} / {{ chapters.length }} 章</span>
              <button v-if="expanded && remaining && mode !== 'matrix'" type="button" class="mindmap-module-more"
                :aria-expanded="showAll" @click="showAll = !showAll">{{ showAll ? '收起部分章节' : `显示本段其余 ${remaining} 章` }}</button>
            </div>
            <nav aria-label="导图小地图">
              <button v-for="(group, index) in groups" :key="group.start" type="button" :aria-label="`定位第 ${group.range} 章`"
                :aria-current="index === activeGroupIndex ? 'true' : undefined" @click="jumpToGroup(index)">
                <i aria-hidden="true"></i><small>{{ group.range }}</small>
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
  --module-root: color-mix(in srgb, var(--accent) 40%, #204637);
  --module-root-ink: #f5fff9;
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  gap: 8px;
  min-width: 0;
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
.mindmap-modules-controls { display: flex; align-items: center; gap: 5px; flex-wrap: nowrap; max-width: 100%; }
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
.mindmap-modules-modes button,.mindmap-modules button.mindmap-modules-link,.mindmap-modules-footer button {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 30px; padding: 3px 8px;
  border: 0; border-radius: 6px; background: transparent; font-size: 12px; cursor: pointer;
}
.mindmap-modules :is(button[aria-pressed="true"],button[aria-current="true"]) { background: var(--accent-soft); color: var(--accent); }
.mindmap-modules-modes button[aria-pressed="true"] {
  background: var(--surface-raised);
  box-shadow: inset 0 0 0 1px var(--border);
  font-weight: 650;
}
.mindmap-modules button.mindmap-modules-link { min-height: 36px; border: 1px solid var(--border); padding-inline: 9px; }
.mindmap-modules button.mindmap-modules-link[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
.mindmap-modules-controls button:hover:not([aria-pressed="true"]) { background: var(--accent-soft); }
.mindmap-modules-workspace {
  display: grid;
  flex: 1 0 auto;
  grid-template-columns: clamp(170px, 22%, 292px) minmax(0, 1fr);
  background: var(--module-paper);
}
.mindmap-modules-index { min-width: 0; padding: 15px 11px; cursor: auto; }
@container (width >= 630px) and (height >= 260px) {
  .mindmap-modules-index {
    position: sticky;
    inset-block-start: var(--module-header-height);
    align-self: start;
    max-block-size: calc(100cqb - var(--module-header-height));
    overflow: auto;
    scrollbar-width: thin;
  }
}
.mindmap-modules-index label { display: grid; gap: 6px; font: 600 13px/1.4 var(--ui-font); }
.mindmap-modules-index input {
  width: 100%; min-width: 0; padding: 5px 7px; border: 1px solid var(--border); border-radius: 6px;
  background: var(--surface-raised); font-size: 12px;
}
.mindmap-modules-index nav { display: grid; gap: 3px; margin-block-start: 12px; }
.mindmap-modules-index nav:not(.mindmap-modules-chapters) { max-block-size: 172px; overflow: auto; scrollbar-width: thin; }
.mindmap-modules-index nav button {
  display: grid; grid-template-columns: minmax(45px, auto) minmax(0, 1fr); gap: 5px; align-items: baseline;
  width: 100%; min-height: 28px; padding: 4px 5px; text-align: start; border: 0; border-radius: 5px;
  background: transparent; cursor: pointer; font: 12px/1.35 var(--ui-font);
}
.mindmap-modules-index nav button:hover { background: var(--accent-soft); }
.mindmap-modules-index nav button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mindmap-modules-index nav button small { color: var(--muted); font: 11px var(--mono); }
.mindmap-modules-index .mindmap-modules-chapters { border-block-start: 1px solid var(--border); padding-block-start: 7px; }
.mindmap-modules-index .mindmap-modules-chapters button { grid-template-columns: minmax(0, 1fr); }
.mindmap-modules-main { display: flex; min-width: 0; flex-direction: column; border-inline-start: 1px solid var(--border); background: var(--module-canvas); }
.mindmap-modules-canvas {
  flex: 1 0 auto; min-height: 370px; padding: 9px 12px 12px; background-image: radial-gradient(var(--border) .65px, transparent .65px);
  background-size: 18px 18px;
}
.mindmap-modules-canvas :deep(.tree-diagram.is-module) {
  --node-width: clamp(156px, 23cqi, 246px);
  --branch-gap: clamp(22px, 3cqi, 42px);
  min-height: 330px;
  padding: 18px 9px;
}
.mindmap-modules-canvas :deep(.is-module .tree-root) {
  flex: 0 0 var(--node-width); display: grid; gap: 5px; align-content: center;
  padding: 13px 12px; border: 0; border-radius: 11px; background: var(--module-root);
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
  padding: 8px 12px;
  width: var(--module-footer-width, 100%);
  border-block-start: 1px solid var(--border);
  background: var(--surface-raised);
  box-shadow: 0 -5px 14px color-mix(in srgb, var(--ink) 5%, transparent);
  font-size: 12px;
  color: var(--muted);
}
.mindmap-modules-footer-spacer { flex: 0 0 var(--module-footer-height, 48px); }
.mindmap-modules-footer-info { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
.mindmap-modules-footer nav { display: flex; gap: 3px; max-width: 100%; overflow: auto; border: 1px solid var(--border); border-radius: 8px; padding: 3px; background: var(--surface-raised); }
.mindmap-modules-footer button { flex: none; flex-direction: column; gap: 2px; min-width: 40px; min-height: 32px; padding: 3px 5px; }
.mindmap-modules-footer button:hover { background: var(--module-paper); }
.mindmap-modules-footer button i { position: relative; width: 24px; height: 13px; opacity: .8; }
.mindmap-modules-footer button i::before, .mindmap-modules-footer button i::after { content: ''; position: absolute; border-radius: 2px; background: currentColor; }
.mindmap-modules-footer button i::before { inset: 5px auto auto 0; width: 8px; height: 3px; }
.mindmap-modules-footer button i::after { inset: 1px 0 auto auto; width: 13px; height: 2px; box-shadow: 0 4px currentColor, 0 8px currentColor; }
.mindmap-modules-footer button small { font: 10px/1.2 var(--mono); white-space: nowrap; }
.mindmap-module-more { padding: 4px 7px; border: 1px solid var(--border); border-radius: 7px; background: var(--surface-raised); cursor: pointer; }
@container (width < 630px) {
  .mindmap-modules-workspace { grid-template-columns: minmax(0, 1fr); }
  .mindmap-modules-index { border-block-end: 1px solid var(--border); }
  .mindmap-modules-main { border-inline-start: 0; }
  .mindmap-modules-index nav { grid-template-columns: repeat(auto-fit, minmax(min(100%, 130px), 1fr)); }
}
</style>
