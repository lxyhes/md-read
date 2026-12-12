import type { MdastNode } from './shared'

// Short documents cost less to parse locally than to clone across threads.
export const workerThreshold = 128 * 1024

export function parseInWorker(source: string, signal?: AbortSignal): Promise<MdastNode | undefined> {
  if (signal?.aborted) return Promise.reject(signal.reason)
  if (typeof Worker === 'undefined' || source.length < workerThreshold) return Promise.resolve(undefined)
  return new Promise((resolve, reject) => {
    let worker: Worker
    try { worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' }) }
    catch { resolve(undefined); return }
    const stop = () => {
      signal?.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => { stop(); reject(signal?.reason) }
    signal?.addEventListener('abort', cancel, { once: true })
    worker.onmessage = ({ data }: MessageEvent<{ tree?: MdastNode; error?: string }>) => {
      stop()
      if (data.error) reject(new Error(data.error))
      else resolve(data.tree)
    }
    // A WebView may block module workers. Preserve the synchronous parser in that case.
    worker.onerror = worker.onmessageerror = () => { stop(); resolve(undefined) }
    try { worker.postMessage(source) } catch { stop(); resolve(undefined) }
  })
}
