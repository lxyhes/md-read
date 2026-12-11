import { onScopeDispose, type InjectionKey } from 'vue'

const nodesPerFrame = 12

export const mindmapRenderQueueKey: InjectionKey<ReturnType<typeof createMindmapRenderQueue>> = Symbol('mindmap render queue')

export function createMindmapRenderQueue(isPanning: () => boolean) {
  const pending = new Set<() => void>()
  let available = nodesPerFrame
  let frame = 0
  let capturePosition: (() => (() => void) | undefined) | undefined

  function schedule() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (pending.size && isPanning()) {
        available = 0
        // The pointer now controls the viewport position. Drop the expansion's old anchor.
        capturePosition = undefined
        schedule()
        return
      }
      available = nodesPerFrame
      if (!pending.size) {
        capturePosition = undefined
        return
      }
      const restore = capturePosition?.()
      for (const render of pending) {
        pending.delete(render)
        render()
        if (!available) break
      }
      restore?.()
    })
  }

  onScopeDispose(() => {
    cancelAnimationFrame(frame)
    pending.clear()
  })

  return {
    setAnchor(capture?: () => (() => void) | undefined) {
      capturePosition = capture
    },
    renderChildren(total: number, update: (count: number) => void) {
      let rendered = 0
      const render = () => {
        const count = Math.min(available, total - rendered)
        if (count) {
          available -= count
          rendered += count
          update(rendered)
          schedule()
        }
        if (rendered < total) pending.add(render)
      }
      render()
      return () => pending.delete(render)
    },
  }
}
