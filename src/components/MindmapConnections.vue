<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AsciiTreeNode } from '../asciiDiagram'

const props = defineProps<{ children: AsciiTreeNode[]; selectedChild?: number }>()
const canvas = ref<SVGSVGElement | null>(null)
const geometry = ref({ width: 0, height: 0, rows: [] as number[] })

watch([canvas, () => props.children], ([svg], _, onCleanup) => {
  const list = svg?.parentElement?.parentElement
  if (!svg || !list) return
  const rows = [...list.querySelectorAll<HTMLElement>(':scope > .tree-item')]
  const measure = () => {
    const bounds = svg.getBoundingClientRect()
    const { clientWidth: width, clientHeight: height } = svg
    if (!width || !height || !bounds.height) return
    geometry.value = {
      width,
      height,
      rows: rows.map(row => {
        const rect = row.getBoundingClientRect()
        return (rect.top + rect.height / 2 - bounds.top) * height / bounds.height
      }),
    }
  }
  measure()
  if (typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(measure)
  observer.observe(svg)
  for (const row of rows) observer.observe(row, { box: 'border-box' })
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })

const lines = computed(() => {
  const { width, height, rows } = geometry.value
  if (!rows.length) return
  const center = height / 2
  const single = rows.length === 1
  const step = Math.min(11, 40 / rows.length)
  const origin = (index: number) => center + (index - (rows.length - 1) / 2) * step
  const origins = rows.map((_, index) => origin(index))
  const pathFor = (y: number, index: number) => {
    const start = origin(index)
    if (single) return `M 0 ${y} H ${width}`
    const distance = y - start
    if (Math.abs(distance) < width * 1.1) {
      return `M 0 ${start} C ${width * 0.45} ${start}, ${width * 0.62} ${y}, ${width} ${y}`
    }
    const bend = rows.length > 1 ? width * (0.24 + 0.52 * index / (rows.length - 1)) : width * 0.5
    const radius = Math.min(10, Math.abs(distance) / 2, width * 0.18)
    const direction = Math.sign(distance)
    return `M 0 ${start} H ${bend - radius} Q ${bend} ${start} ${bend} ${start + direction * radius} V ${y - direction * radius} Q ${bend} ${y} ${bend + radius} ${y} H ${width}`
  }
  const stem = single ? '' : `M 0 ${Math.min(...origins)} V ${Math.max(...origins)}`
  const branches = rows.map((y, index) => ({
    path: pathFor(y, index),
    summary: /^(?:内容|导读)：/.test(props.children[index]?.label ?? ''),
    index,
  }))
  const target = props.selectedChild === undefined ? undefined : rows[props.selectedChild]
  const active = target === undefined ? '' : pathFor(target, props.selectedChild ?? 0)
  return { stem, branches, active }
})
</script>

<template>
  <li class="tree-connections" aria-hidden="true" role="presentation">
    <svg ref="canvas" class="tree-connection-canvas" focusable="false">
      <template v-if="lines">
        <path v-if="lines.stem" class="tree-connection-stem" :d="lines.stem" />
        <!-- 先画完所有光晕再画线身：否则后一条线的光晕会盖住前面已画好的线。 -->
        <path v-for="branch in lines.branches" :key="`halo-${branch.index}`" class="tree-connection-halo" :d="branch.path" />
        <path
          v-for="branch in lines.branches"
          :key="branch.index"
          class="tree-connection-branch"
          :class="[`branch-tone-${(branch.index % 4) + 1}`, { 'is-summary-connection': branch.summary }]"
          :style="{ '--branch-index': branch.index }"
          pathLength="1"
          stroke-dasharray="1"
          :d="branch.path"
        />
        <g v-if="lines.active" :key="selectedChild">
          <path class="tree-connection-halo is-active-halo" :d="lines.active" />
          <path class="tree-connection-active" pathLength="1" stroke-dasharray="1" :d="lines.active" />
        </g>
      </template>
    </svg>
  </li>
</template>
