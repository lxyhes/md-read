<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{ expanded: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <button class="code-copy code-fold-toggle" type="button" :aria-expanded="expanded" @click.stop="$emit('toggle')">
    <AppIcon :name="expanded ? 'chevron-down' : 'chevron-right'" :size="12" aria-hidden="true" />
    {{ expanded ? '折叠代码' : '展开代码' }}
  </button>
</template>
