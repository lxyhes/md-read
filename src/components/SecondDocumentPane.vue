<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, ref, useId, watch } from 'vue'
import type { AiWebModel } from '../aiWebModels'
import type { ReaderDocument, ThemeManifest } from '../types'
import { findDocumentHeading } from '../documentLinks'
import ReaderMarkdown, { type ReaderMarkdownActions } from './ReaderMarkdown.vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  documents: ReaderDocument[]
  currentDocumentId: string | null
  themeMode?: ThemeManifest['mode']
  themeKey: string
  editingDocumentId?: string
  opening?: boolean
  beforeChange?: () => Promise<boolean>
  aiPreviews?: readonly { id: AiWebModel['id'] }[]
  readerActions?: ReaderMarkdownActions
}>()
const emit = defineEmits<{
  activate: [id: string]
  edit: [id: string]
  save: []
  'select-document': [id: string | undefined]
  notify: [message: string]
  'open-link': [url: string, document: ReaderDocument]
}>()
const selectedId = ref(props.documents.find(document => document.id !== props.currentDocumentId)?.id ?? '')
const choices = computed(() => props.documents.filter(document => document.id !== props.currentDocumentId))
const document = computed(() => choices.value.find(document => document.id === props.editingDocumentId)
  ?? choices.value.find(document => document.id === selectedId.value) ?? choices.value[0])
const editing = computed(() => !!document.value && document.value.id === props.editingDocumentId)
watch(() => document.value?.id, id => emit('select-document', id), { immediate: true })
let selectionRequest = 0
async function select(id: string) {
  if (id === document.value?.id) return true
  if (!choices.value.some(choice => choice.id === id)) return false
  const request = ++selectionRequest
  const keepEditing = editing.value
  if (props.beforeChange && !(await props.beforeChange())) return false
  if (request !== selectionRequest || !paneActive || !choices.value.some(choice => choice.id === id)) return false
  selectedId.value = id
  if (keepEditing) {
    await nextTick()
    if (document.value?.id === id) emit('edit', id)
  }
  return true
}
defineExpose({ select })
function documentLabel(document: ReaderDocument) {
  return document.title.replace(/\.(?:md|markdown|qmd)$/i, '').trim() || document.path.split(/[\\/]/).pop() || '未命名文档'
}
const viewport = ref<HTMLElement | null>(null)
const activeRegionId = ref<string | null>(null)
const activeHeadingRegionId = ref<string | null>(null)
const outlineOpen = ref(false)
const outlineId = useId()
const outlineDepth = computed(() => Math.min(6, ...document.value?.headings.map(heading => heading.depth) ?? []))
const scrollPositions = new Map<string, number>()
let paneActive = true

function rememberScroll() {
  if (!paneActive || !document.value || !viewport.value) return
  scrollPositions.set(document.value.id, viewport.value.scrollTop)
  const scrollPadding = Number.parseFloat(getComputedStyle(viewport.value).scrollPaddingTop) || 0
  const top = viewport.value.getBoundingClientRect().top + scrollPadding + 24
  const regions = new Map([...viewport.value.querySelectorAll<HTMLElement>('[data-region-id]')].map(element => [element.dataset.regionId, element]))
  let activeHeading = document.value.headings[0]
  for (const heading of document.value.headings) {
    const region = regions.get(heading.regionId)
    if (region && region.getBoundingClientRect().top <= top) activeHeading = heading
  }
  activeHeadingRegionId.value = activeHeading?.regionId ?? null
}
function restoreScroll() {
  if (viewport.value && document.value) {
    viewport.value.scrollTop = scrollPositions.get(document.value.id) ?? 0
    rememberScroll()
  }
}
onActivated(() => { paneActive = true; void nextTick(restoreScroll) })
onDeactivated(() => { paneActive = false })
watch(editing, active => {
  if (active) rememberScroll()
  else void nextTick(restoreScroll)
})

watch(() => props.currentDocumentId, (id, previous) => {
  if (document.value?.id === id || selectedId.value === id) selectedId.value = previous ?? ''
})
watch(() => document.value?.id, async (id, previous) => {
  if (previous && viewport.value && paneActive) scrollPositions.set(previous, viewport.value.scrollTop)
  if (id) selectedId.value = id
  activeRegionId.value = null
  activeHeadingRegionId.value = null
  await nextTick()
  if (viewport.value) viewport.value.scrollTop = id ? scrollPositions.get(id) ?? 0 : 0
})

function scrollToRegion(regionId: string) {
  const target = [...viewport.value?.querySelectorAll<HTMLElement>('[data-region-id]') ?? []].find(element => element.dataset.regionId === regionId)
  if (target) {
    target.scrollIntoView({ block: 'start', behavior: 'smooth' })
    activeRegionId.value = regionId
    activeHeadingRegionId.value = regionId
  } else emit('notify', '未找到对应章节')
}

function openLink(url: string) {
  if (!document.value) return
  if (!url.startsWith('#')) { emit('open-link', url, document.value); return }
  const heading = findDocumentHeading(document.value, url)
  if (heading) scrollToRegion(heading.regionId)
  else emit('notify', '未找到对应章节')
}

function onKeydown(event: KeyboardEvent) {
  if (editing.value && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    event.stopPropagation()
    emit('save')
    return
  }
  // Keep reading keys in this pane from changing the left document's focus.
  if (!event.ctrlKey && !event.metaKey && !event.altKey && ['ArrowUp', 'ArrowDown', 'Enter', ' ', 'f', 'F'].includes(event.key)) event.stopPropagation()
}
</script>

<template>
  <section v-if="document" class="second-document-pane" :aria-label="`对照文档 ${documentLabel(document)}`" @keydown="onKeydown">
    <header v-if="!editing" class="second-document-toolbar">
      <div class="second-document-actions">
        <button class="second-document-outline-toggle" type="button" :aria-expanded="outlineOpen" :aria-controls="outlineId" @click="outlineOpen = !outlineOpen"><AppIcon name="unordered-list" :size="15" /><span>大纲</span></button>
        <button class="second-document-edit" type="button" :disabled="opening" @click="emit('edit', document.id)"><AppIcon name="edit" :size="14" /><span>{{ opening ? '正在打开…' : '编辑' }}</span></button>
        <button class="second-document-activate" type="button" @click="emit('activate', document.id)"><AppIcon name="reader" :size="14" /><span>阅读工具</span></button>
      </div>
    </header>
    <div class="second-document-body">
      <div v-if="editing" class="second-document-editor">
        <slot name="editor" :document="document" />
      </div>
      <div v-if="!editing" :key="document.id" ref="viewport" class="reader-viewport second-document-viewport" tabindex="0" :aria-label="`阅读 ${document.title}`" @scroll="rememberScroll">
        <div class="reader-content">
          <ReaderMarkdown :regions="document.regions" :active-region-id="activeRegionId"
            :theme-mode="themeMode" :theme-key="themeKey" :ai-previews="aiPreviews" :actions="readerActions"
            @focus="activeRegionId = $event.id" @open-link="openLink" />
        </div>
      </div>
      <div v-show="outlineOpen && !editing" :id="outlineId" class="second-document-outline">
        <div class="second-document-outline-header"><strong>大纲</strong><small>{{ document.headings.length }} 个章节</small></div>
        <nav v-if="document.headings.length" :key="document.id" aria-label="对照文档大纲">
          <button v-for="heading in document.headings" :key="heading.id" type="button" :style="{ paddingInlineStart: `${12 + (heading.depth - outlineDepth) * 12}px` }" :aria-current="(activeHeadingRegionId ?? document.headings[0]?.regionId) === heading.regionId ? 'location' : undefined" @click="scrollToRegion(heading.regionId)">{{ heading.text }}</button>
        </nav>
        <p v-else>这篇文档还没有标题。</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.second-document-pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; background: color-mix(in srgb, var(--surface) 28%, transparent); }
.second-document-pane.is-left-pane { order: -2; }
.second-document-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
.second-document-actions { display: flex; flex: 0 1 auto; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; margin-left: auto; }
.second-document-actions button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 6px 10px; border: 1px solid var(--border); border-radius: 6px; background: transparent; color: var(--muted); font: 12px/1.5 var(--ui-font); white-space: nowrap; }
.second-document-actions .second-document-edit { color: var(--accent); background: color-mix(in srgb, var(--accent) 7%, transparent); }
.second-document-actions button:disabled { opacity: .5; }
.second-document-actions button:hover { color: var(--ink); border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
.second-document-actions .second-document-outline-toggle[aria-expanded="true"] { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
.second-document-toolbar :focus-visible, .second-document-viewport:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.second-document-viewport { flex: 1 1 0; min-width: 0; min-height: 0; scroll-behavior: auto; }
.second-document-body { display: flex; flex: 1 1 0; min-height: 0; overflow: hidden; }
.second-document-editor { display: flex; flex: 1 1 0; flex-direction: column; min-width: 0; min-height: 0; }
.second-document-outline { display: flex; flex: 0 0 clamp(9rem, 30%, 16rem); flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; border-inline-start: 1px solid var(--border); background: var(--surface); }
.second-document-outline-header { display: flex; flex: 0 0 auto; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 8px; padding: 12px; border-bottom: 1px solid var(--border); color: var(--ink); font: 13px/1.5 var(--ui-font); }
.second-document-outline-header small { color: var(--muted); font-size: 11px; }
.second-document-outline nav { display: flex; flex-direction: column; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 8px; scrollbar-width: thin; }
.second-document-outline nav button { flex: 0 0 auto; padding: 7px 12px; border-radius: 4px; background: transparent; color: var(--muted); font: 12px/1.5 var(--ui-font); text-align: left; overflow-wrap: anywhere; }
.second-document-outline nav button:hover, .second-document-outline nav button[aria-current="location"] { color: var(--accent); background: color-mix(in srgb, var(--accent) 9%, transparent); }
.second-document-outline nav button[aria-current="location"] { border-inline-start: 2px solid var(--accent); font-weight: 600; }
.second-document-outline :focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.second-document-outline p { margin: 0; padding: 12px; color: var(--muted); font: 12px/1.5 var(--ui-font); }
.second-document-pane .reader-content { width: min(var(--reader-width), calc(100% - 56px)); padding: 28px 0 80px; }
.second-document-pane :deep(.region-block) { opacity: 1 !important; filter: none !important; }
.second-document-pane :deep(.region-block) { scroll-margin-top: 20px; }
@container document-panes (max-width: 760px) {
  .second-document-pane { border-top: 1px solid var(--border); }
  .second-document-pane.is-left-pane { border-top: 0; border-bottom: 1px solid var(--border); }
  .second-document-toolbar { padding: 10px 16px; }
}
@container document-panes (max-width: 460px) {
  .second-document-actions { width: 100%; margin-left: 0; justify-content: flex-end; }
}
</style>
