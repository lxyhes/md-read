<script setup lang="ts">
import { computed } from 'vue'
import type { HeadingItem, ReaderDocument } from '../types'
import AppIcon from './AppIcon.vue'

const props = withDefaults(defineProps<{ document: ReaderDocument | null; cursor: number; open?: boolean }>(), { open: true })
const emit = defineEmits<{ jump: [heading: HeadingItem]; toggle: [open: boolean] }>()
const headings = computed(() => props.document?.headings ?? [])
const headingKeys = computed(() => {
  const occurrences = new Map<string, number>()
  const documentId = props.document?.id ?? ''
  return headings.value.map(heading => {
    const label = `${heading.depth}:${heading.text}`
    const occurrence = occurrences.get(label) ?? 0
    occurrences.set(label, occurrence + 1)
    // Source offsets move after edits, but the same visible heading can keep its button.
    return `${documentId}:${occurrence}:${label}`
  })
})
const minDepth = computed(() => Math.min(6, ...headings.value.map(heading => heading.depth)))
const headingPositions = computed(() => {
  const positions = new Map(props.document?.regions.map(region => [region.id, region.sourceStart]))
  return headings.value.map(heading => ({ id: heading.id, position: positions.get(heading.regionId) }))
})
const activeId = computed(() => {
  let active = headings.value[0]?.id
  for (const { id, position } of headingPositions.value) {
    if (position !== undefined && position <= props.cursor) active = id
  }
  return active
})
</script>

<template>
  <details class="editor-draft-outline" :open="props.open" @toggle="emit('toggle', ($event.currentTarget as HTMLDetailsElement).open)">
    <summary><AppIcon name="reader" :size="14" /><span>大纲</span><small>{{ headings.length }} 个章节 · 当前草稿</small><AppIcon name="chevron-down" :size="13" /></summary>
    <nav v-if="headings.length" aria-label="编辑中的文档大纲">
      <button v-for="(heading, index) in headings" :key="headingKeys[index]" type="button" :style="{ paddingInlineStart: `${12 + (heading.depth - minDepth) * 12}px` }" :aria-current="activeId === heading.id ? 'location' : undefined" @click="emit('jump', heading)">{{ heading.text }}</button>
    </nav>
    <p v-else>添加 Markdown 标题后，章节会显示在这里。</p>
  </details>
</template>

<style scoped>
.editor-draft-outline { position: relative; min-width: 0; height: 100%; min-height: 0; overflow: hidden; border-right: 1px solid var(--border); padding-right: 10px; }
.editor-draft-outline[open] { display: block; }
summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 56px; padding: 6px 0; color: var(--ink); font: 12px/1.5 var(--ui-font); cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary small { order: 1; flex-basis: 100%; color: var(--muted); font-size: 11px; }
summary > .app-icon:last-child { margin-left: auto; transform: rotate(-90deg); }
[open] summary > .app-icon:last-child { transform: none; }
nav { position: absolute; inset: 56px 0 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding-bottom: 6px; scrollbar-gutter: stable; scrollbar-width: thin; }
.editor-draft-outline:not([open]) { padding: 0; }
.editor-draft-outline:not([open]) { display: none; }
.editor-draft-outline:not([open]) summary { flex-direction: column; padding: 8px 0; }
.editor-draft-outline:not([open]) summary small { display: none; }
button { flex: 0 0 auto; padding: 6px 12px; border-radius: 4px; background: transparent; color: var(--muted); font: 12px/1.5 var(--ui-font); text-align: left; overflow-wrap: anywhere; }
button:hover, button[aria-current="location"] { color: var(--accent); background: color-mix(in srgb, var(--accent) 9%, transparent); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
p { margin: 0; padding: 0 0 10px; color: var(--muted); font: 12px/1.5 var(--ui-font); }
</style>
