<script setup lang="ts">
import IconButton from './IconButton.vue'

defineProps<{ focused: boolean; fullscreen: boolean }>()
const emit = defineEmits<{ focus: []; themes: []; fullscreen: [] }>()
</script>

<template>
  <div class="top-actions">
    <IconButton icon="focus" label="专注阅读" :active="focused" @click="emit('focus')" />
    <IconButton icon="palette" label="切换主题" @click="emit('themes')" />
    <IconButton :icon="fullscreen ? 'fullscreen-exit' : 'fullscreen'" :active="fullscreen" :label="fullscreen ? '退出全屏' : '全屏'" @click="emit('fullscreen')" />
  </div>
</template>
