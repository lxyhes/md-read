// Browser folder imports can share the same blob across many documents. Revoke
// only when the last document releases it, including replacements and renames.
export function createDocumentAssets() {
  type Assets = Record<string, string>
  const maps = new Map<string, Assets>()
  const references = new Map<string, number>()
  function blobs(assets?: Assets) {
    return new Set(Object.values(assets ?? {}).filter(value => value.startsWith('blob:')))
  }
  function replace(id: string, assets?: Assets) {
    const old = blobs(maps.get(id))
    const next = blobs(assets)
    for (const url of next) {
      if (!old.has(url)) references.set(url, (references.get(url) ?? 0) + 1)
    }
    for (const url of old) {
      if (next.has(url)) continue
      const count = (references.get(url) ?? 1) - 1
      if (count) references.set(url, count)
      else {
        references.delete(url)
        URL.revokeObjectURL?.(url)
      }
    }
    if (assets) maps.set(id, assets)
    else maps.delete(id)
  }
  function clear() {
    for (const id of maps.keys()) replace(id)
  }
  return { get: (id: string) => maps.get(id), set: replace, delete: (id: string) => replace(id), clear }
}
