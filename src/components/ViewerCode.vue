<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { ReaderRegion, ThemeManifest } from '../types'
import { normalizeCodeLanguage } from '../codeLanguages'
import { formatJson } from '../formatJson'
import AppIcon from './AppIcon.vue'
import CodeFoldButton from './CodeFoldButton.vue'
import { canHighlightCode, codeLineAtPoint, plainCodeHtml } from '../codeDisplay'

const props = defineProps<{ region: ReaderRegion; themeMode?: ThemeManifest['mode'] }>()
const emit = defineEmits<{ copied: [] }>()
const language = computed(() => String(props.region.metadata?.language ?? 'text'))
const formattedJson = computed(() => normalizeCodeLanguage(language.value) === 'json' ? formatJson(props.region.textContent) : null)
const showFormatted = ref(false)
const code = computed(() => (showFormatted.value ? formattedJson.value : null) ?? props.region.textContent)

const highlighted = ref(props.region.html)
const copied = ref(false)
const wrapped = ref(true)
const folded = ref(false)
const selectedCodeText = ref('')
const activeCodeLine = ref('')
let copyTimer: number | null = null

const lineCount = computed(() => code.value.split(/\r?\n/).length)

watch(() => props.region, () => { showFormatted.value = false })
watch([code, language, () => props.themeMode, folded], async ([source, lang, mode, collapsed], _, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  selectedCodeText.value = ''
  activeCodeLine.value = ''
  if (collapsed) return
  if (!canHighlightCode(source)) {
    highlighted.value = plainCodeHtml(source)
    return
  }
  const { highlightCode } = await import('../highlight')
  const html = await highlightCode(source, lang, mode)
  if (!stale) highlighted.value = html
}, { immediate: true })

onUnmounted(() => {
  if (copyTimer !== null) window.clearTimeout(copyTimer)
})

function selectCodeLine(event: MouseEvent) {
  activeCodeLine.value = codeLineAtPoint(event)
}
function captureCodeSelection(event: MouseEvent) {
  const body = event.currentTarget as HTMLElement
  const selection = window.getSelection()
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null
  selectedCodeText.value = selection && range && body.contains(range.commonAncestorContainer) ? selection.toString().trim() : ''
}
async function copyText(text: string) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    emit('copied')
    if (copyTimer !== null) window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => { copied.value = false }, 1400)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <div class="code-viewer code-frame standalone-code-frame" :data-language="language">
    <div class="code-viewer-toolbar code-toolbar" @click.stop>
      <span class="code-language">
        <AppIcon name="code" :size="14" />
        <b>{{ language }}</b>
        <small>{{ lineCount }} 行</small>
      </span>
      <span class="code-toolbar-actions">
        <CodeFoldButton :expanded="!folded" @toggle="folded = !folded" />
        <button v-if="formattedJson !== null && formattedJson !== region.textContent" class="code-copy" type="button" @click="showFormatted = !showFormatted">{{ showFormatted ? '查看原文' : '格式化显示' }}</button>
        <button class="code-copy" type="button" @click="copyText(code)"><AppIcon :name="copied ? 'check' : 'copy'" :size="14" />{{ copied ? '已复制' : '复制全部' }}</button>
        <button class="code-copy" type="button" :disabled="!activeCodeLine" @click="copyText(activeCodeLine)">复制当前行</button>
        <button class="code-copy" type="button" :disabled="!selectedCodeText" @click="copyText(selectedCodeText)">复制选中</button>
        <button class="code-copy code-wrap-toggle" type="button" :class="{ active: wrapped }" @click="wrapped = !wrapped">{{ wrapped ? '横向滚动' : '软换行' }}</button>
      </span>
    </div>
    <div v-if="!folded" class="code-viewer-content code-body" :class="{ 'is-wrapped': wrapped }" @click.stop="selectCodeLine" @mouseup.stop="captureCodeSelection" v-html="highlighted" />
  </div>
</template>
