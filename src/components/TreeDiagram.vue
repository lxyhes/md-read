<script setup lang="ts">
import { computed, inject, nextTick, provide, ref, shallowRef, useId, watch } from 'vue'
import { mindmapTrailingTimestamp, type AsciiTreeNode } from '../asciiDiagram'
import type { MarkdownUrlResolver } from '../markdown/shared'
import { writeTextToClipboard } from '../nativeClipboard'
import AppIcon from './AppIcon.vue'
import MarkdownContent from './MarkdownContent.vue'
import MindmapConnections from './MindmapConnections.vue'
import { createMindmapRenderQueue, mindmapRenderQueueKey } from './mindmapRenderQueue'
import TextSelectionSurface from './TextSelectionSurface.vue'

type BranchExpansion = { open: boolean }
type MindmapNavigation = {
  selected: string
  focused: string
  selection: ReadonlyMap<string, number | null>
  expanded: ReadonlySet<string>
  setExpanded: (path: string, open: boolean, all: boolean) => void
}
type SummaryPanel = {
  id: string
  path?: string
  show: (path: string, source: string, regionId?: string, title?: string, html?: string) => void
}
type MatrixChapterControls = {
  counts: ReadonlyMap<string, number>
  current?: string
  pinned: ReadonlySet<string>
  togglePin: (path: string) => void
  selectChapter: (path: string) => void
}
const props = defineProps<{ node: AsciiTreeNode; root?: boolean; rootTitle?: string; modulePositions?: readonly number[]; moduleRange?: string; moduleMatrix?: boolean; moduleChapter?: boolean; matrixChapterControls?: MatrixChapterControls; matrixBranchTarget?: string; summaryPanel?: SummaryPanel; depth?: number; compact?: boolean; directory?: boolean; horizontal?: boolean; balanced?: boolean; clustered?: boolean; radial?: boolean; resolveUrl?: MarkdownUrlResolver; expandRequest?: BranchExpansion; nodePath?: string; navigation?: MindmapNavigation; copyText?: string }>()
const emit = defineEmits<{ 'open-link': [url: string]; 'open-image': [image: HTMLImageElement]; 'select-node': [path: string]; 'jump-to-source': [regionId: string] }>()
const branchDepth = props.depth ?? 0
const localExpanded = ref(props.expandRequest?.open ?? Boolean(props.root || (!props.horizontal && !props.compact && branchDepth <= 1)))
const expanded = computed(() => props.nodePath && props.navigation
  ? props.navigation.expanded.has(props.nodePath)
  : localExpanded.value)
const expandRequest = ref(props.expandRequest)
const branchDetails = ref<HTMLDetailsElement | null>(null)
const rootButton = ref<HTMLButtonElement | null>(null)
const selection = computed(() => props.nodePath ? props.navigation?.selection.get(props.nodePath) : undefined)
const selected = computed(() => selection.value === null)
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
const selectedChild = computed(() => selection.value ?? undefined)
const moduleOverview = computed(() => props.modulePositions !== undefined)
const radialPageSize = 6
const radialSlots = [[], [1], [1, 4], [0, 2, 4], [0, 2, 3, 5], [0, 1, 2, 3, 5], [0, 1, 2, 3, 4, 5]]
const radialPage = ref(0)
const radialPageCount = computed(() => Math.max(1, Math.ceil(rootBranches.value.length / radialPageSize)))
watch([() => props.radial, selectedChild, selected, radialPageCount], ([radial, index, rootSelected, count], [wasRadial]) => {
  if (!radial) return
  if (rootSelected) radialPage.value = 0
  else if (index !== undefined && index >= firstBranch.value) radialPage.value = Math.floor((index - firstBranch.value) / radialPageSize)
  else if (!wasRadial) radialPage.value = 0
  radialPage.value = Math.min(radialPage.value, count - 1)
}, { immediate: true })
const initialClusterChapters = 3
const expandedClusters = ref<string[]>([])
const chapterClusters = computed(() => {
  if (!props.root || !props.clustered) return []
  const chapters = rootBranches.value
  const count = Math.min(3, chapters.length)
  return Array.from({ length: count }, (_, column) => {
    const start = Math.ceil(column * chapters.length / count)
    const end = Math.ceil((column + 1) * chapters.length / count)
    const range = end === start + 1 ? String(end) : `${start + 1}–${end}`
    const first = chapters[start].label
    const firstMatch = mindmapTrailingTimestamp(first)
    const lastMatch = mindmapTrailingTimestamp(chapters[end - 1].label)
    const firstTime = firstMatch?.[1] ?? firstMatch?.[2] ?? ''
    const lastTime = lastMatch?.[1] ?? lastMatch?.[2] ?? ''
    const time = firstTime && lastTime && firstTime !== lastTime ? `${firstTime}–${lastTime}` : firstTime || lastTime
    const title = first.slice(0, firstMatch?.index).replace(/^(?:[一二三四五六七八九十百零\d]+[、.])\s*/, '').trim()
    return { key: `cluster-${column}`, side: 'right', start, end, title: title || `第 ${range} 章`, time: time || `第 ${range} 章` }
  })
})
const visiblePositions = computed(() => {
  if (props.modulePositions) return props.modulePositions.map(index => index - firstBranch.value)
  if (props.radial) {
    const start = radialPage.value * radialPageSize
    return Array.from({ length: Math.min(radialPageSize, rootBranches.value.length - start) }, (_, index) => start + index)
  }
  const clusters = chapterClusters.value
  if (!clusters.length) return undefined
  const positions: number[] = []
  for (let row = 0; row < initialClusterChapters; row += 1) {
    for (const { start, end } of clusters) {
      if (start + row < end) positions.push(start + row)
    }
  }
  for (const key of expandedClusters.value) {
    const cluster = clusters.find(item => item.key === key)
    if (!cluster) continue
    for (let index = cluster.start + initialClusterChapters; index < cluster.end; index += 1) positions.push(index)
  }
  return positions
})
watch([selectedChild, chapterClusters], ([selectedIndex, clusters]) => {
  if (selectedIndex === undefined) return
  const index = selectedIndex - firstBranch.value
  const cluster = clusters.find(item => index >= item.start + initialClusterChapters && index < item.end)
  if (cluster && !expandedClusters.value.includes(cluster.key)) expandedClusters.value.push(cluster.key)
}, { immediate: true })
const renderQueue = props.root && props.horizontal && props.navigation
  ? createMindmapRenderQueue(() => Boolean(rootButton.value?.closest('[data-mindmap-panning]')))
  : inject(mindmapRenderQueueKey, undefined)
if (props.root && renderQueue) {
  provide(mindmapRenderQueueKey, renderQueue)
  watch([() => props.node, () => props.navigation?.selected], () => renderQueue.setAnchor())
}

const renderedCount = ref(0)
if (renderQueue) {
  watch([expanded, rootBranches, visiblePositions], ([open, children, positions], [wasOpen, previousChildren, previousPositions], onCleanup) => {
    const total = positions?.length ?? children.length
    const start = !props.radial && !moduleOverview.value && open && wasOpen && children === previousChildren && positions && previousPositions
      ? Math.min(renderedCount.value, total) : 0
    renderedCount.value = start
    if (open && start < total) {
      onCleanup(renderQueue.renderChildren(total - start, count => { renderedCount.value = start + count }))
    }
  }, { immediate: true })
}
const childrenReady = computed(() => !renderQueue || renderedCount.value >= (moduleOverview.value
  ? visiblePositions.value?.length ?? 0 : rootBranches.value.length))
const renderedBranches = computed(() => {
  const children = rootBranches.value
  const positions = visiblePositions.value
  const total = positions?.length ?? children.length
  const count = renderQueue ? Math.min(renderedCount.value, total) : total
  const offset = firstBranch.value
  const branches = Array.from({ length: count }, (_, position) => {
    const index = positions?.[position] ?? position
    return { node: children[index], index: index + offset }
  })
  if (count === children.length) return branches
  // Search and keyboard navigation need the target in the DOM before the queue drains.
  const target = selectedChild.value
  if (target !== undefined && target >= offset && target < children.length + offset
    && (!(props.radial || moduleOverview.value) || positions?.includes(target - offset))
    && !branches.some(branch => branch.index === target)) {
    branches.push({ node: children[target - offset], index: target })
  }
  return branches
})
const rootBranchGroups = computed(() => {
  if (props.radial) {
    const positions = visiblePositions.value ?? []
    return renderedBranches.value.map(branch => ({
      key: `radial-${branch.index}`, side: '', title: '', time: '', branches: [branch], nodes: [], open: false, remaining: 0,
      radialSlot: radialSlots[positions.length][branch.index - firstBranch.value - radialPage.value * radialPageSize],
    }))
  }
  if (props.clustered) {
    const offset = firstBranch.value
    return chapterClusters.value.map(cluster => {
      const branches = renderedBranches.value
        .filter(branch => branch.index >= cluster.start + offset && branch.index < cluster.end + offset)
        .sort((a, b) => a.index - b.index)
      const open = expandedClusters.value.includes(cluster.key)
      return { ...cluster, branches, nodes: [], open, remaining: Math.max(0, cluster.end - cluster.start - initialClusterChapters), radialSlot: undefined }
    })
  }
  const right: { node: AsciiTreeNode; index: number }[] = []
  const left: typeof right = []
  renderedBranches.value.forEach(branch => {
    const position = branch.index - firstBranch.value
    const side = props.balanced && position % 2 ? left : right
    side.push(branch)
  })
  if (moduleOverview.value) right.sort((a, b) => a.index - b.index)
  return [{ side: 'right', branches: right }, { side: 'left', branches: left }]
    .filter(group => group.branches.length)
    .map(group => ({ ...group, key: group.side, title: '', time: '', open: false, remaining: 0, nodes: group.branches.map(branch => branch.node), radialSlot: undefined }))
})
const radialCanvas = ref<SVGSVGElement>()
const radialLines = shallowRef<{ index: number; path: string }[]>([])
if (props.root) {
  watch([radialCanvas, rootBranchGroups], ([svg], _, onCleanup) => {
    const diagram = svg?.parentElement
    const center = diagram?.querySelector<HTMLElement>(':scope > .tree-root-column > .tree-root-row')
    if (!svg || !diagram || !center) {
      radialLines.value = []
      return
    }
    const cards = [...diagram.querySelectorAll<HTMLElement>(':scope > [data-radial-slot]')].flatMap(group => {
      const card = group.querySelector<HTMLElement>(':scope > .tree-item > :is(.tree-node-row, .tree-leaf-row)')
      return card ? [{ group, card }] : []
    })
    let frame = 0
    const measure = () => {
      frame = 0
      const canvas = svg.getBoundingClientRect()
      const root = center.getBoundingClientRect()
      radialLines.value = cards.map(({ card, group }) => {
        const bounds = card.getBoundingClientRect()
        const upper = Number(group.dataset.radialSlot) < 3
        const x = root.left + root.width / 2 - canvas.left
        const y = (upper ? root.top : root.bottom) - canvas.top
        const endX = bounds.left + bounds.width / 2 - canvas.left
        const endY = (upper ? bounds.bottom : bounds.top) - canvas.top
        const midY = (y + endY) / 2
        return { index: Number(group.dataset.radialIndex), path: `M ${x} ${y} C ${x} ${midY}, ${endX} ${midY}, ${endX} ${endY}` }
      })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    radialLines.value = []
    schedule()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule)
    observer?.observe(diagram)
    observer?.observe(center)
    for (const { group, card } of cards) {
      observer?.observe(group)
      observer?.observe(card)
    }
    onCleanup(() => {
      if (frame) cancelAnimationFrame(frame)
      observer?.disconnect()
    })
  }, { flush: 'post' })
}
const selectNode = () => {
  if (props.summaryPanel && props.moduleMatrix && props.nodePath && props.node.blockPreview?.type === 'table') {
    props.summaryPanel.show(props.nodePath, '', props.node.blockPreview.id, summaryText(nodeLabel.value), props.node.blockPreview.html)
    return
  }
  if (props.moduleChapter && props.moduleMatrix && props.matrixChapterControls && props.nodePath) {
    props.matrixChapterControls.selectChapter(props.nodePath)
    return
  }
  if (props.nodePath) emit('select-node', props.nodePath)
}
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
const summaryOpen = ref(false)
const summaryId = useId()
const matrixBranchHostId = `matrix-branches-${summaryId}`
const matrixBranchId = `matrix-branch-${summaryId}`
const summaryTarget = ref<HTMLButtonElement | null>(null)
const summaryPopover = ref<HTMLElement | null>(null)
const isSummaryLeaf = computed(() => !props.directory && /^(?:内容|导读)：/.test(props.node.label))
const summaryHasTable = computed(() => {
  const source = props.node.detail || ''
  return /(?:^|\n)\s*\|[^\n]*\|/.test(source) && /(?:^|\n)\s*\|?\s*:?-{3,}/.test(source)
})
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
const timeMatch = computed(() => (props.clustered || props.moduleChapter) && props.node.detail === undefined
  ? mindmapTrailingTimestamp(props.node.label) : null)
const timestamp = computed(() => timeMatch.value?.[1] ?? timeMatch.value?.[2] ?? '')
const linkText = computed(() => props.node.href ? timestamp.value || props.node.linkText || '↗' : '')
const linkStart = computed(() => linkText.value && linkText.value !== '↗' ? props.node.label.indexOf(linkText.value) : -1)
const nodeLabel = computed(() => {
  if (timeMatch.value?.index) return props.node.label.slice(0, timeMatch.value.index).trim()
  if (linkStart.value >= 0) {
    return `${props.node.label.slice(0, linkStart.value)}${props.node.label.slice(linkStart.value + linkText.value.length)}`.trim()
  }
  return props.node.label
})
const rootLabel = computed(() => {
  if (props.directory) return props.node.label
  const name = (props.rootTitle ?? props.node.label).replace(/\.(?:md|markdown|qmd)$/i, '').trim()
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
  const restorePosition = anchorExpansion(event.currentTarget)
  const open = !expanded.value
  if (props.nodePath && props.navigation) props.navigation.setExpanded(props.nodePath, open, false)
  else {
    localExpanded.value = open
    if (!open) expandRequest.value = undefined
  }
  restorePosition?.()
  if (open) revealMatrixBranch()
}
const toggleAll = (event: MouseEvent) => {
  const restorePosition = anchorExpansion(event.currentTarget)
  const open = !bulkOpen.value
  if (props.root && props.clustered) expandedClusters.value = open ? chapterClusters.value.map(cluster => cluster.key) : []
  if (props.nodePath && props.navigation) props.navigation.setExpanded(props.nodePath, open, true)
  else applyExpandRequest({ open })
  restorePosition?.()
  if (open) revealMatrixBranch()
}
async function revealMatrixBranch() {
  if (!props.matrixBranchTarget) return
  await nextTick()
  const branch = document.getElementById(matrixBranchId)
  const canvas = branch?.closest<HTMLElement>('.mindmap-modules-canvas')
  if (!branch || !canvas) return
  const offset = branch.getBoundingClientRect().top - canvas.getBoundingClientRect().top
  if (offset > canvas.clientHeight - 48 || offset < 0) canvas.scrollBy({ top: offset - 12, behavior: 'instant' })
}
const resetBulkOnNativeClose = () => {
  if (branchDetails.value && !branchDetails.value.open && bulkOpen.value) expandRequest.value = undefined
}
const anchorExpansion = (button: EventTarget | null) => {
  if (!props.horizontal || !(button instanceof HTMLElement)) return
  const canvas = button.closest<HTMLElement>('.reader-mindmap-scroll, .reader-split-mindmap-scroll')
  if (!canvas) return
  const balancedRoot = button.closest('.tree-diagram.is-balanced')
    ?.querySelector<HTMLElement>(':scope > .tree-root-column > .tree-root-row > .tree-root')
  const capture = () => {
    if (!canvas.contains(button) || canvas.hasAttribute('data-mindmap-panning')) return
    const bounds = canvas.getBoundingClientRect()
    const root = balancedRoot?.getBoundingClientRect()
    const rootVisible = root && root.left >= bounds.left && root.right <= bounds.right
      && root.top >= bounds.top && root.bottom <= bounds.bottom
    const anchor = balancedRoot && (props.root || rootVisible) ? balancedRoot : button
    const before = anchor.getBoundingClientRect()
    return () => nextTick(() => {
      if (!canvas.contains(anchor) || canvas.hasAttribute('data-mindmap-panning')) return
      const after = anchor.getBoundingClientRect()
      const centerRoot = props.root && anchor === balancedRoot
      const left = centerRoot ? after.left - bounds.left + (after.width - canvas.clientWidth) / 2 : after.left - before.left
      const top = centerRoot ? after.top - bounds.top + (after.height - canvas.clientHeight) / 2 : after.top - before.top
      if (Math.abs(left) >= 1 || Math.abs(top) >= 1) {
        canvas.scrollBy({ left, top, behavior: 'instant' })
      }
    })
  }
  renderQueue?.setAnchor(capture)
  return capture()
}
watch([rootButton, () => props.balanced], ([button, balanced]) => {
  if (button && balanced) anchorExpansion(button)?.()
}, { flush: 'post' })
function toggleCluster(key: string, open: boolean) {
  if (open) expandedClusters.value = expandedClusters.value.filter(item => item !== key)
  else expandedClusters.value.push(key)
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
  if (props.summaryPanel && props.nodePath) {
    props.summaryPanel.show(props.nodePath, props.node.detail || summaryText(props.node.label), props.node.regionId, summaryText(nodeLabel.value))
    return
  }
  selectNode()
  summaryOpen.value = !summaryOpen.value
}
const positionSummary = (canvas: HTMLElement | null, event?: Event) => {
  const target = summaryTarget.value
  const panel = summaryPopover.value
  if (!target || !panel || (event?.type === 'scroll' && event.target instanceof Node && panel.contains(event.target))) return

  const canvasRect = canvas?.getBoundingClientRect()
  const readerRect = canvas?.closest('.reader-viewport')?.getBoundingClientRect()
  const padding = canvas ? 8 : 16
  const bounds = {
    left: Math.max(0, canvasRect?.left ?? 0, readerRect?.left ?? 0) + padding,
    top: Math.max(0, canvasRect?.top ?? 0, readerRect?.top ?? 0) + padding,
    right: Math.min(window.innerWidth, canvasRect?.right ?? Infinity, readerRect?.right ?? Infinity) - padding,
    bottom: Math.min(window.innerHeight, canvasRect?.bottom ?? Infinity, readerRect?.bottom ?? Infinity) - padding,
  }
  const targetRect = target.getBoundingClientRect()
  const gap = 10
  const rightStart = targetRect.right + gap
  const modules = target.closest<HTMLElement>('.mindmap-modules')
  if (modules) {
    const main = modules.querySelector('.mindmap-modules-main')?.getBoundingClientRect()
    if (main?.width) {
      bounds.left = Math.max(bounds.left, main.left + padding)
      bounds.right = Math.min(bounds.right, main.right - padding)
    }
    bounds.bottom -= parseFloat(modules.style.getPropertyValue('--module-footer-height')) || 0
  }
  const maxWidth = Math.max(0, Math.min(summaryHasTable.value ? 1000 : 720, bounds.right - bounds.left))
  const rightSpace = bounds.right - Math.max(bounds.left, rightStart)
  const leftSpace = Math.min(bounds.right, targetRect.left - gap) - bounds.left
  const preferred = summaryHasTable.value ? 760 : 420
  const sideSpace = Math.max(leftSpace, rightSpace)
  const beside = modules ? sideSpace >= (summaryHasTable.value ? 520 : 320) : sideSpace >= maxWidth
  const width = modules ? Math.min(maxWidth, preferred, beside ? sideSpace : Infinity) : maxWidth
  let maxHeight = Math.max(0, Math.min(780, window.innerHeight * 0.86, bounds.bottom - bounds.top))
  const above = targetRect.top - gap - bounds.top
  const below = bounds.bottom - targetRect.bottom - gap
  if (modules && !beside && Math.max(above, below) >= 160) {
    maxHeight = Math.min(maxHeight, Math.max(above, below))
  }
  panel.style.visibility = width && maxHeight ? '' : 'hidden'
  if (!width || !maxHeight) return

  panel.style.setProperty('--summary-width', `${width}px`)
  panel.style.setProperty('--summary-max-height', `${maxHeight}px`)
  const popoverHeight = Math.min(maxHeight, panel.getBoundingClientRect().height)
  const preferLeft = !modules && targetRect.left + targetRect.width / 2 < (bounds.left + bounds.right) / 2
  let left = preferLeft ? targetRect.left : targetRect.right - width
  let top = targetRect.top
  if (beside) {
    left = leftSpace >= width && (preferLeft || rightSpace < width) ? targetRect.left - gap - width : rightStart
  } else {
    top = below >= above ? targetRect.bottom + gap : targetRect.top - gap - popoverHeight
  }
  panel.style.setProperty('--summary-left', `${Math.max(bounds.left, Math.min(left, bounds.right - width))}px`)
  panel.style.setProperty('--summary-top', `${Math.max(bounds.top, Math.min(top, bounds.bottom - popoverHeight))}px`)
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
watch([summaryOpen, () => props.summaryPanel?.id], ([open, docked], _, onCleanup) => {
  if (docked && open) summaryOpen.value = false
  const panel = summaryPopover.value
  if (!open || docked || !panel) return
  const canvas = summaryTarget.value?.closest<HTMLElement>('.reader-mindmap-scroll, .reader-split-mindmap-scroll') ?? null
  const reposition = (event?: Event) => positionSummary(canvas, event)
  reposition()
  panel.focus({ preventScroll: true })
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => reposition())
  observer?.observe(panel)
  if (canvas) observer?.observe(canvas)
  document.addEventListener('pointerdown', onOutsidePointerDown, true)
  window.addEventListener('resize', reposition)
  window.addEventListener('scroll', reposition, true)
  onCleanup(() => {
    observer?.disconnect()
    document.removeEventListener('pointerdown', onOutsidePointerDown, true)
    window.removeEventListener('resize', reposition)
    window.removeEventListener('scroll', reposition, true)
  })
}, { flush: 'post' })
</script>

<template>
  <div v-if="root" class="tree-diagram" :class="{ 'is-compact': compact, 'is-directory': directory, 'is-horizontal': horizontal, 'is-balanced': balanced, 'is-clustered': clustered, 'is-radial': radial, 'is-module': moduleOverview, 'is-module-matrix': moduleMatrix }"
    :style="clustered ? { '--cluster-count': Math.max(1, chapterClusters.length) } : undefined">
    <div v-if="!moduleMatrix" class="tree-root-column" :class="{ 'has-intro': !moduleOverview && rootIntro && expanded }">
      <div class="tree-root-row" :class="{ 'has-branch-toggle': navigation && !moduleOverview, 'has-expand-all': canExpandAll && !moduleOverview, 'has-copy': copyText }">
        <button ref="rootButton" class="tree-root" :class="{ collapsed: !expanded, 'is-mindmap-selected': selected }" type="button" :data-mindmap-node="nodePath" :title="rootTitle ? rootLabel : node.label" :aria-label="rootTitle ? rootLabel : node.label" :aria-expanded="navigation && !moduleOverview ? undefined : expanded" @click="navigation && !moduleOverview ? selectNode() : toggleBranch($event)">
          <AppIcon v-if="directory" name="chevron-right" :size="14" />
          <AppIcon v-if="directory" name="folder" :size="16" />
          <span class="tree-node-label">{{ rootLabel }}</span>
          <small v-if="moduleRange" class="tree-module-range">第 {{ moduleRange }} 章</small>
        </button>
        <button v-if="!moduleOverview && navigation && node.children.length" class="tree-expand-step" type="button" :title="stepAction" :aria-label="`${stepAction}：${rootLabel}`" :aria-expanded="expanded" @click="toggleBranch">{{ expanded ? '−' : '+' }}</button>
        <button v-if="!moduleOverview && canExpandAll" class="tree-expand-all" :class="{ 'is-expanded': bulkOpen }" type="button" :title="bulkAction" :aria-label="`${bulkAction}：${rootLabel}`" @click="toggleAll"><AppIcon name="chevrons-right" :size="16" /></button>
        <button v-if="copyText" class="code-copy tree-copy" type="button" :title="`复制目录树：${rootLabel}`" @click.stop="copyDirectoryTree">
          <AppIcon :name="copyStatus === '已复制' ? 'check' : 'copy'" :size="14" />
          <span aria-live="polite">{{ copyStatus || '复制目录树' }}</span>
        </button>
      </div>
      <ul v-if="!moduleOverview && rootIntro && expanded" class="tree-root-intro" :class="{ 'is-intro-selected': selectedChild === 0 }" role="list" aria-label="导读">
        <TreeDiagram :node="rootIntro" :depth="branchDepth + 1" horizontal :clustered="clustered || radial" :module-matrix="moduleMatrix" :resolve-url="resolveUrl" :node-path="childPath(0)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" @jump-to-source="emit('jump-to-source', $event)" />
      </ul>
    </div>
    <template v-if="directory || expanded">
      <ul v-for="group in rootBranchGroups" v-show="expanded" :key="group.key" class="tree-children tree-root-children"
        :class="{ 'tree-branches-left': group.side === 'left', 'tree-chapter-cluster': clustered }" role="list" :aria-label="group.title || undefined"
        :data-radial-slot="group.radialSlot" :data-radial-index="radial ? group.branches[0]?.index : undefined">
        <li v-if="clustered" class="tree-cluster-heading" role="presentation">
          <span v-if="group.time" class="tree-cluster-time">{{ group.time }}</span>
        </li>
        <TreeDiagram v-for="{ node: child, index } in group.branches" :key="`${child.label}-${index}`" :node="child" :depth="branchDepth + 1" :compact="compact" :directory="directory" :horizontal="horizontal" :clustered="clustered || radial" :module-chapter="moduleOverview" :module-matrix="moduleMatrix" :matrix-chapter-controls="matrixChapterControls" :matrix-branch-target="moduleMatrix ? '#' + matrixBranchHostId : undefined" :summary-panel="summaryPanel" :resolve-url="resolveUrl" :expand-request="expandRequest" :node-path="childPath(index)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" @jump-to-source="emit('jump-to-source', $event)" />
        <li v-if="group.remaining" class="tree-cluster-more">
          <button type="button" class="text-button" :aria-expanded="group.open" :aria-label="`${group.open ? '收起更多章节' : `显示其余 ${group.remaining} 章`}：${group.title}`"
            @click="toggleCluster(group.key, group.open)">{{ group.open ? '收起更多章节' : `显示其余 ${group.remaining} 章` }}</button>
        </li>
        <MindmapConnections v-if="horizontal && !clustered && !radial && !moduleMatrix && childrenReady" :children="group.nodes" :chapter-indices="group.branches.map(branch => branch.index)" :selected-child="group.branches.findIndex(branch => branch.index === selectedChild)" :balanced-root="balanced" />
      </ul>
      <div v-if="moduleMatrix" :id="matrixBranchHostId" class="tree-matrix-branches" />
      <svg v-if="radial" ref="radialCanvas" class="tree-radial-connections" aria-hidden="true" focusable="false">
        <path v-for="line in radialLines" :key="line.index" :class="{ 'is-active': line.index === selectedChild }" :d="line.path" />
      </svg>
      <nav v-if="radial && radialPageCount > 1" class="tree-radial-pages" aria-label="放射总览分页">
        <button type="button" class="text-button" aria-label="上一页分支" :disabled="radialPage === 0" @click="radialPage -= 1"><AppIcon name="chevron-left" :size="16" /></button>
        <span aria-live="polite">{{ radialPage + 1 }} / {{ radialPageCount }}</span>
        <button type="button" class="text-button" aria-label="下一页分支" :disabled="radialPage + 1 >= radialPageCount" @click="radialPage += 1"><AppIcon name="chevron-right" :size="16" /></button>
      </nav>
    </template>
  </div>
  <li v-else class="tree-item" :class="{ 'is-mindmap-dimmed': outsideFocus, 'tree-matrix-current-chapter': nodePath && matrixChapterControls?.current === nodePath }">
    <div v-if="node.children.length || node.blockPreview" class="tree-node-row"
      @click.self="moduleMatrix && moduleChapter && selectNode()"
      :class="{ 'has-block-preview': node.blockPreview && (node.blockPreview.type !== 'table' || clustered || radial) }">
      <button v-if="navigation" class="tree-branch-label" :class="{ 'is-mindmap-selected': selected }" type="button" draggable="true" :data-mindmap-node="nodePath" :aria-current="matrixChapterControls?.current === nodePath && nodePath ? 'true' : undefined" :title="nodeLabel" @click="selectNode">
        <span class="tree-node-label">
          {{ nodeLabel }}
          <span v-if="moduleChapter && !moduleMatrix && timestamp && !node.href" class="tree-module-time">{{ timestamp }}</span>
        </span>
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
      <span v-if="moduleChapter && moduleMatrix && timestamp && !node.href" class="tree-module-time">{{ timestamp }}</span>
      <small v-if="matrixChapterControls && nodePath && (matrixChapterControls.counts.get(nodePath) ?? 0) > 1" class="tree-matrix-detail-count">{{ matrixChapterControls.counts.get(nodePath) }} 条详情</small>
      <button v-if="navigation && node.children.length" class="tree-expand-step" type="button" :title="stepAction" :aria-label="`${stepAction}：${nodeLabel}`" :aria-expanded="expanded" :aria-controls="matrixBranchTarget && expanded ? matrixBranchId : undefined" @click="toggleBranch">{{ expanded ? '−' : '+' }}</button>
      <button v-if="canExpandAll" class="tree-expand-all" :class="{ 'is-expanded': bulkOpen }" type="button" :title="bulkAction" :aria-label="`${bulkAction}：${nodeLabel}`" :aria-controls="matrixBranchTarget && expanded ? matrixBranchId : undefined" @click="toggleAll"><AppIcon name="chevrons-right" :size="16" /></button>
      <a v-if="node.href" class="tree-timestamp-link" :href="node.href" target="_blank" rel="noreferrer" :aria-label="nodeLinkLabel(node.label)" :title="node.href" @click="openLink">{{ linkText }}</a>
      <span v-else-if="timestamp && !moduleChapter" class="tree-timestamp">{{ timestamp }}</span>
      <button v-if="matrixChapterControls && nodePath && node.children.length" type="button" class="text-button tree-matrix-pin"
        :aria-label="`固定展开：${nodeLabel}`" :aria-pressed="matrixChapterControls.pinned.has(nodePath)"
        :title="matrixChapterControls.pinned.has(nodePath) ? '取消固定展开' : '固定展开以便对照'"
        @click="matrixChapterControls.togglePin(nodePath)">
        <AppIcon :name="matrixChapterControls.pinned.has(nodePath) ? 'pin-filled' : 'pin'" :size="13" />
      </button>
      <div v-if="node.blockPreview && (node.blockPreview.type !== 'table' || clustered || radial)" class="tree-block-preview" :data-preview-type="node.blockPreview.type">
        <div class="tree-block-preview-bar">
          <span>{{ node.blockPreview.type === 'code' ? node.blockPreview.metadata?.language || blockPreviewLabel : blockPreviewLabel }}</span>
          <button type="button" class="text-button" :aria-label="`定位${blockPreviewLabel}`" @click="emit('jump-to-source', node.blockPreview!.id)">定位原文</button>
        </div>
        <pre v-if="node.blockPreview.type === 'code'"><code>{{ codeExcerpt }}</code></pre>
        <MarkdownContent v-else :html="node.blockPreview.html" :preview-images="node.blockPreview.type === 'image'" @click.capture="openLink" @open-image="emit('open-image', $event)" />
      </div>
    </div>
    <div v-else class="tree-leaf-row" @click.self="moduleMatrix && moduleChapter && selectNode()">
      <button v-if="isSummaryLeaf" ref="summaryTarget" type="button" class="tree-leaf tree-summary-leaf" :class="{ 'is-summary-open': summaryOpen || (summaryPanel && summaryPanel.path === nodePath), 'is-mindmap-selected': selected }" :data-mindmap-node="nodePath" :aria-expanded="summaryPanel ? summaryPanel.path === nodePath : summaryOpen" :aria-controls="summaryPanel?.id || (summaryOpen ? summaryId : undefined)" @click="toggleSummary" @keydown.esc="onSummaryKeydown">
        <span v-if="node.detail && node.label.startsWith('导读：')" class="tree-intro-label">导读</span>
        <span class="tree-leaf-text" :title="clustered ? summaryText(nodeLabel) : undefined">{{ clustered && !radial ? summaryText(nodeLabel).replace(/^https?:\/\/([^/\s]+)\S*/, '$1') : summaryText(nodeLabel) }}</span>
        <span class="tree-leaf-more">{{ summaryPanel ? '查看详情' : summaryOpen ? '收起全文' : '查看全文' }}<AppIcon name="chevron-right" :size="11" /></span>
      </button>
      <span v-else class="tree-leaf" :class="{ 'is-mindmap-selected': selected }" :draggable="navigation ? true : undefined" :data-mindmap-node="nodePath" :title="node.label" :tabindex="nodePath ? 0 : undefined" :role="nodePath ? 'button' : undefined" @click="selectNode" @keydown.enter.prevent="selectNode" @keydown.space.prevent="selectNode">
        <template v-if="directory">
          <AppIcon name="file" :size="16" />
          <span class="tree-node-label">{{ nodeLabel }}</span>
        </template>
        <template v-else>{{ nodeLabel }}</template>
        <span v-if="moduleChapter && timestamp && !node.href" class="tree-module-time">{{ timestamp }}</span>
      </span>
      <a v-if="node.href" class="tree-timestamp-link" :href="node.href" target="_blank" rel="noreferrer" :aria-label="nodeLinkLabel(node.label)" :title="node.href" @click="openLink">{{ linkText }}</a>
      <span v-else-if="timestamp && !moduleChapter" class="tree-timestamp">{{ timestamp }}</span>
    </div>
    <div v-if="node.introImage" class="tree-intro-image">
      <MarkdownContent :html="node.introImage.html" preview-images @click.capture="openLink" @open-image="emit('open-image', $event)" />
      <button type="button" class="text-button" aria-label="定位原图" @click="emit('jump-to-source', node.introImage!.id)">定位原图</button>
    </div>
    <Teleport v-if="(horizontal || navigation) && expanded && node.children.length" :to="matrixBranchTarget || 'body'" :disabled="!matrixBranchTarget" defer>
    <ul :id="matrixBranchTarget ? matrixBranchId : undefined" class="tree-children"
      :class="{ 'tree-horizontal-children': horizontal, 'tree-compact-children': compact, 'tree-matrix-branch-list': matrixBranchTarget }"
      role="list" :aria-label="matrixBranchTarget ? `${nodeLabel}的分支` : undefined">
      <li v-if="matrixBranchTarget" role="presentation" class="tree-matrix-branch-caption">{{ nodeLabel }}</li>
      <TreeDiagram v-for="{ node: child, index } in renderedBranches" :key="`${child.label}-${index}`" :node="child" :depth="branchDepth + 1" :horizontal="horizontal" :clustered="clustered" :compact="compact" :module-matrix="moduleMatrix" :summary-panel="summaryPanel" :resolve-url="resolveUrl" :expand-request="expandRequest" :node-path="childPath(index)" :navigation="navigation" @select-node="emit('select-node', $event)" @open-link="emit('open-link', $event)" @open-image="emit('open-image', $event)" @jump-to-source="emit('jump-to-source', $event)" />
      <MindmapConnections v-if="horizontal && !clustered && childrenReady" :children="node.children" :chapter="Number(nodePath?.split('.')[1] ?? 0)" :selected-child="selectedChild" />
    </ul>
    </Teleport>
    <Teleport to="body">
      <div v-if="isSummaryLeaf && summaryOpen && !summaryPanel" :id="summaryId" ref="summaryPopover" class="tree-summary-popover" :class="{ 'is-canvas-bounded': navigation, 'has-table': summaryHasTable }" role="dialog" aria-label="完整内容" tabindex="-1" @keydown.esc="onSummaryKeydown" @focusout="onSummaryFocusout">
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
