<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import ContentSkeleton from './ContentSkeleton.vue'

export interface FileSystemTreeNode {
  path: string
  name: string
  isDirectory: boolean
  documentId?: string
  size?: number
  createdAt?: number
  modifiedAt?: number
  expanded: boolean
  loading: boolean
  children: FileSystemTreeNode[] | null
  error?: string
}

const props = withDefaults(defineProps<{
  node: FileSystemTreeNode
  depth?: number
  selectedPath?: string
  dropPath?: string
}>(), {
  depth: 0,
  selectedPath: '',
})
const emit = defineEmits<{
  toggle: [node: FileSystemTreeNode]
  open: [node: FileSystemTreeNode]
  contextmenu: [event: MouseEvent, node: FileSystemTreeNode]
}>()
const selectedRow = ref<HTMLButtonElement | null>(null)

function pathKey(path: string) {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

const selected = computed(() => pathKey(props.node.path) === pathKey(props.selectedPath))

function selectNode() {
  if (props.node.isDirectory) emit('toggle', props.node)
  else emit('open', props.node)
}

function openContextMenu(event: MouseEvent) {
  event.preventDefault()
  emit('contextmenu', event, props.node)
}

function onKeydown(event: KeyboardEvent) {
  const rows = [...document.querySelectorAll<HTMLButtonElement>('.filesystem-tree-row')]
  const current = event.currentTarget as HTMLButtonElement
  const index = rows.indexOf(current)
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
    return
  }
  if (event.key === 'ArrowRight' && props.node.isDirectory && !props.node.expanded) {
    event.preventDefault()
    emit('toggle', props.node)
    return
  }
  if (event.key === 'ArrowLeft' && props.node.isDirectory && props.node.expanded) {
    event.preventDefault()
    emit('toggle', props.node)
  }
}

function revealSelectedRow() {
  if (!selected.value) return
  void nextTick(() => selectedRow.value?.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' }))
}

onMounted(revealSelectedRow)
watch(() => props.selectedPath, revealSelectedRow)
watch(() => props.node.expanded, revealSelectedRow)
</script>

<template>
  <div class="filesystem-tree-node">
    <button
      type="button"
      class="filesystem-tree-row"
      ref="selectedRow"
      :class="{ directory: node.isDirectory, expanded: node.expanded, selected, 'drop-target': node.path === dropPath }"
      :data-filesystem-path="node.path"
      :style="{ paddingLeft: `${4 + depth * 14}px` }"
      :title="node.path"
      :aria-current="!node.isDirectory && selected ? 'page' : undefined"
      :aria-expanded="node.isDirectory ? node.expanded || node.loading : undefined"
      :aria-label="node.isDirectory ? `${node.loading ? '正在读取' : node.expanded ? '收起' : '展开'} ${node.name}` : `打开 ${node.name}`"
      @click="selectNode"
      @contextmenu="openContextMenu"
      @keydown="onKeydown"
    >
      <span v-if="selected" class="row-selection" aria-hidden="true" />
      <span class="filesystem-tree-chevron"><AppIcon v-if="node.isDirectory" :name="node.expanded || node.loading ? 'chevron-down' : 'chevron-right'" :size="11" /></span>
      <AppIcon :name="node.isDirectory ? (node.expanded ? 'folder-open' : 'folder') : 'file'" :size="13" />
      <span class="filesystem-tree-name">{{ node.name }}</span>
    </button>
    <div v-if="node.expanded && node.error" class="filesystem-tree-error" :style="{ paddingLeft: `${34 + depth * 14}px` }">{{ node.error }}</div>
    <ContentSkeleton v-if="node.loading" :label="`正在读取 ${node.name}`" layout="compact" :rows="3" :style="{ paddingLeft: `${34 + depth * 14}px` }" />
    <div v-else-if="node.expanded && node.children?.length" class="filesystem-tree-children">
      <FileSystemTree v-for="child in node.children" :key="child.path" :node="child" :depth="depth + 1" :selected-path="selectedPath" :drop-path="dropPath" @toggle="emit('toggle', $event)" @open="emit('open', $event)" @contextmenu="(event, item) => emit('contextmenu', event, item)" />
    </div>
    <div v-else-if="node.isDirectory && node.expanded && !node.error" class="filesystem-tree-empty" :style="{ paddingLeft: `${34 + depth * 14}px` }">空目录</div>
  </div>
</template>
