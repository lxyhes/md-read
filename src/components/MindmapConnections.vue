<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AsciiTreeNode } from '../asciiDiagram'

const props = defineProps<{ children: AsciiTreeNode[]; selectedChild?: number; balancedRoot?: boolean; chapterIndices?: number[]; chapter?: number }>()
const canvas = ref<SVGSVGElement | null>(null)
const geometry = ref({ width: 0, height: 0, center: 0, rows: [] as number[] })


watch([canvas, () => props.children, () => props.balancedRoot], ([svg, , balancedRoot], _, onCleanup) => {
  const list = svg?.parentElement?.parentElement
  if (!svg || !list) return
  const root = balancedRoot ? list.parentElement
    ?.querySelector<HTMLElement>(':scope > .tree-root-column > .tree-root-row > .tree-root') : undefined
  const rows = [...list.querySelectorAll<HTMLElement>(':scope > .tree-item')]
  let frame = 0
  const measure = () => {
    frame = 0
    const bounds = svg.getBoundingClientRect()
    const { clientWidth: width, clientHeight: height } = svg
    if (!width || !height || !bounds.height) return
    const rootBounds = root?.getBoundingClientRect()
    const center = rootBounds ? (rootBounds.top + rootBounds.height / 2 - bounds.top) * height / bounds.height : height / 2
    const positions = rows.map(row => {
      const rect = row.getBoundingClientRect()
      return (rect.top + rect.height / 2 - bounds.top) * height / bounds.height
    })
    const previous = geometry.value
    if (width === previous.width && height === previous.height && center === previous.center && positions.length === previous.rows.length
      && positions.every((value, index) => value === previous.rows[index])) return
    geometry.value = { width, height, center, rows: positions }
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
  schedule()
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule)
  observer?.observe(svg)
  if (root) observer?.observe(root, { box: 'border-box' })
  for (const row of rows) observer?.observe(row, { box: 'border-box' })
  onCleanup(() => {
    if (frame) cancelAnimationFrame(frame)
    observer?.disconnect()
  })
}, { flush: 'post' })

const branchPaths = computed(() => {
  const { width, center, rows } = geometry.value
  if (!rows.length) return
  // 同级分支共用中轴，选中路径沿原线覆盖，缩放时也不会错位。
  const bend = width / 2
  return rows.map(y => {
    const distance = y - center
    const radius = Math.min(10, Math.abs(distance) / 2, bend * .7)
    const dy = Math.sign(distance) * radius
    const stem = `M 0 ${center} H ${bend - radius} Q ${bend} ${center} ${bend} ${center + dy} V ${y - dy}`
    const tip = `Q ${bend} ${y} ${bend + radius} ${y} H ${width}`
    return { full: stem + ' ' + tip, branch: `M ${bend} ${y - dy} ${tip}` }
  })
})

// 根部只给分叉后的线段上色，后续层级沿用章节色。按颜色合并长文档的路径。
const colors = ['#5786bc', '#44927c', '#c67c48', '#9173b7']
const tone = (index: number) => colors[(props.chapterIndices?.[index] ?? props.chapter ?? 0) % colors.length]
const lines = computed(() => {
  const groups = new Map<string, string[]>()
  branchPaths.value?.forEach((path, index) => {
    const color = tone(index)
    if (!groups.has(color)) groups.set(color, [])
    groups.get(color)!.push(props.chapterIndices ? path.branch : path.full)
  })
  return Array.from(groups, ([color, paths]) => ({ color, d: paths.join(' ') }))
})
const activePath = computed(() => props.selectedChild === undefined
  ? undefined
  : branchPaths.value?.[props.selectedChild]?.full)
</script>

<template>
  <li class="tree-connections" aria-hidden="true" role="presentation">
    <svg ref="canvas" class="tree-connection-canvas" focusable="false">
      <path v-if="chapterIndices" class="tree-connection-stem" :d="branchPaths?.map(path => path.full).join(' ')" />
      <path v-for="line in lines" :key="line.color" class="tree-connection-branch" :stroke="line.color" :d="line.d" />
      <path v-if="activePath" :key="selectedChild" class="tree-connection-active" :style="{ '--chapter-color': tone(selectedChild ?? 0) }"
        pathLength="1" stroke-dasharray="1" :d="activePath" />
    </svg>
  </li>
</template>
