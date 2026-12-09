<script setup lang="ts">
import AppIcon, { type AppIconName } from './AppIcon.vue'

withDefaults(defineProps<{ icon: AppIconName; iconSize?: number; title: string; description: string }>(), { iconSize: 24 })
</script>

<template>
  <div>
    <AppIcon :name="icon" :size="iconSize" />
    <strong>{{ title }}</strong>
    <span>{{ description }}</span>
    <slot />
  </div>
</template>
