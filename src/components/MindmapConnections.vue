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
  const joint = width / 2
  const first = rows[0]
  const last = rows[rows.length - 1]
  const radius = Math.min(5, joint, (last - first) / 2)
  const single = rows.length === 1
  const target = props.selectedChild === undefined ? undefined : rows[props.selectedChild]
  const direction = target === undefined ? 0 : Math.sign(target - center)
  const distance = target === undefined ? 0 : Math.abs(target - center)
  const atEnd = target === first || target === last
  const exit = atEnd ? radius : Math.min(radius, distance / 2)
  const turn = Math.min(radius, Math.max(0, distance - exit))
  const entry = target === undefined ? `M 0 ${center} H ${joint} ` : ''
  const stem = single ? ''
    : `${entry}M ${joint + radius} ${first} Q ${joint} ${first} ${joint} ${first + radius} V ${last - radius} Q ${joint} ${last} ${joint + radius} ${last}`
  const branches = rows.map((y, index) => ({
    path: single ? `M 0 ${y} H ${width}` : `M ${joint + (y === target ? exit : y === first || y === last ? radius : 0)} ${y} H ${width}`,
    summary: /^(?:内容|导读)：/.test(props.children[index]?.label ?? ''),
  }))
  let active = ''
  if (target !== undefined) {
    active = single || !distance ? `M 0 ${target} H ${width}` : `M 0 ${center} H ${joint - turn}`
    if (!single && distance) {
      if (turn) active += ` Q ${joint} ${center} ${joint} ${center + direction * turn}`
      active += ` V ${target - direction * exit} Q ${joint} ${target} ${joint + exit} ${target} H ${width}`
    }
  }
  return { stem, branches, active }
})
</script>

<template>
  <li class="tree-connections" aria-hidden="true" role="presentation">
    <svg ref="canvas" class="tree-connection-canvas" focusable="false">
      <template v-if="lines">
        <path v-if="lines.stem" class="tree-connection-stem" :d="lines.stem" />
        <path v-for="(branch, index) in lines.branches" :key="index" :class="{ 'is-summary-connection': branch.summary }" :d="branch.path" />
        <path v-if="lines.active" :key="selectedChild" class="tree-connection-active" :d="lines.active" />
      </template>
    </svg>
  </li>
</template>
