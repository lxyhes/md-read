import { nextTick, onUnmounted, ref, watch, type Ref } from 'vue'

export function useOutlinePanel(view: Readonly<Ref<string>>, readerSidebarAvailable: Readonly<Ref<boolean>>, editorOpen: Readonly<Ref<boolean>>) {
  const outlinePanelMinWidth = 170
  const outlinePanelMaxWidth = 380
  const outlinePanelDefaultWidth = typeof window !== 'undefined' && window.innerWidth < 1181 ? 195 : 204
  const savedOutlinePanelWidth = Number(localStorage.getItem('moyue:outline-panel-width') ?? outlinePanelDefaultWidth)
  const outlinePanelWidth = ref(Number.isFinite(savedOutlinePanelWidth) ? Math.min(outlinePanelMaxWidth, Math.max(outlinePanelMinWidth, savedOutlinePanelWidth)) : outlinePanelDefaultWidth)
  const outlinePanelCollapsed = ref(localStorage.getItem('moyue:outline-panel-collapsed') === 'true')
  const outlinePanelPreview = ref(false)
  const outlinePanelPreviewPosition = ref({ top: 0, left: 0 })
  const outlinePanel = ref<HTMLElement | null>(null)
  const outlinePanelExpandButton = ref<HTMLButtonElement | null>(null)
  const outlinePanelToggleButton = ref<HTMLButtonElement | null>(null)
  const outlinePanelResizing = ref(false)
  let outlinePanelHoverTimer: number | undefined
  let outlinePanelPointerInside = false
  function setOutlinePanelWidth(width: number) {
    outlinePanelWidth.value = Math.round(Math.min(outlinePanelMaxWidth, Math.max(outlinePanelMinWidth, width)))
    localStorage.setItem('moyue:outline-panel-width', String(outlinePanelWidth.value))
  }
  function toggleOutlinePanel() {
    closeOutlinePanelPreview()
    outlinePanelCollapsed.value = !outlinePanelCollapsed.value
    localStorage.setItem('moyue:outline-panel-collapsed', String(outlinePanelCollapsed.value))
    void nextTick(() => (outlinePanelCollapsed.value ? outlinePanelExpandButton : outlinePanelToggleButton).value?.focus())
  }
  function cancelOutlinePanelHoverTimer() {
    window.clearTimeout(outlinePanelHoverTimer)
    outlinePanelHoverTimer = undefined
  }
  function scheduleOutlinePanelPreview(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    enterOutlinePanel(event)
    if (!outlinePanelCollapsed.value || editorOpen.value || outlinePanelPreview.value) return
    cancelOutlinePanelHoverTimer()
    outlinePanelHoverTimer = window.setTimeout(() => {
      outlinePanelHoverTimer = undefined
      const trigger = outlinePanelExpandButton.value
      const panel = outlinePanel.value
      if (!trigger || !panel) return
      const triggerBounds = trigger.getBoundingClientRect()
      const panelBounds = panel.getBoundingClientRect()
      outlinePanelPreviewPosition.value = {
        top: Math.max(0, Math.ceil(triggerBounds.bottom - panelBounds.top)),
        left: Math.max(0, Math.floor(triggerBounds.left - panelBounds.left)),
      }
      outlinePanelPreview.value = true
    }, 140)
  }
  function enterOutlinePanel(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    outlinePanelPointerInside = true
    if (outlinePanelPreview.value) cancelOutlinePanelHoverTimer()
  }
  function leaveOutlinePanel(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    outlinePanelPointerInside = false
    scheduleOutlinePanelPreviewClose()
  }
  function scheduleOutlinePanelPreviewClose() {
    if (outlinePanelPointerInside) return
    cancelOutlinePanelHoverTimer()
    if (!outlinePanelPreview.value) return
    outlinePanelHoverTimer = window.setTimeout(() => {
      outlinePanelHoverTimer = undefined
      const active = document.activeElement
      if (active !== outlinePanelExpandButton.value && active?.matches(':focus-visible') && outlinePanel.value?.contains(active)) return
      closeOutlinePanelPreview()
    }, 180)
  }
  function closeOutlinePanelPreview() {
    cancelOutlinePanelHoverTimer()
    outlinePanelPreview.value = false
  }
  watch([view, readerSidebarAvailable, editorOpen, outlinePanelCollapsed], () => {
    outlinePanelPointerInside = false
    closeOutlinePanelPreview()
  })
  function setOutlinePanelResizing(active: boolean) {
    outlinePanelResizing.value = active
    document.body.classList.toggle('is-resizing-outline', active)
  }
  onUnmounted(() => {
    setOutlinePanelResizing(false)
    cancelOutlinePanelHoverTimer()
  })
  return {
    outlinePanelMinWidth, outlinePanelMaxWidth, outlinePanelDefaultWidth, outlinePanelWidth,
    outlinePanelCollapsed, outlinePanelPreview, outlinePanelPreviewPosition, outlinePanel,
    outlinePanelExpandButton, outlinePanelToggleButton, outlinePanelResizing, setOutlinePanelWidth,
    toggleOutlinePanel, scheduleOutlinePanelPreview, enterOutlinePanel, leaveOutlinePanel,
    scheduleOutlinePanelPreviewClose, closeOutlinePanelPreview, setOutlinePanelResizing,
  }
}
