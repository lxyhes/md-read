export function formatJson(source: string, indent = '') {
  try {
    JSON.parse(source)
  } catch {
    return null
  }

  // Retain number precision, duplicate keys, and the original string escapes.
  const tokens = source.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^{}\[\],:"\s]+/g)
  let result = indent
  let depth = 0
  let previous = ''
  for (const [token] of tokens) {
    const closes = token === '}' || token === ']'
    const afterOpening = previous === '{' || previous === '['
    if (closes) depth--
    if (previous === ',' || (closes && !afterOpening) || (afterOpening && !closes)) {
      result += '\n' + indent + '  '.repeat(depth)
    } else if (previous === ':') {
      result += ' '
    }
    result += token
    if (token === '{' || token === '[') depth++
    previous = token
  }
  return result
}
