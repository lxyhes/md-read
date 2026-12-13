<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ labels: string[] }>()
const index = defineModel<number>({ required: true })
const input = ref<HTMLInputElement>()
const max = computed(() => props.labels.length - 1)
const position = ref<number>()
const progress = computed(() => position.value ?? index.value / max.value)
const preview = computed(() => Math.round(progress.value * max.value))
let drag: { id: number; start: number; travel: number } | undefined

function begin(event: PointerEvent) {
  if (drag || event.button !== 0 || !input.value) return
  const el = input.value
  const bounds = el.getBoundingClientRect()
  // The thumb center travels between the two rounded ends of the track.
  const travel = bounds.width - bounds.height
  if (travel <= 0) return
  el.focus({ preventScroll: true })
  el.setPointerCapture(event.pointerId)
  const start = bounds.left + bounds.height / 2
  const offset = event.clientX - start - progress.value * travel
  drag = { id: event.pointerId, start: start + (Math.abs(offset) <= bounds.height / 2 ? offset : 0), travel }
  move(event)
}

function move(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  position.value = Math.min(1, Math.max(0, (event.clientX - drag.start) / drag.travel))
}

function finish(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  if (event.type === 'pointerup') {
    move(event)
    index.value = preview.value
  }
  drag = undefined
  position.value = undefined
}

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <slot :label="labels[preview]" />
  <div class="reasoning-track" :class="{ dragging: position !== undefined }" :style="{ '--progress': progress, '--steps': max }">
    <div class="reasoning-fill" />
    <div class="reasoning-thumb" />
    <input id="knowledge-reasoning-range" ref="input" v-model.number="index" type="range" min="0" :max="max" step="1"
      :aria-valuetext="labels[index]" @pointerdown.prevent="begin" @pointermove="move"
      @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish" />
  </div>
</template>

<style scoped>
.reasoning-track {
  position: relative;
  height: 24px;
  border-radius: 99px;
  overflow: hidden;
  background: color-mix(in srgb, var(--ink) 10%, var(--surface-raised));
  box-shadow: inset 0 0 0 1px #00000008;
}
.reasoning-track:has(:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.reasoning-track input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  touch-action: none;
  cursor: pointer;
}
.reasoning-fill, .reasoning-thumb {
  position: absolute;
  inset: 0 12px;
  transform: translateX(calc(var(--progress) * 100%));
}
.reasoning-fill::before {
  content: '';
  position: absolute;
  inset: 0 100% 0 -120%;
  background: var(--accent);
}
.reasoning-track::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: radial-gradient(circle at 12px 50%, color-mix(in srgb, var(--muted) 48%, white) 2px, transparent 2.5px) 0 0 / calc((100% - 24px) / var(--steps)) 100%;
}
.reasoning-thumb { z-index: 2; pointer-events: none; }
.reasoning-thumb::before {
  content: '';
  position: absolute;
  top: 2px;
  left: -10px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: white;
  box-shadow: 0 1px 4px #0004;
}
@media (prefers-reduced-motion: no-preference) {
  .reasoning-track:not(.dragging) :is(.reasoning-fill, .reasoning-thumb) {
    transition: transform 160ms cubic-bezier(.2,.8,.2,1);
  }
}
</style>
