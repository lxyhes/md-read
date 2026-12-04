<script setup lang="ts">
import { webResourceGroups } from '../webResourceSites'
import GroupedSiteMenu from './GroupedSiteMenu.vue'

const emit = defineEmits<{ select: [site: { name: string; url: string }] }>()
</script>

<template>
  <GroupedSiteMenu label="AI 工具与资讯" :groups="webResourceGroups" @select="emit('select', $event)" />
</template>
