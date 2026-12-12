// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderMath } from './shared'

it('renders a first formula introduced in a plain live preview and then serializes synchronously', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  try {
    container.innerHTML = renderMath('x^2', true)
    expect(container.querySelector('moyue-formula')?.textContent).toBe('x^2')
    await vi.waitFor(() => expect(container.querySelector('svg')).not.toBeNull(), { timeout: 5000 })
    expect(renderMath('x+1', false)).toContain('MathJax')
  } finally { container.remove() }
})
