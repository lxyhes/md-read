<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import ResizeHandle from './ResizeHandle.vue'

defineProps<{ columns?: 1 | 2 }>()
const emit = defineEmits<{ 'resize-content': [width: number] }>()
const panel = ref<HTMLElement | null>(null)
const grid = ref<HTMLElement | null>(null)
let gridObserver: ResizeObserver | undefined
const widthKey = 'moyue:web-preview-width-percent'
const defaultWidth = 46
const minWidth = 30
const maxWidth = 75
const clampWidth = (width: number) => Math.min(maxWidth, Math.max(minWidth, width))
const savedWidth = Number(localStorage.getItem(widthKey) ?? defaultWidth)
const width = ref(Number.isFinite(savedWidth) ? clampWidth(savedWidth) : defaultWidth)

function saveWidth() {
  localStorage.setItem(widthKey, String(width.value))
}

function previewResizeTrack() {
  return { width: panel.value?.parentElement?.clientWidth ?? 0 }
}

onMounted(() => {
  gridObserver = new ResizeObserver(([entry]) => emit('resize-content', entry.contentRect.width))
  if (grid.value) gridObserver.observe(grid.value)
})

onUnmounted(() => {
  gridObserver?.disconnect()
})
</script>

<template>
  <aside ref="panel" class="web-preview-dock" :style="{ flexBasis: `${width}%` }" aria-label="网页预览区">
    <ResizeHandle class="web-preview-divider" :value="width" :min="minWidth" :max="maxWidth" :reset-value="defaultWidth"
      reverse :track="previewResizeTrack" aria-label="调整网页预览宽度" :aria-valuetext="`${Math.round(width)}%`"
      title="左右拖动调整宽度，双击恢复默认" @resize="width = $event" @commit="saveWidth" />
    <slot name="toolbar" />
    <div ref="grid" class="web-preview-grid" :class="{ 'is-split': columns === 2 }"><slot /></div>
  </aside>
</template>

<style scoped>
.web-preview-dock { position: relative; display: flex; flex-direction: column; flex: 0 0 46%; box-sizing: border-box; min-width: 0; height: 100%; padding-left: 8px; }
.web-preview-grid { display: grid; flex: 1; min-height: 0; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 1px; background: var(--border); }
.web-preview-grid.is-split { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.web-preview-divider { position: absolute; inset: 0 auto 0 0; width: 8px; cursor: col-resize; touch-action: none; user-select: none; }
.web-preview-divider::after { content: ''; position: absolute; inset: 0 auto 0 0; width: 1px; background: var(--border); }
.web-preview-divider:is(:hover, :focus-visible, .is-dragging)::after { width: 3px; background: var(--accent); }
</style>
