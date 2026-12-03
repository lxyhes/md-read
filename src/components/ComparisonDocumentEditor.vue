<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Input from './AppInput.vue'
import Button from './AppButton.vue'
import MarkdownEditor from './MarkdownEditor.vue'
import MarkdownContent from './MarkdownContent.vue'
import EditorOutline from './EditorOutline.vue'
import { findEditorMatches, replaceEditorMatches } from '../editorFind'
import { parseMarkdown } from '../parser'
import type { HeadingItem, ThemeManifest } from '../types'

const props = defineProps<{
  path: string
  spellcheck: boolean
  typewriter: boolean
  focusMode: boolean
  themeMode?: ThemeManifest['mode']
  autofocusing: boolean
  initialMode: 'write' | 'split' | 'rich' | 'preview'
  outlineOpen: boolean
  resolveUrl: (url: string) => string
}>()
const source = defineModel<string>({ required: true })
type EditorInput = InstanceType<typeof MarkdownEditor>
type EditingMode = 'write' | 'split' | 'rich'
const emit = defineEmits<{
  save: []
  keydown: [event: KeyboardEvent, editor: EditorInput, mode: EditingMode, toggleMode: () => void]
  paste: [event: ClipboardEvent, editor: EditorInput]
  'line-clipboard': [event: ClipboardEvent, cut: boolean, editor: EditorInput]
  'editor-context': [event: MouseEvent, editor: EditorInput]
  message: [text: string]
  link: [url: string]
  'open-image': [image: HTMLImageElement]
  'toggle-outline': [open: boolean]
}>()
const editor = ref<EditorInput>()
const mode = ref(props.initialMode === 'preview' ? 'rich' : props.initialMode)
const previewSource = ref(source.value)
const cursor = ref(0)
const history = ref({ undo: false, redo: false })
const findOpen = ref(false)
const findInput = ref<InstanceType<typeof Input>>()
const query = ref('')
const replacement = ref('')
const matchIndex = ref(-1)
const results = computed(() => findEditorMatches(source.value, query.value, { caseSensitive: false, regex: false, wholeWord: false }))
const preview = computed(() => {
  try { return parseMarkdown(props.path, previewSource.value, props.resolveUrl) }
  catch { return null }
})

watch(source, (value, _, onCleanup) => {
  const timer = window.setTimeout(() => { previewSource.value = value }, 160)
  onCleanup(() => window.clearTimeout(timer))
})
watch([query, source], () => { matchIndex.value = -1 })

function changeMode(next: typeof mode.value) {
  previewSource.value = source.value
  mode.value = next
  void nextTick(() => editor.value?.focus())
}

function toggleMode() { changeMode(mode.value === 'rich' ? 'write' : 'rich') }

function showFind() {
  if (!findOpen.value && editor.value) {
    const { selectionStart: start, selectionEnd: end } = editor.value
    if (start !== end) query.value = source.value.slice(start, end)
  }
  findOpen.value = true
  void nextTick(() => findInput.value?.focus())
}

function moveToMatch(direction: number) {
  const { matches } = results.value
  if (!matches.length) return
  const start = matchIndex.value === -1 && direction < 0 ? 0 : matchIndex.value
  matchIndex.value = (start + direction + matches.length) % matches.length
  const match = matches[matchIndex.value]
  editor.value?.setSelectionRange(match.start, match.end, 'center')
}

function replace(all: boolean) {
  const { matches } = results.value
  if (!matches.length || !editor.value) return
  const active = matches[Math.max(0, matchIndex.value)]
  if (!active) return
  const updated = replaceEditorMatches(source.value, all ? matches : [active], replacement.value, false)
  const caret = all ? matches[0].start : active.end + updated.delta
  editor.value.replaceSource(updated.value, caret)
  editor.value.focus()
  if (!all) void nextTick(() => {
    const next = results.value.matches.findIndex(match => match.start >= caret)
    matchIndex.value = next >= 0 ? next : results.value.matches.length ? 0 : -1
    const match = results.value.matches[matchIndex.value]
    if (match) editor.value?.setSelectionRange(match.start, match.end, 'center')
  })
}

function jump(heading: HeadingItem) {
  previewSource.value = source.value
  const latest = preview.value
  const target = latest?.headings.find(item => item.id === heading.id) ?? latest?.headings.find(item => item.text === heading.text && item.depth === heading.depth)
  const region = latest?.regions.find(item => item.id === target?.regionId)
  if (!region) return
  editor.value?.setSelectionRange(region.sourceStart, region.sourceStart, 'start')
  editor.value?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  event.stopPropagation()
  const key = event.key.toLowerCase()
  const mod = event.ctrlKey || event.metaKey
  if (mod && key === 's') { event.preventDefault(); emit('save'); return }
  if (mod && event.shiftKey && event.code === 'Digit1') {
    event.preventDefault()
    emit('toggle-outline', !props.outlineOpen)
    return
  }
  if (findOpen.value && key === 'escape') {
    event.preventDefault()
    findOpen.value = false
    editor.value?.focus()
  }
  if (findOpen.value && key === 'f3') { event.preventDefault(); moveToMatch(event.shiftKey ? -1 : 1) }
  if (mod && !event.shiftKey && (key === 'f' || key === 'h')) {
    event.preventDefault()
    showFind()
  }
}

defineExpose({ get input() { return editor.value } })
</script>

<template>
  <div class="comparison-editor editor-surface" :class="{ 'editor-typewriter-mode': typewriter }" @keydown="onKeydown" @contextmenu="editor && emit('editor-context', $event, editor)">
    <div class="comparison-editor-tools editor-quiet-controls" role="group" aria-label="对照文档编辑工具">
      <button type="button" :aria-pressed="mode === 'rich'" @click="changeMode('rich')">所见即所得</button>
      <button type="button" :aria-pressed="mode === 'write'" @click="changeMode('write')">源码</button>
      <button type="button" :aria-pressed="mode === 'split'" @click="changeMode('split')">边写边读</button>
      <button type="button" :disabled="!history.undo" @click="editor?.undo(); editor?.focus()">撤销</button>
      <button type="button" :disabled="!history.redo" @click="editor?.redo(); editor?.focus()">重做</button>
      <button type="button" :aria-expanded="findOpen" @click="showFind">查找替换</button>
    </div>
    <div v-if="findOpen" class="editor-find-panel" aria-label="对照草稿查找替换">
      <div class="editor-find-row">
        <Input ref="findInput" v-model="query" aria-label="查找对照草稿" placeholder="查找" @keydown.enter.prevent="moveToMatch($event.shiftKey ? -1 : 1)" />
        <span role="status">{{ matchIndex + 1 }} / {{ results.matches.length }}</span>
        <Button class="editor-tool-button" type="secondary" :disabled="!results.matches.length" @click="moveToMatch(-1)">上一个</Button>
        <Button class="editor-tool-button" type="secondary" :disabled="!results.matches.length" @click="moveToMatch(1)">下一个</Button>
        <Button class="editor-tool-button" type="secondary" @click="findOpen = false; editor?.focus()">关闭</Button>
      </div>
      <div class="editor-find-row">
        <Input v-model="replacement" aria-label="替换对照草稿" placeholder="替换为" @keydown.enter.prevent="replace(false)" />
        <Button class="editor-tool-button" type="secondary" :disabled="!results.matches.length" @click="replace(false)">替换一处</Button>
        <Button class="editor-tool-button" type="secondary" :disabled="!results.matches.length" @click="replace(true)">全部替换</Button>
      </div>
      <p v-if="results.error" class="search-error" role="alert">{{ results.error }}</p>
    </div>
    <div class="editor-draft-layout">
      <EditorOutline v-if="outlineOpen" :document="preview" :cursor="cursor" @jump="jump" @toggle="emit('toggle-outline', $event)" />
      <div class="comparison-editor-workspace editor-workspace" :class="`editor-mode-${mode}`">
        <section class="editor-main-pane" :class="mode === 'rich' ? 'editor-rich-pane' : 'editor-source-pane'">
          <MarkdownEditor ref="editor" v-model="source" :directory-tree-source="previewSource" :live="mode === 'rich'" :spellcheck="spellcheck" :typewriter="typewriter" :focus-mode="focusMode" :theme-mode="themeMode" :autofocusing="autofocusing" :resolve-url="resolveUrl"
            @keydown="editor && emit('keydown', $event, editor, mode, toggleMode)" @copy="editor && emit('line-clipboard', $event, false, editor)" @cut="editor && emit('line-clipboard', $event, true, editor)"
            @paste="editor && emit('paste', $event, editor)" @caret="cursor = $event.offset" @history="history = $event" @message="emit('message', $event)" @link="emit('link', $event)" @refresh-directory-tree="previewSource = source" />
        </section>
        <section v-if="mode === 'split'" class="editor-preview-pane" aria-label="对照草稿预览">
          <div class="editor-preview-scroll">
            <article class="editor-preview">
              <p v-if="!preview" role="alert">预览暂时无法解析，请检查 Markdown 语法。</p>
              <MarkdownContent v-for="region in preview?.regions" :key="region.id" :html="region.html" :code-region="region.type === 'code' ? region : undefined" :theme-mode="themeMode" preview-images @open-image="emit('open-image', $event)" />
            </article>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.comparison-editor { display: flex; flex: 1 1 0; flex-direction: column; min-width: 0; min-height: 0; }
.comparison-editor-tools { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 6px; }
.comparison-editor-tools button[aria-pressed="true"] { color: var(--accent); background: var(--accent-soft); }
.comparison-editor-tools button:disabled { opacity: .5; }
.comparison-editor :is(.editor-draft-layout, .editor-draft-layout:has(> .editor-draft-outline[open])) { grid-template-columns: minmax(0, 1fr); gap: 0; }
.comparison-editor .editor-draft-layout:has(> .editor-draft-outline[open]) { grid-template-columns: clamp(7rem, 24%, 14rem) minmax(0, 1fr); }
.comparison-editor .comparison-editor-workspace { width: 100%; height: 100%; min-width: 0; min-height: 0; margin: 0; }
.comparison-editor .comparison-editor-workspace.editor-mode-split { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); }
</style>
