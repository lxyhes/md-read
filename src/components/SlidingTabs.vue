<script setup lang="ts" generic="T extends string">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon, { type AppIconName } from './AppIcon.vue'

const props = defineProps<{
  label: string
  selected: T
  group?: boolean
  compact?: boolean
  vertical?: boolean
  applied?: T
  items: readonly { value: T; label: string; count?: number; icon?: AppIconName; disabled?: boolean; title?: string; shortcut?: string }[]
}>()
const emit = defineEmits<{ select: [value: T] }>()
const focusable = computed(() => {
  const selected = props.items.find(item => item.value === props.selected)
  return selected && !selected.disabled ? selected.value : props.items.find(item => !item.disabled)?.value
})
const track = ref<HTMLDivElement>()
let observer: ResizeObserver | undefined

function align() {
  const tab = track.value?.querySelector<HTMLButtonElement>('button.active')
  if (!tab || !track.value) return
  track.value.style.setProperty('--tab-x', tab.offsetLeft + 'px')
  track.value.style.setProperty('--tab-width', tab.offsetWidth + 'px')

  if (props.vertical) {
    track.value.style.setProperty('--tab-y', tab.offsetTop + 'px')
    track.value.style.setProperty('--tab-height', tab.offsetHeight + 'px')
    return
  }
  const list = track.value
  if (list.scrollWidth <= list.clientWidth) return
  const left = tab.offsetLeft - 3
  const right = tab.offsetLeft + tab.offsetWidth + 3
  if (left < list.scrollLeft) list.scrollLeft = left
  else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth
}

onMounted(() => {
  align()
  if (typeof ResizeObserver === 'undefined' || !track.value) return
  const resize = new ResizeObserver(align)
  resize.observe(track.value)
  track.value.querySelectorAll('button').forEach(button => resize.observe(button))
  observer = resize
})
onUnmounted(() => observer?.disconnect())
watch(() => props.selected, () => {
  track.value?.classList.add('has-switched')
  align()
}, { flush: 'post' })

function navigate(event: KeyboardEvent) {
  if (event.altKey || event.metaKey || event.ctrlKey || !track.value) return
  const buttons = [...track.value.querySelectorAll('button')].filter(button => !button.disabled)
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  const count = buttons.length
  if (!count) return
  let next: number
  switch (event.key) {
    case (props.vertical ? 'ArrowUp' : 'ArrowLeft'): next = (index + count - 1) % count; break
    case (props.vertical ? 'ArrowDown' : 'ArrowRight'): next = (index + 1) % count; break
    case 'Home': next = 0; break
    case 'End': next = count - 1; break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
  buttons[next].focus()
  buttons[next].click()
}
</script>

<template>
  <div ref="track" class="sliding-tabs" :class="{ compact, vertical }"
    :aria-orientation="vertical ? 'vertical' : undefined" :role="group ? 'group' : 'tablist'" :aria-label="label" @keydown="navigate">
    <button v-for="item in items" :key="item.value" type="button" :role="group ? undefined : 'tab'"
      :class="{ active: selected === item.value }" :aria-selected="group ? undefined : selected === item.value"
      :aria-pressed="group ? selected === item.value : undefined"
      :tabindex="item.value === focusable ? 0 : -1"
      :disabled="item.disabled" :aria-keyshortcuts="item.shortcut" :title="item.title"
      :aria-current="applied === item.value ? 'true' : undefined" @click="emit('select', item.value)">
      <AppIcon v-if="item.icon" :name="item.icon" :size="14" />{{ item.label }}
      <b v-if="item.count !== undefined">{{ item.count }}</b>
    </button>
  </div>
</template>

<style scoped>
.sliding-tabs {
  display: inline-flex;
  position: relative;
  isolation: isolate;
  padding: 3px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--ink) 8%, var(--surface));
}
.sliding-tabs::before {
  content: '';
  position: absolute;
  inset: 3px auto 3px 0;
  width: var(--tab-width, 0px);
  transform: translateX(var(--tab-x, 0px));
  border-radius: 6px;
  background: var(--surface-raised);
  box-shadow: 0 1px 3px rgb(0 0 0 / 12%);
  pointer-events: none;
}
.sliding-tabs.vertical { flex-direction: column; }
.sliding-tabs.vertical button { justify-content: flex-start; padding-block: 10px; }
.sliding-tabs.vertical::before {
  inset: 0 3px auto;
  width: auto;
  height: var(--tab-height, 0px);
  transform: translateY(var(--tab-y, 0px));
}
@media (prefers-reduced-motion: no-preference) {
  .sliding-tabs.has-switched::before { transition: transform 200ms cubic-bezier(.2,.8,.2,1), width 200ms ease-out, height 200ms ease-out; }
}
.sliding-tabs button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 12px;
  white-space: nowrap;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font: 500 13px var(--ui-font);
}
.sliding-tabs.compact button { min-height: 27px; gap: 4px; padding: 4px 7px; font-size: 12px; }
.sliding-tabs button b { color: var(--accent); font: 11px var(--mono); }
.sliding-tabs button:disabled { cursor: not-allowed; opacity: .45; }
.sliding-tabs button:is(:hover:not(:disabled), .active) { color: var(--ink); background: transparent; }
.sliding-tabs button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.sliding-tabs button[aria-current] { color: var(--accent); }
.sliding-tabs button[aria-current]::after {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
</style>
