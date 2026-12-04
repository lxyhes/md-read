<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { AsciiTreeNode } from '../asciiDiagram'
import type { MarkdownUrlResolver } from '../markdown/shared'
import { writeTextToClipboard } from '../nativeClipboard'
import AppIcon from './AppIcon.vue'
import MarkdownContent from './MarkdownContent.vue'
import MindmapConnections from './MindmapConnections.vue'
import TextSelectionSurface from './TextSelectionSurface.vue'

type BranchExpansion = { open: boolean }
type MindmapNavigation = {
  selected: string
  focused: string
  expanded: ReadonlySet<string>
  setExpanded: (path: string, open: boolean, all: boolean) => void
}
const props = defineProps<{ node: AsciiTreeNode; root?: boolean; depth?: number; compact?: boolean; directory?: boolean; horizontal?: boolean; balanced?: boolean; resolveUrl?: MarkdownUrlResolver; expandRequest?: BranchExpansion; nodePath?: string; navigation?: MindmapNavigation; copyText?: string }>()
const emit = defineEmits<{ 'open-link': [url: string]; 'open-image': [image: HTMLImageElement]; 'select-node': [path: string]; 'jump-to-source': [regionId: string] }>()
const branchDepth = props.depth ?? 0
const localExpanded = ref(props.expandRequest?.open ?? Boolean(props.root || (!props.horizontal && !props.compact && branchDepth <= 1)))
const expanded = computed(() => props.nodePath && props.navigation
  ? props.navigation.expanded.has(props.nodePath)
  : localExpanded.value)
const expandRequest = ref(props.expandRequest)
const branchDetails = ref<HTMLDetailsElement | null>(null)
const selected = computed(() => Boolean(props.nodePath && props.navigation?.selected === props.nodePath))
const outsideFocus = computed(() => {
  const path = props.nodePath
  const focused = props.navigation?.focused
  if (!path || !focused || path === focused || focused.startsWith(path + '.') || path.startsWith(focused + '.')) return false
  const parentPath = path.slice(0, path.lastIndexOf('.'))
  return focused.startsWith(parentPath + '.')
})
const childPath = (index: number) => props.nodePath ? `${props.nodePath}.${index}` : undefined
const rootIntro = computed(() => {
  const first = props.node.children[0]
  return props.root && props.horizontal && first?.detail && !first.children.length && first.label.startsWith('导读：')
    ? first
    : undefined
})
const firstBranch = computed(() => rootIntro.value ? 1 : 0)
const rootBranches = computed(() => rootIntro.value ? props.node.children.slice(1) : props.node.children)
const selectedChild = computed(() => {
  const path = props.nodePath
  const target = props.navigation?.selected
  if (path && target?.startsWith(path + '.')) return Number(target.slice(path.length + 1).split('.')[0])
})
const rootBranchGroups = computed(() => {
  const right: { node: AsciiTreeNode; index: number }[] = []
  const left: typeof right = []
  rootBranches.value.forEach((node, position) => {
    const side = props.balanced && position % 2 ? left : right
    side.push({ node, index: position + firstBranch.value })
  })
  return [{ side: 'right', branches: right }, { side: 'left', branches: left }]
    .filter(group => group.branches.length)
    .map(group => ({ ...group, nodes: group.branches.map(branch => branch.node) }))
})
const selectNode = () => { if (props.nodePath) emit('select-node', props.nodePath) }
const canExpandAll = computed(() => !props.directory && (props.horizontal || props.compact)
  && props.node.children.some(child => child.children.length > 0))
function isSubtreeExpanded(node: AsciiTreeNode, path: string, open: ReadonlySet<string>): boolean {
  return !node.children.length || (open.has(path) && node.children.every((child, index) => isSubtreeExpanded(child, `${path}.${index}`, open)))
}
const bulkOpen = computed(() => props.nodePath && props.navigation
  ? canExpandAll.value && isSubtreeExpanded(props.node, props.nodePath, props.navigation.expanded)
  : expandRequest.value?.open === true)
const bulkAction = computed(() => bulkOpen.value ? '收起全部子节点' : '展开全部子节点')
const stepAction = computed(() => expanded.value ? '收起一层' : '展开一层')
function applyExpandRequest(request: BranchExpansion) {
  localExpanded.value = request.open
  expandRequest.value = request
  if (branchDetails.value) branchDetails.value.open = request.open
}
watch(() => props.expandRequest, request => {
  if (request) applyExpandRequest(request)
})
const horizontalChildren = ref<HTMLElement | null>(null)
const summaryOpen = ref(false)
const summaryId = useId()
const summaryTarget = ref<HTMLButtonElement | null>(null)
const summaryPopover = ref<HTMLElement | null>(null)
const summaryPopoverStyle = ref<Record<string, string>>({})
const isSummaryLeaf = computed(() => !props.directory && /^(?:内容|导读)：/.test(props.node.label))
const blockPreviewLabels: Partial<Record<NonNullable<AsciiTreeNode['blockPreview']>['type'], string>> = { code: '代码', math: '公式', table: '表格', image: '图片' }
const blockPreviewLabel = computed(() => props.node.blockPreview && blockPreviewLabels[props.node.blockPreview.type])
const codeExcerpt = computed(() => {
  const block = props.node.blockPreview
  if (block?.type !== 'code') return ''
  const excerpt = block.textContent.slice(0, 480).split('\n', 4).slice(0, 3).join('\n')
  return excerpt.length < block.textContent.length ? `${excerpt}\n…` : excerpt
})
const summaryText = (label: string) => label.replace(/^(?:内容|导读)：/, '')
const nodeLinkLabel = (label: string) => `打开章节链接：${label}`
const linkText = computed(() => props.node.href ? props.node.linkText || '↗' : '')
const linkStart = computed(() => linkText.value && linkText.value !== '↗' ? props.node.label.indexOf(linkText.value) : -1)
const nodeLabel = computed(() => linkStart.value >= 0
  ? `${props.node.label.slice(0, linkStart.value)}${props.node.label.slice(linkStart.value + linkText.value.length)}`.trim()
  : props.node.label)
const rootLabel = computed(() => {
  if (props.directory) return props.node.label
  const name = props.node.label.replace(/\.(?:md|markdown)$/i, '').trim()
  return name || props.node.label
})
const copyStatus = ref('')
watch(() => props.copyText, () => { copyStatus.value = '' })
async function copyDirectoryTree() {
  const text = props.copyText
  if (!text) return
  copyStatus.value = ''
  try {
    await writeTextToClipboard(text)
    if (text === props.copyText) copyStatus.value = '已复制'
  } catch {
    if (text === props.copyText) copyStatus.value = '复制失败'
  }
}
const toggleBranch = (event: MouseEvent) => {
  const restorePosition = captureNodePosition(event)
  const open = !expanded.value
  if (props.nodePath && props.navigation) props.navigation.setExpanded(props.nodePath, open, false)
  else {
    localExpanded.value = open
    if (!open) expandRequest.value = undefined
  }
  restorePosition?.()
}
const toggleAll = (event: MouseEvent) => {
  const restorePosition = captureNodePosition(event)
  const open = !bulkOpen.value
  if (props.nodePath && props.navigation) props.navigation.setExpanded(props.nodePath, open, true)
  else applyExpandRequest({ open })
  restorePosition?.()
}
const resetBulkOnNativeClose = () => {
  if (branchDetails.value && !branchDetails.value.open && bulkOpen.value) expandRequest.value = undefined
}
const captureNodePosition = (event: MouseEvent) => {
  const button = event.currentTarget
  if (!props.horizontal || !(button instanceof HTMLElement)) return
  const canvas = button.closest<HTMLElement>('.reader-mindmap-scroll, .reader-split-mindmap-scroll')
  if (!canvas) return
  const top = button.getBoundingClientRect().top
  return () => nextTick(() => {
    const shift = button.getBoundingClientRect().top - top
    if (Math.abs(shift) >= 1) canvas.scrollBy({ top: shift, behavior: 'instant' })
    if (canvas.classList.contains('reader-split-mindmap-scroll')) return

    const firstNode = horizontalChildren.value?.querySelector(':scope > li > :is(.tree-node-row, .tree-leaf-row)')
    if (!firstNode) return
    const bounds = canvas.getBoundingClientRect()
    const nodeBounds = firstNode.getBoundingClientRect()
    const offset = Math.min(nodeBounds.left - bounds.left, nodeBounds.right - bounds.right + 8)
    if (offset > 8) canvas.scrollLeft += offset
  })
}
const openLink = (event: MouseEvent) => {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null
  const url = link?.getAttribute('href')?.trim()
  if (!url) return
  event.preventDefault()
  event.stopPropagation()
  emit('open-link', url)
}
const toggleSummary = () => {
  selectNode()
  summaryOpen.value = !summaryOpen.value
}
const positionSummary = (event?: Event) => {
  const target = summaryTarget.value
  const panel = summaryPopover.value
  if (!target || !panel || (event?.type === 'scroll' && event.target instanceof Node && panel.contains(event.target))) return

  const targetRect = target.getBoundingClientRect()
  const viewportPadding = 16
  const preferredHeight = Math.max(0, Math.min(640, window.innerHeight * 0.72, window.innerHeight - viewportPadding * 2))
  const width = Math.min(560, window.innerWidth - viewportPadding * 2)
  const popoverHeight = Math.min(preferredHeight, panel.offsetHeight)

  // 节点在视口左半边就往左侧展开，右半边就往右侧展开；始终与节点保持间距，不遮挡节点。
  const gap = 10
  const maxLeft = window.innerWidth - width - viewportPadding
  const showOnLeft = targetRect.left + targetRect.width / 2 < window.innerWidth / 2
  const sameSideSpace = showOnLeft
    ? targetRect.left - gap - viewportPadding
    : window.innerWidth - targetRect.right - gap - viewportPadding
  const topSpace = targetRect.top - gap - viewportPadding
  const bottomSpace = window.innerHeight - targetRect.bottom - gap - viewportPadding
  const showBelow = bottomSpace >= topSpace

  let left: number
  let top: number
  if (sameSideSpace >= width) {
    // 同侧有足够空间：紧贴节点，中间只留一点间距。
    left = showOnLeft
      ? Math.max(viewportPadding, targetRect.left - width - gap)
      : Math.min(maxLeft, targetRect.right + gap)
    top = targetRect.top
  } else {
    // 同侧放不下：移到节点上/下方，水平方向仍与节点同侧对齐。
    left = showOnLeft
      ? Math.min(maxLeft, Math.max(viewportPadding, targetRect.left))
      : Math.min(maxLeft, Math.max(viewportPadding, targetRect.right - width))
    top = showBelow ? targetRect.bottom + gap : targetRect.top - gap - popoverHeight
  }

  summaryPopoverStyle.value = {
    '--summary-left': `${left}px`,
    '--summary-top': `${Math.max(viewportPadding, Math.min(top, window.innerHeight - popoverHeight - viewportPadding))}px`,
    '--summary-width': `${width}px`,
    '--summary-max-height': `${preferredHeight}px`,
  }
}
const closeSummary = () => {
  summaryOpen.value = false
  summaryTarget.value?.focus({ preventScroll: true })
}
const openSummaryImage = (image: HTMLImageElement) => {
  closeSummary()
  emit('open-image', image)
}
const dismissSummaryFromOutside = (target: EventTarget | null) => {
  if (!(target instanceof Node) || summaryTarget.value?.contains(target) || summaryPopover.value?.contains(target)) return
  summaryOpen.value = false
}
const onOutsidePointerDown = (event: PointerEvent) => dismissSummaryFromOutside(event.target)
const onSummaryFocusout = (event: FocusEvent) => dismissSummaryFromOutside(event.relatedTarget)
const onSummaryKeydown = (event: KeyboardEvent) => {
  if (!summaryOpen.value) return
  event.preventDefault()
  event.stopPropagation()
  closeSummary()
}
watch(summaryOpen, (open, _, onCleanup) => {
  const panel = summaryPopover.value
  if (!open || !panel) return
  positionSummary()
  panel.focus({ preventScroll: true })
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => positionSummary())
  observer?.observe(panel)
  document.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('resize', positionSummary)
  window.addEventListener('scroll', positionSummary, true)
  onCleanup(() => {
    observer?.disconnect()
    document.removeEventListener('pointerdown', onOutsidePointerDown, true)
    window.removeEventListener('resize', positionSummary)
    window.removeEventListener('scroll', positionSummary, true)
  })
}, { flush: 'post' })
</script>

<template>
  <div v-if="root" class="tree-diagram" :class="{ 'is-compact': compact, 'is-directory': directory, 'is-horizontal': horizontal, 'is-balanced': balanced }">
    <div class="tree-root-column" :class="{ 'has-intro': rootIntro && expanded }">
      <div class="tree-root-row" :class="{ 'has-branch-toggle': navigation, 'has-expand-all': canExpandAll, 'has-copy': copyText }">
        <button class="tree-root" :class="{ collapsed: !expanded, 'is-mindmap-selected': selected }" type="button" :data-mindmap-node="nodePath" :title="node.label" :aria-label="node.label" :aria-expanded="navigation ? undefined : expanded" @click="navigation ? selectNode() : toggleBranch($event)">
          <AppIcon v-if="directory" name="chevron-right" :size="14" />
          <AppIcon v-if="directory" name="folder" :size="16" />
          <span class="tree-node-label">{{ rootLabel }}</span>
        </button>
        <button v-if="navigation && node.children.length" class="tree-expand-step" type="button" :title="stepAction" :aria-label="`${stepAction}：${rootLabel}`" :aria-expanded="expanded" @click="toggleBranch">{{ expanded ? '−' : '+' }}</button>
        <button v-if="canExpandAll" class="tree-expand-all" :class="{ 'is-expanded': bulkOpen }" type="button" :title="bulkAction" :aria-label="`${bulkAction}：${rootLabel}`" @click="toggleAll"><AppIcon name="chevrons-right" :size="16" /></button>
        <button v-if="copyText" class="code-copy tree-copy" type="button" :title="`复制目录树：${rootLabel}`" @click.stop="copyDirectoryTree">
          <AppIcon :name="copyStatus === '已复制' ? 'check' : 'copy'" :size="14" />
          <span aria-live="polite">{{ copyStatus || '复制目录树' }}</span>
        </button>
      </div>
      <ul v-if="rootIntro && expanded" class="tree-root-intro" :class="{ 'is-intro-selected': selectedChild === 0 }" role="list" aria-label="导读">
        <TreeDiagram :node="rootIntro" :depth="branchDepth + 1" horizontal :resolve-url="resolveUrl" :node-path="childPath(0)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" @jump-to-source="emit('jump-to-source', $event)" />
      </ul>
    </div>
    <template v-if="directory || expanded">
      <ul v-for="group in rootBranchGroups" v-show="expanded" :key="group.side" class="tree-children tree-root-children" :class="{ 'tree-branches-left': group.side === 'left' }" role="list">
        <TreeDiagram v-for="{ node: child, index } in group.branches" :key="`${child.label}-${index}`" :node="child" :depth="branchDepth + 1" :compact="compact" :directory="directory" :horizontal="horizontal" :resolve-url="resolveUrl" :expand-request="expandRequest" :node-path="childPath(index)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" @jump-to-source="emit('jump-to-source', $event)" />
        <MindmapConnections v-if="horizontal" :children="group.nodes" :selected-child="group.branches.findIndex(branch => branch.index === selectedChild)" />
      </ul>
    </template>
  </div>
  <li v-else class="tree-item" :class="{ 'is-mindmap-dimmed': outsideFocus }">
    <div v-if="node.children.length || node.blockPreview" class="tree-node-row" :class="{ 'has-block-preview': node.blockPreview }">
      <button v-if="navigation" class="tree-branch-label" :class="{ 'is-mindmap-selected': selected }" type="button" :data-mindmap-node="nodePath" :title="nodeLabel" @click="selectNode">
        <span class="tree-node-label">{{ nodeLabel }}</span>
      </button>
      <button v-else-if="horizontal" class="tree-branch-toggle" type="button" :title="stepAction" :aria-expanded="expanded" @click="toggleBranch">
        <span class="tree-node-label">{{ nodeLabel }}</span>
        <span class="tree-branch-indicator" aria-hidden="true">{{ expanded ? '−' : '+' }}</span>
      </button>
      <details v-else ref="branchDetails" :open="expanded" @toggle="resetBulkOnNativeClose">
        <summary>
          <AppIcon v-if="directory" name="chevron-right" :size="14" />
          <AppIcon v-if="directory" name="folder" :size="16" />
          <span class="tree-node-label">{{ nodeLabel }}</span>
        </summary>
        <ul class="tree-children" role="list">
          <TreeDiagram v-for="(child, index) in node.children" :key="`${child.label}-${index}`" :node="child" :depth="branchDepth + 1" :compact="compact" :directory="directory" :resolve-url="resolveUrl" :expand-request="expandRequest" :node-path="childPath(index)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" />
        </ul>
      </details>
      <button v-if="navigation && node.children.length" class="tree-expand-step" type="button" :title="stepAction" :aria-label="`${stepAction}：${nodeLabel}`" :aria-expanded="expanded" @click="toggleBranch">{{ expanded ? '−' : '+' }}</button>
      <button v-if="canExpandAll" class="tree-expand-all" :class="{ 'is-expanded': bulkOpen }" type="button" :title="bulkAction" :aria-label="`${bulkAction}：${nodeLabel}`" @click="toggleAll"><AppIcon name="chevrons-right" :size="16" /></button>
      <a v-if="node.href" class="tree-timestamp-link" :href="node.href" target="_blank" rel="noreferrer" :aria-label="nodeLinkLabel(node.label)" :title="node.href" @click="openLink">{{ linkText }}</a>
      <div v-if="node.blockPreview" class="tree-block-preview" :data-preview-type="node.blockPreview.type">
        <div class="tree-block-preview-bar">
          <span>{{ node.blockPreview.type === 'code' ? node.blockPreview.metadata?.language || blockPreviewLabel : blockPreviewLabel }}</span>
          <button type="button" class="text-button" :aria-label="`定位${blockPreviewLabel}`" @click="emit('jump-to-source', node.blockPreview!.id)">定位原文</button>
        </div>
        <pre v-if="node.blockPreview.type === 'code'"><code>{{ codeExcerpt }}</code></pre>
        <MarkdownContent v-else :html="node.blockPreview.html" :preview-images="node.blockPreview.type === 'image'" @click.capture="openLink" @open-image="emit('open-image', $event)" />
      </div>
    </div>
    <div v-else class="tree-leaf-row">
      <button v-if="isSummaryLeaf" ref="summaryTarget" type="button" class="tree-leaf tree-summary-leaf" :class="{ 'is-summary-open': summaryOpen, 'is-mindmap-selected': selected }" :data-mindmap-node="nodePath" :aria-expanded="summaryOpen" :aria-controls="summaryOpen ? summaryId : undefined" @click="toggleSummary" @keydown.esc="onSummaryKeydown">
        <span v-if="node.detail && node.label.startsWith('导读：')" class="tree-intro-label">导读</span>
        <span class="tree-leaf-text">{{ summaryText(nodeLabel) }}</span>
        <span class="tree-leaf-more">{{ summaryOpen ? '收起全文' : '查看全文' }}<AppIcon name="chevron-right" :size="11" /></span>
      </button>
      <span v-else class="tree-leaf" :class="{ 'is-mindmap-selected': selected }" :data-mindmap-node="nodePath" :title="node.label" :tabindex="nodePath ? 0 : undefined" :role="nodePath ? 'button' : undefined" @click="selectNode" @keydown.enter.prevent="selectNode" @keydown.space.prevent="selectNode">
        <template v-if="directory">
          <AppIcon name="file" :size="16" />
          <span class="tree-node-label">{{ nodeLabel }}</span>
        </template>
        <template v-else>{{ nodeLabel }}</template>
      </span>
      <a v-if="node.href" class="tree-timestamp-link" :href="node.href" target="_blank" rel="noreferrer" :aria-label="nodeLinkLabel(node.label)" :title="node.href" @click="openLink">{{ linkText }}</a>
    </div>
    <div v-if="node.introImage" class="tree-intro-image">
      <MarkdownContent :html="node.introImage.html" preview-images @click.capture="openLink" @open-image="emit('open-image', $event)" />
      <button type="button" class="text-button" aria-label="定位原图" @click="emit('jump-to-source', node.introImage!.id)">定位原图</button>
    </div>
    <ul v-if="(horizontal || navigation) && expanded && node.children.length" ref="horizontalChildren" class="tree-children" :class="{ 'tree-horizontal-children': horizontal, 'tree-compact-children': compact }" role="list">
      <TreeDiagram v-for="(child, index) in node.children" :key="`${child.label}-${index}`" :node="child" :depth="branchDepth + 1" :horizontal="horizontal" :compact="compact" :resolve-url="resolveUrl" :expand-request="expandRequest" :node-path="childPath(index)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" @jump-to-source="emit('jump-to-source', $event)" />
      <MindmapConnections v-if="horizontal" :children="node.children" :selected-child="selectedChild" />
    </ul>
    <Teleport to="body">
      <div v-if="isSummaryLeaf && summaryOpen" :id="summaryId" ref="summaryPopover" class="tree-summary-popover" role="dialog" aria-label="完整内容" tabindex="-1" :style="summaryPopoverStyle" @keydown.esc="onSummaryKeydown" @focusout="onSummaryFocusout">
        <header class="tree-summary-popover-heading">
          <span>完整内容</span>
          <button type="button" class="tree-summary-close" aria-label="关闭全文" @click="closeSummary"><AppIcon name="close" :size="15" /></button>
        </header>
        <TextSelectionSurface class="tree-summary-scroll" tabindex="0" role="region" aria-label="正文">
          <MarkdownContent class="tree-summary-markdown" :source="node.detail || summaryText(node.label)" :resolve-url="resolveUrl" preview-images @click.capture="openLink" @open-image="openSummaryImage" />
        </TextSelectionSurface>
      </div>
    </Teleport>
  </li>
</template>
