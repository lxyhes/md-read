<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { buildMindmapKnowledge, layoutMindmapKnowledge, type KnowledgeRelation } from '../mindmapKnowledge'
import { mindmapTrailingTimestamp } from '../asciiDiagram'
import type { ReaderDocument } from '../types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ document: ReaderDocument }>()
const emit = defineEmits<{ 'jump-to-source': [regionId: string] }>()
const graph = computed(() => buildMindmapKnowledge(props.document))
const layout = computed(() => layoutMindmapKnowledge(graph.value))
const topics = computed(() => graph.value.nodes.flatMap(concept => {
  const position = layout.value.positions.get(concept.key)
  return position ? [{ ...concept, ...position }] : []
}))
const selected = ref('')
const canvas = ref<HTMLElement>()
const arrowId = useId()
const measured = shallowRef<{ relation: KnowledgeRelation; branch: number; main: boolean; path: string; labelX: number; labelY: number }[]>([])
const labels = computed(() => new Map(graph.value.nodes.map(node => [node.key, node.label])))
const title = computed(() => {
  const { title, path } = props.document
  if (!mindmapTrailingTimestamp(title.trim())) return title
  return path.split(/[\\/]/).pop()?.replace(/\.(?:md|markdown|qmd)$/i, '') || title
})
const adjacent = computed(() => graph.value.relations.filter(edge => edge.from === selected.value || edge.to === selected.value))
const connected = computed(() => new Set(adjacent.value.flatMap(edge => [edge.from, edge.to])))
const evidence = shallowRef<KnowledgeRelation>()

watch(graph, () => { selected.value = ''; evidence.value = undefined })
function select(key: string) {
  selected.value = selected.value === key ? '' : key
  evidence.value = undefined
}

watch([canvas, graph, layout], ([element, data, placed], _, onCleanup) => {
  if (!element) { measured.value = []; return }
  const nodes = new Map([...element.querySelectorAll<HTMLElement>('[data-knowledge-concept]')].map(node => [node.dataset.knowledgeConcept, node]))
  let frame = 0
  const measure = () => {
    frame = 0
    const viewport = element.getBoundingClientRect()
    if (!viewport.width) return
    measured.value = data.relations.flatMap(relation => {
      const from = nodes.get(relation.from)?.getBoundingClientRect()
      const to = nodes.get(relation.to)?.getBoundingClientRect()
      const start = placed.positions.get(relation.from)
      const end = placed.positions.get(relation.to)
      if (!from?.width || !to?.width || !start || !end) return []
      const forward = end.x > start.x
      const branch = placed.branches.get(relation) ?? 0
      const main = Boolean(branch && Math.min(start.depth, end.depth) === 0)
      const x1 = (forward ? from.right : from.left) - viewport.left
      const x2 = (forward ? to.left : to.right) - viewport.left
      const y1 = (start.depth ? from.bottom - 5 : from.top + from.height / 2) - viewport.top
      const y2 = (end.depth ? to.bottom - 5 : to.top + to.height / 2) - viewport.top
      const middle = (x1 + x2) / 2
      const bow = branch ? middle : middle + (forward ? 22 : -22)
      return [{ relation, branch, main, path: `M ${x1} ${y1} C ${bow} ${y1}, ${bow} ${y2}, ${x2} ${y2}`,
        labelX: middle, labelY: (y1 + y2) / 2 - 8 }]
    })
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule)
  observer?.observe(element)
  for (const node of nodes.values()) observer?.observe(node)
  schedule()
  onCleanup(() => {
    if (frame) cancelAnimationFrame(frame)
    observer?.disconnect()
  })
}, { flush: 'post' })

const lineActive = (edge: KnowledgeRelation) => edge.from === selected.value || edge.to === selected.value
const evidenceText = computed(() => {
  if (!evidence.value) return ''
  const { region, from, to } = evidence.value
  const text = region.textContent.trim().replace(/\s+/g, ' ')
  if (text.length <= 360) return text
  const lower = text.toLowerCase()
  const start = Math.max(0, Math.min(...[from, to].map(key => lower.indexOf((labels.value.get(key) ?? '').toLowerCase())).filter(index => index >= 0)) - 36)
  const offset = Number.isFinite(start) ? start : 0
  return `${offset ? '…' : ''}${text.slice(offset, offset + 350)}${offset + 350 < text.length ? '…' : ''}`
})

</script>

<template>
  <section class="knowledge-map" aria-label="知识关系图">
    <header class="knowledge-map-header">
      <strong>{{ title }}</strong>
      <button v-if="selected" class="text-button" type="button" @click="select(selected)">看全图</button>
    </header>
    <div v-if="topics.length" ref="canvas" class="knowledge-map-canvas" role="group" aria-label="概念节点"
      :style="{ minWidth: layout.width + 'px', height: layout.height + 'px' }">
      <svg class="knowledge-map-lines" aria-hidden="true" focusable="false">
        <defs>
          <marker :id="arrowId" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
            <path class="knowledge-map-arrow" d="M 0 0 L 8 4 L 0 8 Z" />
          </marker>
        </defs>
        <path v-for="(line, index) in measured" v-show="line.branch || lineActive(line.relation)" :key="index" :d="line.path" :data-branch="line.branch"
          :class="{ 'is-active': lineActive(line.relation), 'is-muted': selected && !lineActive(line.relation), 'is-main': line.main, 'is-cross-link': !line.branch }"
          :marker-end="line.relation.label === '指向' ? `url(#${arrowId})` : undefined" />
      </svg>
      <div class="knowledge-map-line-labels" aria-hidden="true">
        <span v-for="(line, index) in measured" v-show="lineActive(line.relation)"
          :key="index" :style="{ left: line.labelX + 'px', top: line.labelY + 'px' }">{{ line.relation.label }}</span>
      </div>
      <button v-for="concept in topics" :key="concept.key" type="button" class="knowledge-map-node"
        :class="{ 'is-core': !concept.depth, 'is-main-topic': concept.depth === 1, 'is-muted': selected && !connected.has(concept.key) }"
        :data-branch="concept.branch" :data-depth="concept.depth" :data-knowledge-concept="concept.key" :aria-pressed="selected === concept.key"
        :style="{ left: (concept.x / layout.width * 100) + '%', top: concept.y + 'px' }"
        @click="select(concept.key)">{{ concept.label }}</button>
    </div>
    <p v-else class="knowledge-map-empty">这篇文档暂未找到有原文依据的概念关系。</p>
    <aside v-if="selected" class="knowledge-map-detail" aria-label="所选概念的关系">
      <h3>{{ labels.get(selected) }}</h3>
      <ul>
        <li v-for="(edge, index) in adjacent" :key="index">
          <button type="button" class="text-button" :aria-pressed="evidence === edge" @click="evidence = edge">
            <span>{{ labels.get(edge.from) }}</span><small>{{ edge.label }}</small><span>{{ labels.get(edge.to) }}</span>
          </button>
        </li>
      </ul>
      <div v-if="evidence" class="knowledge-map-evidence">
        <blockquote>{{ evidenceText }}</blockquote>
        <button type="button" class="text-button" @click="emit('jump-to-source', evidence.region.id)">
          <AppIcon name="pin" :size="13" />定位原文
        </button>
      </div>
    </aside>
  </section>
</template>

<style scoped>
.knowledge-map { width: min(100%, 980px); margin: 0 auto; padding: clamp(12px, 2cqi, 24px); color: var(--ink); }
.knowledge-map-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-block-end: 10px; }
.knowledge-map-header strong { overflow-wrap: anywhere; }
.knowledge-map-header button { flex: none; }
.knowledge-map-canvas {
  position: relative;
  isolation: isolate;
  background: radial-gradient(color-mix(in srgb, var(--border) 80%, transparent) .65px, transparent .65px) 0 0 / 18px 18px;
}
[data-branch="1"] { --knowledge-branch: var(--accent); }
[data-branch="2"] { --knowledge-branch: color-mix(in srgb, var(--accent) 25%, #4575ad); }
[data-branch="3"] { --knowledge-branch: color-mix(in srgb, var(--accent) 22%, #b07138); }
[data-branch="4"] { --knowledge-branch: color-mix(in srgb, var(--accent) 22%, #8a66a6); }
[data-branch="5"] { --knowledge-branch: color-mix(in srgb, var(--accent) 25%, #aa6269); }
[data-branch="6"] { --knowledge-branch: color-mix(in srgb, var(--accent) 20%, #6c823a); }
.knowledge-map-lines,
.knowledge-map-line-labels { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; pointer-events: none; }
.knowledge-map-lines > path { fill: none; stroke: var(--knowledge-branch, var(--muted)); stroke-width: 2; stroke-linecap: round; }
.knowledge-map-lines > path.is-main { stroke-width: 3.1; }
.knowledge-map-lines > path.is-active { stroke-width: 3.5; }
.knowledge-map-lines > path.is-muted { opacity: .20; }
.knowledge-map-lines > path.is-cross-link { stroke-width: 1.4; stroke-dasharray: 4 4; }
.knowledge-map-arrow { fill: var(--muted); }
.knowledge-map-line-labels span {
  position: absolute; transform: translate(-50%, -50%); padding: 1px 4px; border-radius: 4px;
  background: var(--surface-raised); color: var(--muted); font: 11px/1.4 var(--ui-font); white-space: nowrap;
}
.knowledge-map-node {
  position: absolute; transform: translate(-50%, -50%); width: max-content; max-width: 132px; min-height: 42px; padding: 6px 10px 10px;
  overflow-wrap: anywhere; border: 0; background: transparent; color: var(--ink);
  font: 500 14px/1.4 var(--ui-font); cursor: pointer;
}
.knowledge-map-node:not(.is-core)::after {
  position: absolute; content: ""; pointer-events: none; inset: auto 0 4px; height: 2px;
  border-radius: 2px; background: var(--knowledge-branch);
}
.knowledge-map-node.is-main-topic { font-weight: 650; }
.knowledge-map-node.is-core {
  max-width: 146px; min-height: 52px; padding: 10px 16px; border-radius: 24px;
  background: var(--accent); color: var(--app-bg); font-size: 16px; font-weight: 650;
}
.knowledge-map-node[aria-pressed="true"]:not(.is-core),
.knowledge-map-node:not(.is-core):hover { background: var(--accent-soft); border-radius: 7px; }
.knowledge-map-node.is-muted:not(.is-core) { color: var(--muted); }
.knowledge-map-node.is-muted::after { opacity: .32; }
.knowledge-map-node:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.knowledge-map-detail { margin-block-start: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface-raised); }
.knowledge-map-detail h3 { margin: 0 0 6px; font-size: 15px; }
.knowledge-map-detail ul { list-style: none; display: flex; flex-wrap: wrap; gap: 5px; margin: 0; padding: 0; }
.knowledge-map-detail button { display: inline-flex; align-items: center; gap: 5px; }
.knowledge-map-detail button small { color: var(--muted); }
.knowledge-map-detail button[aria-pressed="true"] { color: var(--accent); background: var(--accent-soft); }
.knowledge-map-evidence { margin-block-start: 9px; }
.knowledge-map-evidence blockquote { margin: 0 0 5px; padding-inline-start: 9px; border-inline-start: 2px solid var(--accent); overflow-wrap: anywhere; }
.knowledge-map-empty { padding: 12px; color: var(--muted); }
</style>
