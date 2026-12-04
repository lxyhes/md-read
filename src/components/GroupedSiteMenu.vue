<script setup lang="ts" generic="Site extends { name: string; url: string; logo: string }">
import { shallowRef } from 'vue'
import AppDropdown from './AppDropdown.vue'

const props = defineProps<{
  label: string
  groups: readonly { name: string; sites: readonly Site[] }[]
  status?: (site: Site) => string | undefined
}>()
const emit = defineEmits<{ select: [site: Site] }>()
const activeGroup = shallowRef(props.groups[0])
</script>

<template>
  <AppDropdown panel-class="web-resources-menu" popup-container=".reader-main-column" position="br"
    focus-on-open initial-focus='.web-resource-category[aria-pressed="true"]'>
    <template #default="{ open }">
      <button type="button" :aria-expanded="open" @keydown.enter.stop>{{ props.label }}</button>
    </template>
    <template #menu>
      <div class="web-resource-categories" :style="{ '--category-count': props.groups.length }" role="group" aria-label="分类">
        <button v-for="group in props.groups" :key="group.name" type="button" class="web-resource-category"
          :aria-pressed="activeGroup === group" data-submenu-trigger="true" @keydown.enter.stop @click="activeGroup = group">
          {{ group.name }}
        </button>
      </div>
      <div class="web-resource-grid" role="group" :aria-label="activeGroup.name">
        <button v-for="site in activeGroup.sites" :key="site.url" type="button" class="web-site-option" :title="site.name"
          @keydown.enter.stop @click="emit('select', site)">
          <img :src="site.logo" alt="" width="26" height="26" />
          <span>{{ site.name }}</span>
          <small v-if="props.status" class="web-site-status">{{ props.status(site) }}</small>
        </button>
      </div>
    </template>
  </AppDropdown>
</template>

<style scoped>
:global(.reader-main-column:has(.web-resources-menu)) { position: relative; }

:global(.web-resources-menu) {
  box-sizing: border-box;
  width: min(490px, calc(100cqi - 12px), calc(100vw - 20px));
  max-height: 70vh;
  overflow-y: auto;
  padding: 9px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface-raised);
  color: var(--ink);
  box-shadow: 0 12px 30px rgb(0 0 0 / 16%);
  font: 12px/1.3 var(--ui-font);
}

.web-resource-categories, .web-resource-grid { display: grid; gap: 6px; }
.web-resource-categories {
  grid-template-columns: repeat(var(--category-count), minmax(0, 1fr));
  margin-bottom: 8px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
.web-resource-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.web-resource-category, .web-site-option {
  min-width: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.web-resource-category { min-height: 32px; padding: 4px 2px; color: var(--muted); }
.web-resource-category[aria-pressed='true'] { border-color: var(--border); background: var(--accent-soft); color: var(--ink); font-weight: 600; }
.web-site-option {
  display: grid;
  grid-template-rows: 26px 2.6em;
  justify-items: center;
  align-items: center;
  gap: 4px;
  padding: 7px 4px 4px;
  border-color: var(--border);
  background: var(--surface);
}
.web-site-option img { border-radius: 6px; background: #fff; object-fit: contain; }
.web-site-option span { display: -webkit-box; overflow: hidden; text-align: center; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.web-site-option:has(.web-site-status) { grid-template-rows: 26px 2.6em 12px; }
.web-site-status { color: var(--muted); font-size: 10px; line-height: 12px; }
.web-resource-category:hover, .web-site-option:hover { background: var(--accent-soft); color: var(--ink); }
.web-resource-category:focus-visible, .web-site-option:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
</style>
