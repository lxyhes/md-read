import { ref, watch, type Ref } from 'vue'

export const focusPapers = [
  { id: 'theme', label: '随主题' },
  { id: 'warm', label: '暖白' },
  { id: 'cream', label: '米黄' },
  { id: 'gray', label: '浅灰' },
] as const

export function useFocusReading(active: Ref<boolean>, autoHide: Ref<boolean>, heading: Ref<string | undefined>) {
  const quiet = ref(false)
  const chapter = ref('')
  let idle: number | undefined
  function wake() {
    if (!active.value || !autoHide.value) return
    quiet.value = false
    window.clearTimeout(idle)
    idle = window.setTimeout(() => { quiet.value = true }, 3000)
  }
  function reading() {
    if (!active.value || !autoHide.value) return
    window.clearTimeout(idle)
    quiet.value = true
  }
  watch([active, autoHide], (_, __, cleanup) => {
    quiet.value = false
    wake()
    cleanup(() => window.clearTimeout(idle))
  }, { immediate: true })
  watch([active, heading], ([enabled, title], [wasEnabled, previous], cleanup) => {
    chapter.value = ''
    if (!enabled || !wasEnabled || !title || previous === title) return
    chapter.value = title
    const timer = window.setTimeout(() => { chapter.value = '' }, 1800)
    cleanup(() => window.clearTimeout(timer))
  })
  return { quiet, chapter, wake, reading }
}
