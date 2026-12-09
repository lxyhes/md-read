<script setup lang="ts">
import ResizeHandle from './ResizeHandle.vue'

const leftWidth = defineModel<number>({ required: true })
</script>

<template>
  <ResizeHandle class="document-pane-divider" :value="leftWidth" :min="30" :max="70" :reset-value="50"
    aria-label="调整左右文档宽度" :aria-valuetext="`左栏 ${Math.round(leftWidth)}%`"
    title="左右拖动调整宽度，双击恢复等宽" @resize="leftWidth = $event" />
</template>

<style scoped>
.document-pane-divider { position: relative; order: -1; cursor: col-resize; touch-action: none; user-select: none; }
.document-pane-divider::after { position: absolute; inset: 0 calc(50% - .5px); background: var(--border); content: ''; }
.document-pane-divider:is(:hover, :focus-visible, .is-dragging)::after { inset-inline: calc(50% - 1.5px); background: var(--accent); }
.document-pane-divider:focus-visible { outline: 0; }
</style>
