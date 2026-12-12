import { readDir, readTextFile } from '@tauri-apps/plugin-fs'

// A false positive retains a file. An incomplete scan must never authorize removal.
export async function sharedAssets(root: string, candidates: string[], openSources: readonly string[], excludePath?: string) {
  const remaining = new Map(candidates.map(path => [path, path.split(/[\\/]/).pop()!.toLowerCase()]))
  const shared = new Set<string>()
  function inspect(source: string) {
    const text = source.replace(/(?:%[0-9a-f]{2})+/gi, encoded => {
      try { return decodeURIComponent(encoded) } catch { return encoded }
    }).toLowerCase()
    for (const [path, name] of remaining) {
      if (!text.includes(name)) continue
      shared.add(path)
      remaining.delete(path)
    }
  }
  for (const source of openSources) inspect(source)
  const directories = [root.replace(/\\/g, '/').replace(/\/$/, '')]
  let budget = 4000
  while (remaining.size && directories.length) {
    const directory = directories.pop()!
    if (!directory || /^[a-z]:$/i.test(directory) || --budget < 0) throw new Error('无法完整检查图片引用，已保留原图')
    for (const entry of await readDir(directory)) {
      if (!remaining.size) break
      const path = directory + '/' + entry.name
      if (entry.isSymlink) throw new Error('无法确认链接目录中的图片引用，已保留原图')
      if (entry.isDirectory) {
        if (!['.git', 'node_modules'].includes(entry.name)) directories.push(path)
      } else if (/\.(md|markdown|qmd)$/i.test(entry.name) && path !== excludePath?.replace(/\\/g, '/')) {
        if (--budget < 0) throw new Error('文档数量过多，已保留原图')
        inspect(await readTextFile(path))
      }
    }
  }
  return shared
}
