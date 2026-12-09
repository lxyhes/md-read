<script setup lang="ts">
import { computed } from 'vue'
import type { HeadingItem } from '../types'
import AppIcon from './AppIcon.vue'
import Input from './AppInput.vue'

const props = defineProps<{
  headings: readonly HeadingItem[]
  activeHeadingId?: string | null
  label: string
}>()
const emit = defineEmits<{ jump: [regionId: string] }>()
const outlineQuery = defineModel<string>('query', { default: '' })
const collapsedOutlineHeadingIds = defineModel<Set<string>>('collapsedIds', { default: () => new Set() })

const outlineTreeRows = computed(() => {
  const headings = props.headings
  const parents: HeadingItem[] = []
  return headings.map((heading, index) => {
    while (parents.length && parents[parents.length - 1].depth >= heading.depth) parents.pop()
    const level = parents.length
    const parentId = parents[level - 1]?.id ?? null
    parents.push(heading)
    return {
      heading,
      level,
      parentId,
      hasChildren: headings[index + 1]?.depth > heading.depth,
    }
  })
})
const outlineCharacterColors = ['#74bfad', '#e6a7b0', '#edb77b', '#a4bd80', '#b2a0de', '#ce9c85', '#8eb8e8', '#e3cb78', '#86c6ce']
const outlineCharacterShapeCount = 12
const outlineCharacterFaceCount = 5
const outlineChapterCharacters = computed(() => {
  const rows = outlineTreeRows.value
  const roots = rows.filter(row => row.level === 0)
  const sections = roots.length === 1 && roots[0].heading.depth === 1 && roots[0].hasChildren
    ? rows.filter(row => row.level === 1)
    : roots
  return new Map(sections.map((row, index) => {
    const shape = index % outlineCharacterShapeCount
    const group = Math.floor(index / outlineCharacterShapeCount)
    const colorIndex = (shape * 2 + group) % outlineCharacterColors.length
    const face = (shape * 2 + colorIndex * 2 + Math.floor(group / outlineCharacterColors.length)) % outlineCharacterFaceCount
    return [row.heading.id, { shape, color: outlineCharacterColors[colorIndex], face }]
  }))
})
const outlineChapterByHeading = computed(() => {
  const chapters = new Map<string, string>()
  for (const { heading, parentId } of outlineTreeRows.value) {
    const chapterId = outlineChapterCharacters.value.has(heading.id) ? heading.id : chapters.get(parentId ?? '')
    if (chapterId) chapters.set(heading.id, chapterId)
  }
  return chapters
})
const activeOutlineChapterId = computed(() => outlineChapterByHeading.value.get(props.activeHeadingId ?? ''))
const outlineRows = computed(() => {
  const needle = outlineQuery.value.trim().toLowerCase()
  const rows = outlineTreeRows.value.map(row => ({
    ...row,
    character: outlineChapterCharacters.value.get(row.heading.id),
    insideChapter: outlineChapterByHeading.value.has(row.heading.id) && !outlineChapterCharacters.value.has(row.heading.id),
    collapsed: collapsedOutlineHeadingIds.value.has(row.heading.id),
  }))
  if (needle) return rows.filter(({ heading }) => heading.text.toLowerCase().includes(needle)).map((row) => ({ ...row, collapsed: false }))

  const visibleRows: typeof rows = []
  let collapsedDepth = Infinity
  for (const row of rows) {
    if (row.heading.depth > collapsedDepth) continue
    visibleRows.push(row)
    collapsedDepth = row.collapsed && row.hasChildren ? row.heading.depth : Infinity
  }
  return visibleRows
})

function toggleOutlineHeading(headingId: string) {
  const next = new Set(collapsedOutlineHeadingIds.value)
  if (next.has(headingId)) next.delete(headingId)
  else next.add(headingId)
  collapsedOutlineHeadingIds.value = next
}

function setOutlineExpansion(expanded: boolean) {
  const parentIds = expanded ? [] : outlineTreeRows.value.filter(row => row.hasChildren).map(row => row.heading.id)
  collapsedOutlineHeadingIds.value = new Set(parentIds)
}
</script>

<template>
  <div class="outline-view">
    <div class="outline-toolbar">
      <Input v-model="outlineQuery" class="outline-search" allow-clear placeholder="筛选…" :input-attrs="{ 'aria-label': '筛选章节' }"><template #prefix><AppIcon name="search" :size="13" /></template></Input>
      <div v-if="headings.length" class="outline-actions" role="group" aria-label="大纲展开控制">
        <button type="button" aria-label="展开全部章节" title="展开全部章节" @click="setOutlineExpansion(true)">
          <span class="outline-batch-mark" aria-hidden="true"><AppIcon name="chevron-down" :size="9" /><AppIcon name="chevron-down" :size="9" /></span>
        </button>
        <button type="button" aria-label="折叠全部章节" title="折叠全部章节" @click="setOutlineExpansion(false)">
          <span class="outline-batch-mark" aria-hidden="true"><AppIcon name="chevron-up" :size="9" /><AppIcon name="chevron-up" :size="9" /></span>
        </button>
      </div>
    </div>
    <nav v-if="headings.length" class="outline-list" :aria-label="label">
      <div v-for="row in outlineRows" :key="row.heading.id" class="outline-row"
        :class="{ 'outline-root': row.level === 0, 'outline-subchapter': row.insideChapter, active: activeHeadingId === row.heading.id }" :style="{ '--outline-level': row.level }">
        <button v-if="row.hasChildren" class="outline-toggle" type="button" :aria-expanded="!row.collapsed" :aria-label="`${row.collapsed ? '展开' : '折叠'} ${row.heading.text}`" @click="toggleOutlineHeading(row.heading.id)">
          <span class="outline-toggle-mark" aria-hidden="true" />
        </button>
        <span v-else class="outline-toggle-spacer" aria-hidden="true" />
        <button class="outline-heading-button" :data-outline-id="row.heading.id" type="button"
          :class="{ active: activeHeadingId === row.heading.id, 'has-character': row.character !== undefined, 'active-chapter': activeOutlineChapterId === row.heading.id }"
          :aria-current="activeHeadingId === row.heading.id ? 'location' : undefined" @click="emit('jump', row.heading.regionId)">
          <span v-if="row.character" class="outline-character" :data-shape="row.character.shape" :data-face="row.character.face"
            :style="{ '--character-hue': row.character.color }" aria-hidden="true" />
          <span class="outline-heading-label">{{ row.heading.text }}</span>
        </button>
      </div>
      <p v-if="!outlineRows.length" class="outline-empty">没有匹配的章节</p>
    </nav>
    <p v-else class="outline-empty">这篇文档还没有标题。</p>
  </div>
</template>
