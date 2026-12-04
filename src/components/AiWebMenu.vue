<script setup lang="ts">
import { aiWebModelGroups, type AiWebModel } from '../aiWebModels'
import AppDropdown from './AppDropdown.vue'
import AppIcon from './AppIcon.vue'
import GroupedSiteMenu from './GroupedSiteMenu.vue'

const props = defineProps<{
  previews: readonly { id: AiWebModel['id'] }[]
  forSelection?: boolean
  searchTerm?: string
}>()
const emit = defineEmits<{ select: [model: AiWebModel] }>()
const groups = aiWebModelGroups.map(({ name, models }) => ({ name, sites: models }))

function modelStatus(model: AiWebModel) {
  if (props.previews.some(({ id }) => id === model.id)) return '已打开'
}
</script>

<template>
  <GroupedSiteMenu v-if="!props.forSelection && !props.searchTerm" label="打开 AI" :groups="groups" :status="modelStatus"
    @select="emit('select', $event)" />
  <AppDropdown v-else :panel-class="props.forSelection ? 'ai-web-menu selection-ai-menu' : 'ai-web-menu'"
    position="bl" focus-on-open initial-focus="button">
    <template #default="{ open }">
      <button type="button" :class="{ 'wechat-search-term': props.searchTerm }" :aria-expanded="open"
        :aria-label="props.searchTerm ? `选择 AI 搜索 ${props.searchTerm}` : undefined"
        @keydown.enter.stop>
        <span>{{ props.searchTerm ?? '问 AI' }}</span>
        <AppIcon v-if="props.searchTerm" name="search" :size="13" class="wechat-search-icon" />
      </button>
    </template>
    <template #menu>
      <template v-for="group in aiWebModelGroups" :key="group.name">
        <div class="ai-web-group-label">{{ group.name }}</div>
        <button v-for="model in group.models" :key="model.id" type="button" class="ai-web-option"
          @keydown.enter.stop @click="emit('select', model)">
          <img :src="model.logo" alt="" width="28" height="28" />
          <span>{{ model.name }}</span>
          <small v-if="modelStatus(model)">已打开</small>
        </button>
      </template>
    </template>
  </AppDropdown>
</template>

<style scoped>
.wechat-search-icon {
  margin-inline-start: 0.25em;
  color: var(--accent);
  translate: 0 -0.14em;
}

:global(.ai-web-menu) {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  width: min(328px, calc(100vw - 24px));
  max-height: min(70vh, 420px);
  overflow-y: auto;
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-raised);
  box-shadow: 0 12px 28px rgb(0 0 0 / 14%);
}

.ai-web-option {
  display: grid;
  grid-template-rows: 28px auto 13px;
  justify-items: center;
  align-items: center;
  gap: 3px;
  padding: 8px 4px 5px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink);
  font: 500 12px/1.3 var(--ui-font);
  text-align: center;
  cursor: pointer;
}

.ai-web-group-label {
  grid-column: 1 / -1;
  padding: 4px 6px 0;
  color: var(--muted);
  font: 500 11px/1.4 var(--ui-font);
}

.ai-web-option:has(small),
.ai-web-option:hover {
  background: var(--accent-soft);
}

.ai-web-option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.ai-web-option img {
  display: block;
  border-radius: 5px;
  object-fit: contain;
}

.ai-web-option small {
  color: var(--muted);
  font-size: 10px;
}
</style>
