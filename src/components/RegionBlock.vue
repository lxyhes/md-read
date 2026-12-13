<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { AiWebModel } from '../aiWebModels'
import type { Annotation, ReaderRegion, ThemeManifest } from '../types'
import ReaderInk from './ReaderInk.vue'
import MermaidBlock from './MermaidBlock.vue'
import TreeDiagram from './TreeDiagram.vue'
import AppIcon from './AppIcon.vue'
import CodeFoldButton from './CodeFoldButton.vue'
import MarkdownContent from './MarkdownContent.vue'
import { asciiDiagramToMermaid, asciiTreeToTree } from '../asciiDiagram'
import { parseComparisonLayout } from '../comparisonLayout'
import { canHighlightCode, codeLineAtPoint, isLongCodeBlock } from '../codeDisplay'

const props = defineProps<{ region: ReaderRegion; annotations?: Annotation[]; focused: boolean; active: boolean; focusDistance?: number; themeMode?: ThemeManifest['mode']; themeKey?: string; treeExpansionRequest?: { open: boolean }; aiPreviews?: readonly { id: AiWebModel['id'] }[] }>()
const emit = defineEmits<{ focus: []; openViewer: [region?: ReaderRegion]; 'open-link': [url: string]; 'search-term': [request: { term: string; model: AiWebModel }]; 'code-copied': []; 'math-copied': []; 'math-copy-failed': []; 'toggle-task': []; 'copy-image': [] }>()
const codeLanguage = computed(() => String(props.region.metadata?.language ?? 'text'))
const proseCodeLanguage = computed(() => /^(?:text|plaintext|markdown|md)$/i.test(codeLanguage.value))
const asciiDiagramCandidate = computed(() => props.region.type === 'code' && proseCodeLanguage.value)
const highlighted = ref(props.region.html)
const copied = ref(false)
const wrapped = ref(true)
const codeFolded = ref(props.region.type === 'code' && isLongCodeBlock(props.region.textContent))
const selectedCodeText = ref('')
const activeCodeLine = ref('')
let copyTimer: number | null = null
const asciiTree = computed(() => props.region.asciiTree ?? (asciiDiagramCandidate.value ? asciiTreeToTree(props.region.textContent) : null))
const asciiDiagramCode = computed(() => !asciiTree.value && asciiDiagramCandidate.value ? asciiDiagramToMermaid(props.region.textContent) : null)
const isDiagramLike = computed(() => Boolean(asciiTree.value || asciiDiagramCode.value))
const codeLineCount = computed(() => Math.max(1, props.region.textContent.split(/\r?\n/).length))
const focusDistanceClass = computed(() => `focus-distance-${Math.min(3, Math.max(0, props.focusDistance ?? 0))}`)
const longHeading = computed(() => props.region.type === 'heading'
  && props.region.textContent.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, 'aa').length >= 48)
const regionAnnotations = computed(() => props.annotations?.filter((annotation) => annotation.regionId === props.region.id) ?? [])
const comparisonLayout = computed(() => ['paragraph', 'blockquote'].includes(props.region.type) ? parseComparisonLayout(props.region.textContent) : null)
const regionRoot = ref<HTMLElement | null>(null)
const codeVisible = ref(false)
let codeVisibilityObserver: IntersectionObserver | null = null
let codeRequest = 0

function highlightedHtml(source: string) {
  if (typeof document === 'undefined' || !regionAnnotations.value.length || props.region.type === 'code') return source
  const root = document.createElement('div')
  root.innerHTML = source
  for (const annotation of regionAnnotations.value) {
    if (annotation.ink) continue
    const needle = annotation.selectedText.trim()
    if (!needle) continue
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node: Text | null
    while ((node = walker.nextNode() as Text | null)) {
      if (node.parentElement?.closest('mark.reader-highlight')) continue
      const start = node.data.indexOf(needle)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + needle.length)
      const mark = document.createElement('mark')
      mark.className = 'reader-highlight'
      mark.style.setProperty('--highlight-color', annotation.color)
      range.surroundContents(mark)
      break
    }
  }
  return root.innerHTML
}
const renderedHtml = computed(() => highlightedHtml(props.region.html))

async function updateCode() {
  if (props.region.type !== 'code') {
    highlighted.value = props.region.html
    return
  }
  const request = ++codeRequest
  if (codeFolded.value || !canHighlightCode(props.region.textContent)) {
    highlighted.value = props.region.html
    return
  }
  const { highlightCode } = await import('../highlight')
  const html = await highlightCode(props.region.textContent, String(props.region.metadata?.language ?? 'text'), props.themeMode)
  if (request === codeRequest) highlighted.value = html
}
function observeCode() {
  if (props.region.type !== 'code') return
  if (typeof IntersectionObserver === 'undefined') {
    codeVisible.value = true
    void updateCode()
    return
  }
  codeVisibilityObserver = new IntersectionObserver((entries) => {
    if (!entries[0]?.isIntersecting) return
    codeVisible.value = true
    codeVisibilityObserver?.disconnect()
    codeVisibilityObserver = null
    void updateCode()
  }, { rootMargin: '240px 0px' })
  if (regionRoot.value) codeVisibilityObserver.observe(regionRoot.value)
}
onMounted(observeCode)
watch(() => props.region.id, () => {
  codeFolded.value = props.region.type === 'code' && isLongCodeBlock(props.region.textContent)
})
watch(() => [props.region, props.themeMode, codeFolded.value], () => {
  if (props.region.type !== 'code') {
    highlighted.value = props.region.html
    return
  }
  if (codeVisible.value) void updateCode()
})
function toggleCodeFold() {
  codeFolded.value = !codeFolded.value
  selectedCodeText.value = ''
  activeCodeLine.value = ''
}
onUnmounted(() => {
  if (copyTimer) window.clearTimeout(copyTimer)
  codeVisibilityObserver?.disconnect()
})

async function copyCode() {
  try {
    await navigator.clipboard.writeText(props.region.textContent)
    copied.value = true
    emit('code-copied')
    if (copyTimer) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => { copied.value = false }, 1400)
  } catch {
    copied.value = false
  }
}
function selectCodeLine(event: MouseEvent) {
  activeCodeLine.value = codeLineAtPoint(event)
}
function captureCodeSelection(event: MouseEvent) {
  const body = event.currentTarget as HTMLElement
  const selection = window.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null
  selectedCodeText.value = selection && range && body.contains(range.commonAncestorContainer) ? selection.toString().trim() : ''
}
async function copyCodeText(text: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    emit('code-copied')
    if (copyTimer) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => { copied.value = false }, 1400)
  } catch {
    copied.value = false
  }
}
function copySelectedCode() { void copyCodeText(selectedCodeText.value) }
function copyActiveCodeLine() { void copyCodeText(activeCodeLine.value) }
async function copyMathMl() {
  try {
    const { renderMathMl } = await import('../markdown/mathRenderer')
    const mathMl = renderMathMl(props.region.textContent, true)
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([mathMl], { type: 'text/html' }),
        'text/plain': new Blob([mathMl], { type: 'text/plain' }),
      })])
    } else {
      await navigator.clipboard.writeText(mathMl)
    }
    copied.value = true
    emit('math-copied')
    if (copyTimer) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => { copied.value = false }, 1400)
  } catch {
    copied.value = false
    emit('math-copy-failed')
  }
}
function handleContentClick(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest('.task-checkbox')) {
    event.preventDefault()
    event.stopPropagation()
    emit('toggle-task')
    return
  }
  const link = target.closest<HTMLAnchorElement>('a[href]')
  const url = link?.getAttribute('href')?.trim()
  if (link) {
    event.stopPropagation()
    if (!url) return
    event.preventDefault()
    emit('open-link', url)
    return
  }
  if (props.region.type === 'table' || target.closest('img, button, summary, details')) event.stopPropagation()
}

function openInlineImage(image: HTMLImageElement) {
  emit('openViewer', {
    ...props.region,
    type: 'image',
    textContent: image.alt,
    asciiTree: undefined,
    metadata: { url: image.currentSrc || image.getAttribute('src') },
  })
}
</script>

<template>
  <article ref="regionRoot" :data-region-id="region.id" class="region-block" :class="[`region-${region.type}`, focusDistanceClass, { focused, active, 'long-heading': longHeading, 'region-note-label': region.metadata?.noteLabel }]" tabindex="0" @click="emit('focus')" @keydown.enter.self.prevent="emit('focus')" @keydown.space.self.prevent="emit('focus')">
      <div v-if="region.type === 'mermaid'" class="region-content" @click.stop="emit('openViewer')">
      <MermaidBlock :code="String(region.metadata?.code ?? region.textContent)" :theme-key="themeKey" />
      <button class="inline-view-action region-copy-image" type="button" @click.stop="emit('copy-image')">复制为图片</button>
    </div>
    <div v-else-if="region.type === 'image'" class="region-content image-region" @click.stop="emit('openViewer')">
      <MarkdownContent :html="highlighted" preview-images @open-image="emit('openViewer')" />
    </div>
    <div v-else-if="region.type === 'video'" class="region-content video-region" @click.stop v-html="renderedHtml" />
    <div v-else-if="comparisonLayout" class="region-content">
      <component :is="region.type === 'blockquote' ? 'blockquote' : 'div'" class="reader-comparison-layout">
        <div class="reader-comparison-column"><strong>{{ comparisonLayout.left.title }}</strong><span v-for="row in comparisonLayout.left.rows" :key="row">{{ row }}</span></div>
        <span class="reader-comparison-operator" aria-hidden="true">+</span>
        <div class="reader-comparison-column"><strong>{{ comparisonLayout.right.title }}</strong><span v-for="row in comparisonLayout.right.rows" :key="row">{{ row }}</span></div>
      </component>
    </div>
      <div v-else-if="region.type === 'code' && asciiTree" class="region-content auto-tree-region" @click.stop>
      <TreeDiagram :node="asciiTree" root directory :copy-text="region.textContent" :expand-request="treeExpansionRequest" @open-link="emit('open-link', $event)" />
    </div>
    <div v-else-if="region.type === 'code' && asciiDiagramCode" class="region-content auto-diagram-region" @click.stop="emit('openViewer')">
      <MermaidBlock :code="asciiDiagramCode" :theme-key="themeKey" native-labels />
    </div>
      <div v-else class="region-content" @click="handleContentClick">
      <div v-if="region.type === 'code'" class="code-frame" :class="{ 'is-diagram': isDiagramLike }" :data-language="isDiagramLike ? 'diagram' : codeLanguage">
        <div class="code-toolbar" @click.stop>
          <span class="code-language"><AppIcon name="code" :size="14" /><b>{{ codeLanguage }}</b><small>{{ codeLineCount }} 行</small></span>
          <span class="code-toolbar-actions">
            <CodeFoldButton :expanded="!codeFolded" @toggle="toggleCodeFold" />
            <button class="code-view" type="button" @click.stop="emit('openViewer')"><AppIcon name="external" :size="14" />独立查看</button>
            <button class="code-copy" type="button" @click="copyCode"><AppIcon :name="copied ? 'check' : 'copy'" :size="14" />{{ copied ? '已复制' : '复制全部' }}</button>
            <button class="code-copy" type="button" :disabled="!activeCodeLine" @click="copyActiveCodeLine">复制当前行</button>
            <button class="code-copy" type="button" :disabled="!selectedCodeText" @click="copySelectedCode">复制选中</button>
            <button class="code-copy code-wrap-toggle" type="button" :class="{ active: wrapped }" @click="wrapped = !wrapped">{{ wrapped ? '横向滚动' : '软换行' }}</button>
          </span>
        </div>
        <div v-if="!codeFolded" class="code-body" :class="{ 'is-wrapped': wrapped }" @click.stop="selectCodeLine" @mouseup.stop="captureCodeSelection" v-html="highlighted" />
      </div>
      <div v-else-if="region.type === 'table'" class="table-region">
        <div class="table-region-toolbar">
          <span><AppIcon name="table" :size="15" /> 数据表</span>
          <button class="code-view" type="button" @click.stop="emit('openViewer')"><AppIcon name="external" :size="14" />独立查看</button>
        </div>
        <MarkdownContent :html="renderedHtml" preview-images @open-image="openInlineImage" />
      </div>
      <MarkdownContent v-else :html="renderedHtml" :ai-previews="aiPreviews" preview-images @open-image="openInlineImage" @search-term="emit('search-term', $event)" />
      <div v-if="region.type === 'math'" class="math-copy-actions">
        <button class="inline-view-action" type="button" title="复制标准 MathML" @click.stop="copyMathMl">{{ copied ? '已复制 MathML' : '复制 MathML' }}</button>
        <button class="inline-view-action" type="button" @click.stop="emit('copy-image')">复制为图片</button>
      </div>
    </div>
    <ReaderInk v-if="regionAnnotations.some(a => a.ink)" :items="regionAnnotations" :dark="themeMode === 'dark'" />
  </article>
</template>
