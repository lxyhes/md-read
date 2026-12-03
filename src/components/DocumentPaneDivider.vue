<script setup lang="ts">
import { shallowRef } from 'vue'

const leftWidth = defineModel<number>({ required: true })
const minWidth = 30
const maxWidth = 70
const clampWidth = (width: number) => Math.min(maxWidth, Math.max(minWidth, width))
const drag = shallowRef<{ pointerId: number; x: number; width: number; availableWidth: number }>()

function startResize(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  const availableWidth = (handle.parentElement?.clientWidth ?? 0) - handle.offsetWidth
  if (event.button !== 0 || !event.isPrimary || drag.value || availableWidth <= 0) return
  event.preventDefault()
  handle.focus({ preventScroll: true })
  handle.setPointerCapture(event.pointerId)
  drag.value = { pointerId: event.pointerId, x: event.clientX, width: leftWidth.value, availableWidth }
}

function resize(event: PointerEvent) {
  const start = drag.value
  if (start?.pointerId !== event.pointerId) return
  leftWidth.value = clampWidth(start.width + (event.clientX - start.x) * 100 / start.availableWidth)
}

function stopResize(event: PointerEvent) {
  if (drag.value?.pointerId === event.pointerId) drag.value = undefined
}

function resizeWithKeyboard(event: KeyboardEvent) {
  switch (event.key) {
    case 'ArrowLeft': leftWidth.value = clampWidth(leftWidth.value - 2); break
    case 'ArrowRight': leftWidth.value = clampWidth(leftWidth.value + 2); break
    case 'Home': leftWidth.value = minWidth; break
    case 'End': leftWidth.value = maxWidth; break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div class="document-pane-divider" :class="{ 'is-dragging': drag }" role="separator" tabindex="0"
    aria-orientation="vertical" aria-label="调整左右文档宽度"
    :aria-valuemin="minWidth" :aria-valuemax="maxWidth" :aria-valuenow="Math.round(leftWidth)"
    :aria-valuetext="`左栏 ${Math.round(leftWidth)}%`" title="左右拖动调整宽度，双击恢复等宽"
    @pointerdown="startResize" @pointermove="resize" @pointerup="stopResize"
    @pointercancel="stopResize" @lostpointercapture="stopResize"
    @dblclick="leftWidth = 50" @keydown="resizeWithKeyboard"
  />
</template>

<style scoped>
.document-pane-divider { position: relative; order: -1; cursor: col-resize; touch-action: none; user-select: none; }
.document-pane-divider::after { position: absolute; inset: 0 calc(50% - .5px); background: var(--border); content: ''; }
.document-pane-divider:is(:hover, :focus-visible, .is-dragging)::after { inset-inline: calc(50% - 1.5px); background: var(--accent); }
.document-pane-divider:focus-visible { outline: 0; }
</style>
