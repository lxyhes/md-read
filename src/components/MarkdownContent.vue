<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { pinTableHeader } from './pinTableHeader'
import type { AiWebModel } from '../aiWebModels'
import { renderMarkdownFragment } from '../markdown/fragment'
import type { MarkdownUrlResolver } from '../markdown/shared'
import type { ReaderRegion, ThemeManifest } from '../types'
import AiWebMenu from './AiWebMenu.vue'
import CodeFoldButton from './CodeFoldButton.vue'
import { canHighlightCode, isLongCodeBlock } from '../codeDisplay'

defineOptions({ inheritAttrs: false })

const props = defineProps<{ html?: string; source?: string; resolveUrl?: MarkdownUrlResolver; previewImages?: boolean; codeRegion?: ReaderRegion; themeMode?: ThemeManifest['mode']; aiPreviews?: readonly { id: AiWebModel['id'] }[] }>()
const emit = defineEmits<{ 'open-image': [image: HTMLImageElement]; 'search-term': [request: { term: string; model: AiWebModel }] }>()
const root = ref<HTMLElement | null>(null)
const searchTerms = shallowRef<{ term: string; anchor: HTMLElement }[]>([])
const highlighted = ref<string>()
const collapsibleCode = computed(() => Boolean(props.codeRegion && isLongCodeBlock(props.codeRegion.textContent)))
const codeFolded = ref(collapsibleCode.value)
const content = computed(() => props.source === undefined
  ? highlighted.value ?? props.html ?? ''
  : renderMarkdownFragment(props.source, props.resolveUrl))

watch([() => props.codeRegion?.id, collapsibleCode], () => { codeFolded.value = collapsibleCode.value })
watch(() => [props.codeRegion, props.themeMode, codeFolded.value] as const, async ([region, mode, folded], _, onCleanup) => {
  highlighted.value = undefined
  if (!region || folded || !canHighlightCode(region.textContent)) return
  let current = true
  onCleanup(() => { current = false })
  const { highlightCode } = await import('../highlight')
  const html = await highlightCode(region.textContent, String(region.metadata?.language ?? 'text'), mode)
  if (current) highlighted.value = html
}, { immediate: true })

watch([root, content], ([element, html], _, onCleanup) => {
  if (!element || !html.includes('<table')) return
  const viewport = element.closest('.editor-preview-scroll, .mindmap-matrix-detail-scroll, .reader-viewport, .tree-summary-scroll')
  // The tree popover scrolls in both directions and supports native sticky.
  if (!viewport || viewport.matches('.tree-summary-scroll')) return
  const cleanups = Array.from(element.querySelectorAll('table'), table => pinTableHeader(table, viewport))
  onCleanup(() => cleanups.forEach(dispose => dispose?.()))
}, { flush: 'post' })

watch([root, content], ([element]) => {
  if (!props.previewImages || !element) return
  // Keep text content and link targets intact when styling course timestamps.
  for (const heading of element.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const tail = heading.querySelector('.heading-text')?.lastChild ?? heading.lastChild
    if (!(tail instanceof Text)) continue
    const match = /(?:^|\s)((?:\d{1,2}:)?\d{1,2}:[0-5]\d)\s*$/.exec(tail.data)
    if (!match || !tail.data.slice(0, match.index).trim()) continue
    const stamp = document.createElement('span')
    stamp.className = 'notebook-time'
    const time = tail.splitText(match.index + match[0].indexOf(match[1]))
    time.replaceWith(stamp)
    stamp.append(time)
  }
  for (const image of element.querySelectorAll<HTMLImageElement>('img[src]:not([src=""])')) {
    if (image.closest('a, button')) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'markdown-image-preview'
    button.setAttribute('aria-label', image.alt ? `放大查看 ${image.alt}` : '放大查看图片')
    button.title = '点击放大图片'
    image.replaceWith(button)
    button.append(image)
    const item = button.closest('li') ?? button.closest('.reading-fragment > p')
    if (item && !item.textContent?.trim() && item.querySelectorAll('img').length === 1
      && !item.querySelector('ul,ol,input,video')) item.classList.add('reading-photo')

    const measure = () => {
      if (!image.naturalWidth) return
      button.dataset.orientation = image.naturalHeight > image.naturalWidth ? 'portrait' : 'landscape'
    }
    if (image.complete) measure()
    else image.addEventListener('load', measure, { once: true })
  }
}, { flush: 'post' })

watch([root, content], ([element]) => {
  if (!element || !props.aiPreviews) return
  searchTerms.value = Array.from(element.querySelectorAll('button.wechat-search-term'), (button) => {
    const anchor = document.createElement('span')
    button.replaceWith(anchor)
    return { term: button.textContent ?? '', anchor }
  })
}, { flush: 'post' })

function openImage(event: MouseEvent) {
  if (!props.previewImages || !(event.target instanceof Element)) return
  const image = event.target instanceof HTMLImageElement
    ? event.target
    : event.target.closest('.markdown-image-preview')?.querySelector('img')
  if (!image?.getAttribute('src')?.trim()) return
  event.preventDefault()
  event.stopPropagation()
  emit('open-image', image)
}
</script>

<template>
  <div v-if="collapsibleCode" v-bind="$attrs" class="preview-code-disclosure">
    <div class="code-toolbar">
      <span class="code-language"><b>{{ codeRegion?.metadata?.language ?? 'text' }}</b></span>
      <CodeFoldButton :expanded="!codeFolded" @toggle="codeFolded = !codeFolded" />
    </div>
    <div v-if="!codeFolded" ref="root" v-html="content" />
  </div>
  <div v-else ref="root" class="reading-fragment" v-bind="$attrs" v-html="content" @click="openImage" />
  <template v-if="aiPreviews">
    <Teleport v-for="({ term, anchor }, index) in searchTerms" :key="index" :to="anchor">
      <AiWebMenu :previews="aiPreviews" :search-term="term" @select="emit('search-term', { term, model: $event })" />
    </Teleport>
  </template>
</template>

<style scoped>
.preview-code-disclosure { margin-block: 12px; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
.preview-code-disclosure .code-toolbar { justify-content: space-between; }
.preview-code-disclosure :deep(pre) { margin: 0; border: 0; border-radius: 0; }
</style>
