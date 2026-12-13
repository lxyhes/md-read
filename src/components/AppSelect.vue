<script setup lang="ts">
import { useId } from 'vue'
import AppIcon from './AppIcon.vue'
import { Select } from 'ant-design-vue'

defineOptions({ inheritAttrs: false })
defineProps<{ label: string }>()
const id = useId()
</script>

<template>
  <label class="control-label" :for="id">{{ label }}</label>
  <Select v-bind="$attrs" :id="id" class="moyue-select" :bordered="false">
    <template #suffixIcon><AppIcon name="chevron-down" :size="12" /></template>
    <slot />
  </Select>
</template>

<style scoped>
.moyue-select.ant-select-open :deep(.app-caret) { transform: rotate(180deg); }
.control-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
