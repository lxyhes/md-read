import { computed, shallowRef, watch } from 'vue'
import { parseMarkdown, parseMarkdownAsync, type MarkdownUrlResolver } from './parser'
import { workerThreshold } from './markdown/parseWorker'
import type { ReaderDocument } from './types'

interface PreviewInput {
  path: string
  source: string
  renderHtml: boolean
  resolveUrl: MarkdownUrlResolver
  cached?: ReaderDocument | null
}

export function useMarkdownPreview(input: () => PreviewInput) {
  const result = shallowRef<{ document: ReaderDocument | null; failed: boolean }>({ document: null, failed: false })
  watch(input, ({ path, source, renderHtml, resolveUrl, cached }, _, onCleanup) => {
    if (!source.trim() || (cached?.path === path && cached.source === source)) {
      result.value = { document: source.trim() ? cached ?? null : null, failed: false }
      return
    }
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    const ready = (document: ReaderDocument) => {
      if (!controller.signal.aborted) result.value = { document, failed: false }
    }
    const failed = (error: unknown) => {
      if (controller.signal.aborted) return
      console.error('编辑文档解析失败', error)
      result.value = { document: null, failed: true }
    }
    if (source.length >= workerThreshold && typeof Worker !== 'undefined') {
      if (result.value.document?.path !== path) result.value = { document: null, failed: false }
      void parseMarkdownAsync(path, source, resolveUrl, renderHtml, controller.signal).then(ready, failed)
    } else {
      try { ready(parseMarkdown(path, source, resolveUrl, { renderHtml })) }
      catch (error) { failed(error) }
    }
  }, { immediate: true, flush: 'sync' })
  return computed(() => result.value)
}
