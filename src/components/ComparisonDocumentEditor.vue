<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type MarkdownEditor from './MarkdownEditor.vue'
import DocumentEditorSurface from './DocumentEditorSurface.vue'
import EditorFindPanel from './EditorFindPanel.vue'
import { findEditorMatches, replaceEditorMatches } from '../editorFind'
import { parseMarkdown } from '../parser'
import type { HeadingItem, ReaderDocument, ThemeManifest } from '../types'

const props = defineProps<{
  path: string
  readerDocument?: ReaderDocument
  spellcheck: boolean
  typewriter: boolean
  focusMode: boolean
  themeMode?: ThemeManifest['mode']
  autofocusing: boolean
  status?: string
  dirty?: boolean
  readOnly?: boolean
  initialMode: 'write' | 'split' | 'rich' | 'preview'
  outlineOpen: boolean
  resolveUrl: (url: string) => string
}>()
const source = defineModel<string>({ required: true })
type EditorInput = InstanceType<typeof MarkdownEditor>
type EditingMode = 'write' | 'split' | 'rich' | 'preview'
const emit = defineEmits<{
  save: []
  keydown: [event: KeyboardEvent, editor: EditorInput, mode: EditingMode, toggleMode: () => void]
  paste: [event: ClipboardEvent, editor: EditorInput]
  'line-clipboard': [event: ClipboardEvent, cut: boolean, editor: EditorInput]
  'editor-context': [event: MouseEvent, editor: EditorInput]
  message: [text: string]
  link: [url: string]
  'code-language': [language: string]
  'open-image': [image: HTMLImageElement]
  'toggle-outline': [open: boolean]
}>()
const surface = ref<InstanceType<typeof DocumentEditorSurface>>()
const editor = computed(() => surface.value?.input)
const mode = ref<EditingMode>(props.initialMode === 'preview' ? 'rich' : props.initialMode)
const previewSource = ref(source.value)
const cursor = ref({ offset: 0, line: 1, column: 1 })
const history = ref({ undo: false, redo: false })
const findOpen = ref(false)
const findInput = ref<InstanceType<typeof EditorFindPanel>>()
const query = ref('')
const replacement = ref('')
const matchIndex = ref(-1)
const options = ref({ caseSensitive: false, regex: false, wholeWord: false })
const scope = ref<{ start: number; end: number }>()
const results = computed(() => findEditorMatches(source.value, query.value, { ...options.value, scope: scope.value }))
const preview = computed(() => {
  const { path, readerDocument } = props
  const text = previewSource.value
  if (readerDocument?.path === path && readerDocument.source === text) return readerDocument
  const renderHtml = mode.value === 'split' || mode.value === 'preview'
  try { return parseMarkdown(path, text, props.resolveUrl, { renderHtml }) }
  catch { return null }
})

watch(source, (value, _, onCleanup) => {
  const timer = window.setTimeout(() => { previewSource.value = value }, 160)
  onCleanup(() => window.clearTimeout(timer))
})
watch([query, source, options, scope], () => { matchIndex.value = -1 }, { deep: true })

function changeMode(next: typeof mode.value) {
  if (next === 'preview') findOpen.value = false
  previewSource.value = source.value
  mode.value = next
  if (next !== 'preview') void nextTick(() => editor.value?.focus())
}

function toggleMode() { changeMode(mode.value === 'rich' ? 'write' : 'rich') }

function showFind() {
  if (!findOpen.value && editor.value) {
    const { selectionStart: start, selectionEnd: end } = editor.value
    if (start !== end) query.value = source.value.slice(start, end)
  }
  findOpen.value = true
  void nextTick(() => { findInput.value?.focus(); findInput.value?.select() })
}

function closeFind() {
  findOpen.value = false
  editor.value?.focus()
}

function toggleFindScope() {
  if (scope.value) { scope.value = undefined; return }
  if (!editor.value) return
  const { selectionStart: start, selectionEnd: end } = editor.value
  if (start !== end) scope.value = { start, end }
  else emit('message', '请先选中要查找的范围')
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
  const updated = replaceEditorMatches(source.value, all ? matches : [active], replacement.value, options.value.regex)
  if (scope.value) scope.value = { ...scope.value, end: scope.value.end + updated.delta }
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
  if (mode.value !== 'preview') {
    editor.value?.setSelectionRange(region.sourceStart, region.sourceStart, props.typewriter ? 'center' : 'start')
    editor.value?.focus()
  }
  void surface.value?.scrollToPreviewRegion(region.id)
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
    closeFind()
  }
  if (findOpen.value && key === 'f3') { event.preventDefault(); moveToMatch(event.shiftKey ? -1 : 1) }
  if (mod && !event.shiftKey && (key === 'f' || key === 'h')) {
    event.preventDefault()
    showFind()
  }
}

function toggleOutline() { emit('toggle-outline', !props.outlineOpen) }

defineExpose({
  get input() { return editor.value },
  mode, history, outlineOpen: computed(() => props.outlineOpen),
  hasOutline: computed(() => !!preview.value?.headings.length),
  changeMode, showFind, toggleOutline,
})
</script>

<template>
  <DocumentEditorSurface ref="surface" v-model="source" :mode="mode" :document="preview" :preview-source="previewSource"
    :cursor="cursor" :outline-open="outlineOpen" :status="status" :dirty="dirty" :read-only="readOnly"
    :spellcheck="spellcheck" :typewriter="typewriter" :focus-mode="focusMode" :theme-mode="themeMode"
    :stabilize-focus="!autofocusing" :resolve-url="resolveUrl"
    @show-source="changeMode('split')" @jump="jump" @toggle-outline="emit('toggle-outline', $event)"
    @keydown="editor && emit('keydown', $event, editor, mode, toggleMode)" @contextmenu="editor && emit('editor-context', $event, editor)"
    @paste="editor && emit('paste', $event, editor)" @line-clipboard="(event, cut) => editor && emit('line-clipboard', event, cut, editor)"
    @caret="cursor = $event" @history="history = $event" @refresh-directory-tree="previewSource = source"
    @message="emit('message', $event)" @link="emit('link', $event)" @open-image="emit('open-image', $event)"
    @code-language="emit('code-language', $event)">
    <template #before-workspace>
      <slot name="before-workspace" />
      <EditorFindPanel v-if="findOpen" ref="findInput" v-model:query="query" v-model:replacement="replacement" v-model:options="options"
        :index="matchIndex" :count="results.matches.length" :error="results.error" :scoped="!!scope"
        @close="closeFind" @navigate="moveToMatch" @replace="replace" @toggle-scope="toggleFindScope" />
    </template>
  </DocumentEditorSurface>
</template>
