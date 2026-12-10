<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AsciiTreeNode } from '../asciiDiagram'

const props = defineProps<{ children: AsciiTreeNode[]; selectedChild?: number; balancedRoot?: boolean }>()
const canvas = ref<SVGSVGElement | null>(null)
const geometry = ref({ width: 0, height: 0, center: 0, rows: [] as number[] })
const batchThreshold = 64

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
  const single = rows.length === 1
  const step = Math.min(11, 40 / rows.length)
  const origin = (index: number) => props.balancedRoot ? center : center + (index - (rows.length - 1) / 2) * step
  const pathFor = (y: number, index: number) => {
    const start = origin(index)
    if (single && !props.balancedRoot) return `M 0 ${y} H ${width}`
    const distance = y - start
    if (Math.abs(distance) < width * 1.1) {
      return `M 0 ${start} C ${width * 0.45} ${start}, ${width * 0.62} ${y}, ${width} ${y}`
    }
    const bend = props.balancedRoot || single ? width * 0.5 : width * (0.24 + 0.52 * index / (rows.length - 1))
    const radius = Math.min(10, Math.abs(distance) / 2, width * 0.18)
    const direction = Math.sign(distance)
    return `M 0 ${start} H ${bend - radius} Q ${bend} ${start} ${bend} ${start + direction * radius} V ${y - direction * radius} Q ${bend} ${y} ${bend + radius} ${y} H ${width}`
  }
  const stem = single || props.balancedRoot ? '' : `M 0 ${origin(0)} V ${origin(rows.length - 1)}`
  const branches = rows.map((y, index) => ({
    path: pathFor(y, index),
    summary: /^(?:内容|导读)：/.test(props.children[index]?.label ?? ''),
    index,
  }))
  return { stem, branches }
})

const activePath = computed(() => props.selectedChild === undefined
  ? undefined
  : branchPaths.value?.branches[props.selectedChild]?.path)

const lines = computed(() => {
  if (!branchPaths.value) return
  const { stem, branches } = branchPaths.value
  if (branches.length <= batchThreshold) return { stem, branches, batch: null }
  const paths = new Map<number, string[]>()
  for (const branch of branches) {
    const style = branch.summary ? 0 : (branch.index % 4) + 1
    const group = paths.get(style) ?? []
    if (!paths.has(style)) paths.set(style, group)
    group.push(branch.path)
  }
  const batch = {
    halo: branches.map(branch => branch.path).join(' '),
    strokes: [...paths].map(([style, group]) => ({ style, path: group.join(' ') })),
  }
  return { stem, branches: [], batch }
})
</script>

<template>
  <li class="tree-connections" aria-hidden="true" role="presentation">
    <svg ref="canvas" class="tree-connection-canvas" focusable="false">
      <template v-if="lines">
        <path v-if="lines.stem" class="tree-connection-stem" :d="lines.stem" />
        <template v-if="lines.batch">
          <path class="tree-connection-halo" :d="lines.batch.halo" />
          <path v-for="stroke in lines.batch.strokes" :key="stroke.style" class="tree-connection-branch is-batched"
            :class="stroke.style ? `branch-tone-${stroke.style}` : 'is-summary-connection'" :d="stroke.path" />
        </template>
        <!-- 先画完所有光晕再画线身：否则后一条线的光晕会盖住前面已画好的线。 -->
        <path v-for="branch in lines.branches" :key="`halo-${branch.index}`" class="tree-connection-halo" :d="branch.path" />
        <path
          v-for="branch in lines.branches"
          :key="branch.index"
          class="tree-connection-branch"
          :class="[`branch-tone-${(branch.index % 4) + 1}`, { 'is-summary-connection': branch.summary }]"
          pathLength="1"
          stroke-dasharray="1"
          :d="branch.path"
        />
        <g v-if="activePath" :key="selectedChild">
          <path class="tree-connection-halo is-active-halo" :d="activePath" />
          <path class="tree-connection-active" pathLength="1" stroke-dasharray="1" :d="activePath" />
        </g>
      </template>
    </svg>
  </li>
</template>
