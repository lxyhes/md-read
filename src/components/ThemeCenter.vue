<script setup lang="ts">
import { computed, ref } from 'vue'
import Button from './AppButton.vue'
import Input from './AppInput.vue'
import { SelectOption as Option } from 'ant-design-vue'
import Select from './AppSelect.vue'
import { exportTheme, importTheme } from '../themes'
import type { MoyueTheme } from '../types'
import ThemeEditor from './ThemeEditor.vue'
import ThemePicker from './ThemePicker.vue'
import AppIcon from './AppIcon.vue'
import SlidingTabs from './SlidingTabs.vue'

const props = defineProps<{
  themes: MoyueTheme[]
  activeThemeId: string
  activeTheme: MoyueTheme
}>()
const emit = defineEmits<{
  apply: [theme: MoyueTheme]
  install: [theme: MoyueTheme]
  notify: [message: string]
}>()

const themeCategories = [
  { value: 'official', label: '官方主题', icon: 'palette' },
  { value: 'mine', label: '我的主题', icon: 'edit' },
] as const
const appliedCategory = computed(() => props.activeTheme.builtIn === false ? 'mine' : 'official')
const themeTab = ref<'official' | 'mine'>('official')
const themeSearch = ref('')
const themeModeFilter = ref<'all' | 'dark' | 'light'>('all')
const themeDraft = ref<MoyueTheme | null>(JSON.parse(JSON.stringify(props.activeTheme)) as MoyueTheme)
const themeInput = ref<HTMLInputElement | null>(null)

const filteredThemes = computed(() => {
  const needle = themeSearch.value.trim().toLowerCase()
  return props.themes.filter((theme) => {
    const matchesTab = themeTab.value === 'official' ? theme.builtIn !== false : theme.builtIn === false
    const matchesMode = themeModeFilter.value === 'all' || theme.manifest.mode === themeModeFilter.value
    return matchesTab && matchesMode && (!needle || `${theme.manifest.name} ${theme.manifest.description ?? ''} ${theme.manifest.author}`.toLowerCase().includes(needle))
  })
})

function clone(theme: MoyueTheme): MoyueTheme { return JSON.parse(JSON.stringify(theme)) as MoyueTheme }
function startThemeEdit(theme: MoyueTheme) { themeDraft.value = clone(theme) }
function createCustomTheme() {
  const base = clone(props.activeTheme)
  startThemeEdit({
    ...base,
    builtIn: false,
    manifest: { ...base.manifest, id: `custom-${Date.now()}`, name: '未命名主题', version: '0.1.0', author: '我' },
  })
}
function applyDraft(theme: MoyueTheme) { emit('apply', theme) }
function saveDraft(theme: MoyueTheme) { emit('install', theme); emit('apply', theme); emit('notify', '主题已应用') }
function downloadTheme() {
  if (!themeDraft.value) return
  const url = URL.createObjectURL(exportTheme(themeDraft.value))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${themeDraft.value.manifest.id}.moyue-theme`
  anchor.click()
  URL.revokeObjectURL(url)
  emit('notify', '主题包已导出')
}
async function onThemeFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const theme = { ...(await importTheme(file)), builtIn: false }
    emit('install', theme)
    startThemeEdit(theme)
    emit('notify', '主题包已安装')
  } catch (error) {
    emit('notify', error instanceof Error ? error.message : '主题包无效')
  } finally { input.value = '' }
}
</script>

<template>
  <section class="page themes-page">
    <div class="page-heading">
      <div><h1>主题中心</h1><p class="theme-page-lede">先选一种主题，再调整颜色与组件样式。</p></div>
      <div class="toolbar-actions">
        <input ref="themeInput" type="file" accept=".moyue-theme,.zip" hidden @change="onThemeFile" />
        <Button class="ghost-button" type="secondary" @click="themeInput?.click()"><template #icon><AppIcon name="upload" :size="14" /></template>导入主题包</Button>
        <Button class="primary-button" type="primary" :disabled="!themeDraft" @click="downloadTheme"><template #icon><AppIcon name="download" :size="14" /></template>导出当前主题</Button>
      </div>
    </div>
    <div class="theme-center-toolbar">
      <SlidingTabs label="主题分类" :selected="themeTab" :applied="appliedCategory"
        :items="themeCategories" @select="themeTab = $event" />
      <label class="theme-search"><AppIcon name="search" :size="14" /><Input v-model="themeSearch" placeholder="搜索主题、风格、作者…" allow-clear /></label>
      <Select v-model:value="themeModeFilter" class="theme-filter" label="主题风格">
        <Option value="all">全部风格</Option>
        <Option value="dark">深色阅读</Option>
        <Option value="light">浅色阅读</Option>
      </Select>
    </div>
    <div v-if="themeTab !== appliedCategory" class="theme-status" role="status">
      当前使用「{{ activeTheme.manifest.name }}」，浏览其他分类不会切换主题。
    </div>
    <div class="theme-layout">
      <div class="theme-gallery">
        <ThemePicker :themes="filteredThemes" :selected-theme-id="themeDraft?.manifest.id ?? props.activeThemeId" @select="startThemeEdit" />
        <button class="theme-card create-theme" type="button" @click="createCustomTheme"><span><AppIcon name="plus" :size="22" /></span><small>创建新主题</small></button>
      </div>
      <ThemeEditor v-if="themeDraft" v-model="themeDraft" @preview="applyDraft" @apply="saveDraft" />
      <div v-else class="theme-empty-state"><span><AppIcon name="palette" :size="24" /></span><strong>选择一个主题</strong><small>选择后可编辑颜色、宽度和字号</small></div>
    </div>
  </section>
</template>

<style scoped>
.themes-page .theme-center-toolbar { margin-bottom: 0; }
.theme-status {
  max-width: 1120px;
  margin: 0 auto;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--app-bg);
  color: var(--ink);
  font: 13px/1.5 var(--ui-font);
}
.theme-center-toolbar .sliding-tabs :deep(button) { min-width: 112px; }
</style>
