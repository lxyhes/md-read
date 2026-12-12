import type { ReadingProgress } from './types'

type Position = Pick<ReadingProgress, 'documentId' | 'scrollPercent' | 'regionId' | 'headingId'>

export function createProgressWriter(write: (position: Position) => Promise<void>) {
  let pending: Position | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let saving = Promise.resolve()
  function flush() {
    clearTimeout(timer)
    timer = undefined
    const position = pending
    pending = undefined
    if (position) saving = Promise.all([saving, write(position)]).then(() => {})
    return saving
  }
  function schedule(position: Position) {
    if (pending && pending.documentId !== position.documentId) void flush()
    pending = position
    timer ??= setTimeout(flush, 180)
  }
  return { schedule, flush }
}
