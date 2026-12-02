export const interfaceColors = {
  sidebar: '#F2F3F5',
  surface: '#FFFFFF',
  border: '#DDE1E6',
  text: '#20242A',
  muted: '#57616D',
  accent: '#315F8A',
}

export const interfaceColorStyles = Object.fromEntries(
  Object.entries(interfaceColors).map(([name, color]) => [`--interface-${name}`, color]),
)

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)

export function modifierShortcut(key: string): string {
  return isMac ? `⌘ ${key}` : `Ctrl + ${key}`
}
