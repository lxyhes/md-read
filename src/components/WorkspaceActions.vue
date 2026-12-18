<script setup lang="ts">
import { ref, watch } from 'vue'
import { Popover } from 'ant-design-vue'
import type { MoyueTheme } from '../types'
import IconButton from './IconButton.vue'
import AppIcon from './AppIcon.vue'

defineProps<{ focused: boolean; fullscreen: boolean; themes: MoyueTheme[]; activeThemeId: string }>()
const emit = defineEmits<{ focus: []; themes: []; fullscreen: []; apply: [theme: MoyueTheme] }>()
const open = ref(false)
const panel = ref<HTMLElement>()
const trigger = ref<InstanceType<typeof IconButton>>()
const captions: Record<string, string> = {
  'quiet-moss': '暖灰纸色 · 苔绿标记',
  'paper-white': '明亮白纸 · 青绿强调',
  'bamboo-shadow': '冷白宣纸 · 灰青竹影',
  'clear-margin': '素白底色 · 黑灰文字',
  'sketch-notebook': '点阵纸张 · 薄荷手绘',
}

watch([open, panel], ([visible, element], _, cleanup) => {
  if (!visible || !element) return
  // The popover mounts offscreen before Ant finishes positioning it.
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return
    observer.disconnect()
    const current = element.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? element.querySelector<HTMLButtonElement>('.theme-options button')
    current?.focus({ preventScroll: true })
    current?.scrollIntoView({ block: 'nearest' })
  })
  observer.observe(element)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })

function closePicker() {
  open.value = false
  trigger.value?.$el.focus({ preventScroll: true })
}

function moveFocus(event: KeyboardEvent) {
  const items = Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('.theme-options button') ?? [])
  if (!items.length) return
  const index = items.indexOf(event.target as HTMLButtonElement)
  const step = event.key === 'ArrowDown' ? 1 : -1
  items[index < 0 ? 0 : (index + step + items.length) % items.length].focus()
}
</script>

<template>
  <div class="top-actions">
    <IconButton icon="focus" label="专注阅读" :active="focused" @click="emit('focus')" />
    <Popover v-model:open="open" trigger="click" placement="bottomRight">
      <IconButton ref="trigger" icon="palette" label="切换主题" :active="open" :aria-expanded="open" @keydown.esc.stop="open = false" />
      <template #content>
        <div ref="panel" class="quick-themes" role="group" aria-label="阅读主题" @keydown.esc.stop="closePicker" @keydown.down.prevent.stop="moveFocus" @keydown.up.prevent.stop="moveFocus">
          <header>
            <strong>阅读主题</strong>
            <button type="button" @click="open = false; emit('themes')">管理主题</button>
          </header>
          <div class="theme-options">
            <button v-for="theme in themes" :key="theme.manifest.id" type="button"
              :aria-pressed="theme.manifest.id === activeThemeId"
              @click="closePicker(); emit('apply', theme)">
              <svg viewBox="0 0 60 42" aria-hidden="true" :style="{ background: theme.tokens.color.surface, color: theme.tokens.color.accent, borderColor: theme.tokens.color.border }">
                <g v-if="theme.manifest.id === 'quiet-moss'" fill="currentColor">
                  <circle cx="42" cy="12" r="6" opacity=".42"/>
                  <path d="M0 22 Q14 12 32 25 T60 20 V42 H0Z" opacity=".32"/>
                  <path d="M0 35 Q18 35 32 26 T60 23 V42 H0Z" opacity=".85"/>
                  <path d="M0 26 Q20 27 43 42 H0Z"/>
                </g>
                <g v-else-if="theme.manifest.id === 'bamboo-shadow'" fill="currentColor">
                  <path d="M8 44 Q18 14 50 2 M22 21 Q19 12 20 2 M28 16 L53 15" fill="none" stroke="currentColor"/>
                  <path d="M22 21 Q7 22 5 36 Q17 31 22 21 M21 16 Q7 13 4 2 Q17 7 21 16 M33 16 Q34 31 44 37 Q43 22 33 16 M41 15 Q51 15 59 27 Q45 23 41 15 M34 9 Q42 1 59 5 Q45 11 34 9"/>
                </g>
                <g v-else-if="theme.manifest.id === 'sketch-notebook'" stroke="currentColor" fill="none">
                  <path v-for="y in 6" :key="y" :d="'M3 '+(y*7-3)+'h55'" stroke-dasharray="1 6" opacity=".35"/>
                  <path d="M13 33 Q31 31 43 8 M22 31 Q9 10 26 26 M30 24 Q25 1 35 19 M31 24 Q54 18 43 26 Q37 28 31 24" stroke-width="1.7" stroke-linecap="round"/>
                </g>
                <g v-else-if="theme.manifest.id === 'clear-margin'" stroke="currentColor">
                  <path d="M13 5V37" opacity=".23"/><path d="M19 12H37" stroke-width="3"/>
                  <path d="M19 20H49 M19 25H49 M19 30H41"/>
                </g>
                <g v-else fill="currentColor">
                  <path d="M9 10 Q20 7 29 12 V34 Q20 29 9 32Z M51 10 Q40 7 31 12 V34 Q40 29 51 32Z" opacity=".18"/>
                  <path d="M9 10 Q20 7 30 12 Q40 7 51 10 V32 Q40 29 30 34 Q20 29 9 32Z M30 12V34" fill="none" stroke="currentColor"/>
                  <path d="M40 9H45V22L42 19L40 22Z"/>
                </g>
              </svg>
              <span>{{ theme.manifest.name }}<small>{{ captions[theme.manifest.id] ?? (theme.manifest.mode === 'dark' ? '深色主题' : '浅色主题') }}</small></span>
              <i v-if="theme.manifest.id === activeThemeId" aria-hidden="true"><AppIcon name="check" :size="12" /></i>
            </button>
          </div>
        </div>
      </template>
    </Popover>
    <IconButton :icon="fullscreen ? 'fullscreen-exit' : 'fullscreen'" :active="fullscreen" :label="fullscreen ? '退出全屏' : '全屏'" @click="emit('fullscreen')" />
  </div>
</template>

<style scoped>
.quick-themes { width: min(274px, calc(100vw - 48px)); color: var(--ink); }
.quick-themes button { cursor: pointer; background: transparent; border: 0; color: inherit; }
.quick-themes header { display: flex; align-items: center; justify-content: space-between; padding: 0 8px 8px; font-size: 15px; }
.quick-themes header button { padding: 6px 0 6px 10px; color: var(--accent); font-size: 12px; }
.quick-themes header button:hover { text-decoration: underline; }
.theme-options { display: grid; gap: 4px; max-height: min(400px, 60vh); overflow: auto; overscroll-behavior: contain; }
.theme-options button {
  display: grid;
  grid-template-columns: 60px minmax(0, 1fr) 18px;
  align-items: center;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 9px;
  font: 500 14px/21px var(--ui-font);
  text-align: left;
  overflow-wrap: anywhere;
}
.theme-options button > svg { width: 60px; border-radius: 6px; border: 1px solid; }
.theme-options small { display: block; font: 12px/18px var(--ui-font); color: color-mix(in srgb, var(--ink) 72%, transparent); }
.theme-options i { display: grid; place-items: center; height: 18px; border-radius: 50%; background: var(--accent); color: var(--surface-raised); }
.theme-options button:hover { background: color-mix(in srgb, currentColor 6%, transparent); }
.theme-options button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 12%, transparent); font-weight: 600; }
.quick-themes button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
@media (prefers-reduced-motion: no-preference) {
  .theme-options button { transition: background-color 150ms ease; }
}
</style>
