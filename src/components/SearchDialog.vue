<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from './AppIcon.vue'
import AppInput from './AppInput.vue'

const props = defineProps<{
  label: string
  inputLabel: string
  inputClass: string
  placeholder: string
  panelClass: string
  resultCount: number
}>()
const query = defineModel<string>('query', { required: true })
const selectedIndex = defineModel<number>('selectedIndex', { required: true })
const emit = defineEmits<{ close: []; choose: [index: number] }>()
const panel = ref<HTMLElement>()
const input = ref<InstanceType<typeof AppInput>>()

function trapFocus(event: KeyboardEvent) {
  const dialog = panel.value
  if (!dialog) return
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>('input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'))
    .filter(element => element.offsetParent !== null)
  const first = controls[0]
  const last = controls.at(-1)
  const active = document.activeElement
  if (!first || !dialog.contains(active) || active === (event.shiftKey ? first : last)) {
    event.preventDefault()
    ;((event.shiftKey ? last : first) ?? dialog).focus()
  }
}

function navigate(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  switch (event.key) {
    case 'Escape': emit('close'); break
    case 'ArrowDown': selectedIndex.value = Math.min(Math.max(0, props.resultCount - 1), selectedIndex.value + 1); break
    case 'ArrowUp': selectedIndex.value = Math.max(0, selectedIndex.value - 1); break
    case 'Enter':
      if (selectedIndex.value < props.resultCount) emit('choose', selectedIndex.value)
      break
    default: return
  }
  event.preventDefault()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab') trapFocus(event)
  else navigate(event)
}

defineExpose({ focus: () => input.value?.focus(), navigate })
</script>

<template>
  <div class="overlay search-overlay" @click.self="emit('close')">
    <div ref="panel" class="search-dialog" :class="panelClass" role="dialog" aria-modal="true" :aria-label="label" tabindex="-1" @keydown="onKeydown">
      <div class="search-input-row">
        <AppIcon name="search" :size="17" />
        <AppInput ref="input" v-model="query" :class="inputClass" allow-clear :input-attrs="{ autofocus: true, 'aria-label': inputLabel }" :placeholder="placeholder" />
        <kbd>ESC</kbd>
      </div>
      <slot />
    </div>
  </div>
</template>
