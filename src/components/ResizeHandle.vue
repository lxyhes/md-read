<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue'

const props = withDefaults(defineProps<{
  value: number
  min: number
  max: number
  step?: number
  resetValue?: number
  unit?: 'percent' | 'px'
  reverse?: boolean
  track?: (handle: HTMLElement) => { width: number; origin?: number }
  collapseBelow?: number
}>(), { step: 2, unit: 'percent' })
const emit = defineEmits<{ resize: [value: number]; dragging: [active: boolean]; commit: []; collapse: [] }>()
const drag = shallowRef<{ handle: HTMLElement; pointerId: number; startX: number; value: number; scale: number; origin?: number }>()

function resize(value: number) {
  emit('resize', Math.min(props.max, Math.max(props.min, value)))
}

function move(event: PointerEvent) {
  const start = drag.value
  if (start?.pointerId !== event.pointerId) return
  const value = start.origin === undefined
    ? start.value + (event.clientX - start.startX) * start.scale
    : (event.clientX - start.origin) * start.scale
  if (props.collapseBelow !== undefined && value < props.collapseBelow) {
    stop()
    emit('collapse')
  } else resize(value)
}

function stop(event?: PointerEvent) {
  const start = drag.value
  if (!start || (event && event.pointerId !== start.pointerId)) return
  drag.value = undefined
  window.removeEventListener('pointermove', move)
  window.removeEventListener('pointerup', stop)
  window.removeEventListener('pointercancel', stop)
  if (start.handle.hasPointerCapture?.(start.pointerId)) start.handle.releasePointerCapture(start.pointerId)
  emit('dragging', false)
  emit('commit')
}

function start(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || drag.value) return
  const handle = event.currentTarget as HTMLElement
  const { width, origin } = props.track?.(handle) ?? { width: (handle.parentElement?.clientWidth ?? 0) - handle.offsetWidth }
  if (props.unit === 'percent' && width <= 0) return
  event.preventDefault()
  if (origin === undefined) handle.focus({ preventScroll: true })
  handle.setPointerCapture?.(event.pointerId)
  const scale = (props.unit === 'px' ? 1 : 100 / width) * (props.reverse ? -1 : 1)
  drag.value = { handle, pointerId: event.pointerId, startX: event.clientX, value: props.value, scale, origin }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
  emit('dragging', true)
  if (origin !== undefined) move(event)
}

function onKeydown(event: KeyboardEvent) {
  const step = props.reverse ? -props.step : props.step
  switch (event.key) {
    case 'ArrowLeft': resize(props.value - step); break
    case 'ArrowRight': resize(props.value + step); break
    case 'Home': resize(props.min); break
    case 'End': resize(props.max); break
    case 'Enter':
      if (props.collapseBelow === undefined) return
      emit('collapse')
      break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
  emit('commit')
}

function reset() {
  if (props.resetValue === undefined) return
  resize(props.resetValue)
  emit('commit')
}

onBeforeUnmount(() => stop())
</script>

<template>
  <div role="separator" tabindex="0" aria-orientation="vertical" :class="{ 'is-dragging': drag }"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="Math.round(value)"
    @pointerdown="start" @lostpointercapture="stop" @keydown="onKeydown"
    @dblclick="reset">
    <slot />
  </div>
</template>
