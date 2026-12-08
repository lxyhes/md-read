<script setup lang="ts">
import { computed, defineAsyncComponent, h, onBeforeUnmount, ref, watch } from 'vue'
import type MarkdownEditorComponent from './MarkdownEditor.vue'
import ContentSkeleton from './ContentSkeleton.vue'
import EditorOutline from './EditorOutline.vue'
import MarkdownContent from './MarkdownContent.vue'
import TreeDiagram from './TreeDiagram.vue'
import { useEditorPreviewWindow } from '../useEditorPreviewWindow'
import type { HeadingItem, ReaderDocument, ThemeManifest } from '../types'

const MarkdownEditor = defineAsyncComponent({
  loader: () => import('./MarkdownEditor.vue'),
  loadingComponent: () => h(ContentSkeleton, { class: 'editor-loading-skeleton', label: '正在加载 Markdown 编辑器', layout: 'text', rows: 8 }),
})

const props = defineProps<{
  mode: 'write' | 'split' | 'rich' | 'preview'
  document: ReaderDocument | null
  previewSource: string
  previewFailed?: boolean
  cursor: { offset: number; line: number; column: number }
  outlineOpen: boolean
  outlineId?: string
  status?: string
  dirty?: boolean
  spellcheck: boolean
  typewriter: boolean
  focusMode: boolean
  stabilizeFocus?: boolean
  themeMode?: ThemeManifest['mode']
  courseOutline?: boolean
  readOnly?: boolean
  resolveUrl: (url: string) => string
}>()
const source = defineModel<string>({ required: true })
const emit = defineEmits<{
  'show-source': []
  'toggle-outline': [open: boolean]
  jump: [heading: HeadingItem]
  keydown: [event: KeyboardEvent]
  paste: [event: ClipboardEvent]
  'line-clipboard': [event: ClipboardEvent, cut: boolean]
  caret: [position: { offset: number; line: number; column: number }]
  history: [state: { undo: boolean; redo: boolean }]
  message: [text: string]
  link: [url: string]
  'code-language': [language: string]
  'refresh-directory-tree': []
  'open-image': [image: HTMLImageElement, documentId: string]
}>()

const input = ref<InstanceType<typeof MarkdownEditorComponent>>()
const preview = ref<HTMLElement>()
const previewRegions = computed(() => props.document?.regions ?? [])
const { virtual, range, syncScroll, scrollToRegion } = useEditorPreviewWindow(preview, previewRegions)
const splitRatio = defineModel<number>('splitRatio', { default: 58 })
const resizing = ref(false)
let cleanupResize: (() => void) | undefined

function resizeTo(ratio: number) { splitRatio.value = Math.min(70, Math.max(36, ratio)) }

function followPreviewFragment(event: MouseEvent) {
  if (!virtual.value || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
    || !(event.target instanceof Element)) return
  const link = event.target.closest<HTMLAnchorElement>('a[href^="#"]:not([target="_blank"])')
  const fragment = link?.getAttribute('href')?.slice(1)
  if (!fragment) return
  const region = previewRegions.value.find(item => item.html.includes(` id="${fragment}"`))
  if (!region) return
  event.preventDefault()
  void scrollToRegion(region.id, fragment)
}

function resizeWithKeyboard(event: KeyboardEvent) {
  switch (event.key) {
    case 'Home': resizeTo(36); break
    case 'End': resizeTo(70); break
    case 'ArrowLeft': resizeTo(splitRatio.value - 2); break
    case 'ArrowRight': resizeTo(splitRatio.value + 2); break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
}

function stopResize() {
  cleanupResize?.()
  cleanupResize = undefined
  resizing.value = false
}

function startResize(event: PointerEvent) {
  const workspace = (event.currentTarget as HTMLElement).parentElement
  const bounds = workspace?.getBoundingClientRect()
  if (!bounds?.width || event.button !== 0 || !event.isPrimary) return
  event.preventDefault()
  stopResize()
  const pointerId = event.pointerId
  const update = (move: PointerEvent) => {
    if (move.pointerId === pointerId) resizeTo((move.clientX - bounds.left) * 100 / bounds.width)
  }
  const finish = (end: PointerEvent) => { if (end.pointerId === pointerId) stopResize() }
  resizing.value = true
  window.addEventListener('pointermove', update)
  window.addEventListener('pointerup', finish)
  window.addEventListener('pointercancel', finish)
  cleanupResize = () => {
    window.removeEventListener('pointermove', update)
    window.removeEventListener('pointerup', finish)
    window.removeEventListener('pointercancel', finish)
  }
  update(event)
}

watch(() => props.mode, mode => { if (mode !== 'split') stopResize() })
onBeforeUnmount(stopResize)
defineExpose({ get input() { return input.value }, scrollToPreviewRegion: scrollToRegion })
</script>

<template>
  <div class="editor-surface document-editor-surface" :class="{ 'editor-typewriter-mode': typewriter, 'is-course-outline': courseOutline, 'is-writing-focused': focusMode }">
    <slot name="before-workspace" />
    <div class="editor-draft-layout">
      <EditorOutline v-if="document?.headings.length" v-show="!focusMode" :id="outlineId" :document="document" :cursor="cursor.offset" :open="outlineOpen"
        @jump="emit('jump', $event)" @toggle="emit('toggle-outline', $event)" />
      <div class="editor-workspace" :class="[`editor-mode-${mode}`, { 'is-resizing-split': resizing }]"
        :style="mode === 'split' ? { '--editor-split-ratio': `${splitRatio}%` } : undefined">
        <section v-show="mode !== 'preview'" class="editor-main-pane" :inert="readOnly"
          :class="mode === 'rich' ? 'editor-rich-pane' : 'editor-source-pane'">
          <MarkdownEditor ref="input" v-model="source" :directory-tree-source="previewSource" :live="mode === 'rich'"
            :spellcheck="spellcheck" :typewriter="typewriter" :focus-mode="focusMode" :theme-mode="themeMode"
            :autofocusing="!stabilizeFocus" :resolve-url="resolveUrl"
            @keydown="emit('keydown', $event)" @paste="emit('paste', $event)" @copy="emit('line-clipboard', $event, false)"
            @cut="emit('line-clipboard', $event, true)" @caret="emit('caret', $event)" @history="emit('history', $event)"
            @message="emit('message', $event)" @link="emit('link', $event)" @code-language="emit('code-language', $event)"
            @refresh-directory-tree="emit('refresh-directory-tree')" />
          <slot name="input-extras" />
        </section>
        <div v-if="mode === 'split'" class="editor-split-divider" role="separator" tabindex="0" aria-orientation="vertical"
          :aria-valuemin="36" :aria-valuemax="70" :aria-valuenow="Math.round(splitRatio)" aria-label="调整源码与预览宽度"
          @pointerdown="startResize" @keydown="resizeWithKeyboard"><span /></div>
        <section v-if="mode === 'split' || mode === 'preview'" class="editor-preview-pane" aria-label="实时阅读预览">
          <div class="editor-pane-heading">
            <span class="editor-pane-title"><i class="editor-pane-dot editor-pane-dot-preview" />阅读预览</span>
            <span class="editor-pane-heading-actions">
              <small>{{ mode === 'preview' ? '仅阅读预览' : document?.headings.length ? `${document.headings.length} 个章节` : '无标题结构' }}</small>
              <button v-if="mode === 'preview'" type="button" @click="emit('show-source')">显示源码</button>
            </span>
          </div>
          <div ref="preview" class="editor-preview-scroll" @scroll.passive="syncScroll" @click="followPreviewFragment">
            <article class="editor-preview" :class="{ 'is-virtual': virtual }">
              <p v-if="previewFailed" class="editor-preview-error">预览暂时无法解析，请检查 Markdown 语法。</p>
              <p v-else-if="!document" class="editor-preview-empty">输入 Markdown 后即可查看预览。</p>
              <div v-if="range.before" :style="{ height: `${range.before}px` }" aria-hidden="true" />
              <template v-for="region in range.regions" :key="region.id">
                <div v-if="region.asciiTree" :data-editor-region-id="region.id">
                  <TreeDiagram :node="region.asciiTree" root directory :copy-text="region.textContent" />
                </div>
                <MarkdownContent v-else :data-editor-region-id="region.id" :html="region.html"
                  :code-region="region.type === 'code' ? region : undefined" :theme-mode="themeMode" preview-images
                  @open-image="emit('open-image', $event, region.documentId)" />
              </template>
              <div v-if="range.after" :style="{ height: `${range.after}px` }" aria-hidden="true" />
            </article>
          </div>
        </section>
      </div>
    </div>
    <div v-if="status !== undefined" class="editor-statusbar">
      <span>{{ mode === 'write' ? '源码写作' : mode === 'rich' ? '所见即所得' : mode === 'preview' ? '阅读预览' : '边写边读' }}</span>
      <span :class="{ 'editor-dirty': dirty }">{{ status }}</span>
      <span>Ln {{ cursor.line }}, Col {{ cursor.column }}</span>
      <span class="editor-status-spacer" />
      <span>支持 Markdown / GFM / 数学公式</span>
      <span>Alt+↑↓ 移动当前段落</span>
    </div>
  </div>
</template>

<style scoped>
.editor-preview.is-virtual > [data-editor-region-id] { display: flow-root; }
</style>
