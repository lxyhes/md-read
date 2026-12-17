<script lang="ts">
import type { AiWebModel } from '../aiWebModels'
import type { Annotation, ReaderRegion, ThemeManifest } from '../types'

export interface ReaderMarkdownActions {
  openViewer: (region: ReaderRegion) => void
  copyImage: (region: ReaderRegion) => void
  toggleTask: (region: ReaderRegion) => void
  searchTerm: (request: { term: string; model: AiWebModel }) => void
  notify: (message: string) => void
}
</script>

<script setup lang="ts">
import RegionBlock from './RegionBlock.vue'
import TextSelectionSurface from './TextSelectionSurface.vue'

defineProps<{
  regions: readonly ReaderRegion[]
  activeRegionId?: string | null
  citedRegionId?: string
  focusedRegionId?: string | null
  focusDistances?: ReadonlyMap<string, number>
  annotations?: ReadonlyMap<string, Annotation[]>
  themeMode?: ThemeManifest['mode']
  themeKey: string
  treeExpansionRequest?: { open: boolean }
  aiPreviews?: readonly { id: AiWebModel['id'] }[]
  actions?: ReaderMarkdownActions
  virtualized?: boolean
  before?: number
  after?: number
}>()
const emit = defineEmits<{ focus: [region: ReaderRegion]; 'open-link': [url: string] }>()
</script>

<template>
  <TextSelectionSurface class="reader-markdown">
    <div class="regions-stack" :class="{ virtualized }">
      <div v-if="before" class="virtual-spacer" :style="{ height: `${before}px` }" aria-hidden="true" />
      <div class="virtual-regions">
        <RegionBlock v-for="region in regions" :key="region.id"
          v-memo="[region, citedRegionId === region.id, activeRegionId === region.id, focusedRegionId === region.id, focusDistances?.get(region.id), annotations?.get(region.id), themeKey, themeMode, treeExpansionRequest, aiPreviews, actions]"
          :class="{ 'citation-target': citedRegionId === region.id }"
          :region="region" :annotations="annotations?.get(region.id)" :focused="focusedRegionId === region.id"
          :active="activeRegionId === region.id" :focus-distance="focusDistances?.get(region.id)"
          :theme-mode="themeMode" :theme-key="themeKey" :tree-expansion-request="treeExpansionRequest" :ai-previews="aiPreviews"
          @focus="emit('focus', region)" @open-link="emit('open-link', $event)"
          @open-viewer="actions?.openViewer($event ?? region)" @copy-image="actions?.copyImage(region)"
          @search-term="actions?.searchTerm($event)" @toggle-task="actions?.toggleTask(region)"
          @code-copied="actions?.notify('代码已复制')" @math-copied="actions?.notify('MathML 已复制')"
          @math-copy-failed="actions?.notify('复制 MathML 失败，请检查剪贴板权限')" />
      </div>
      <div v-if="after" class="virtual-spacer" :style="{ height: `${after}px` }" aria-hidden="true" />
    </div>
  </TextSelectionSurface>
</template>
