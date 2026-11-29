// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { createDiagramPng, serializeDiagramSvg } from './diagramImage'

function diagram(viewBox: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('width', '100%')
  svg.style.maxWidth = '50px'
  Object.defineProperties(svg, { clientWidth: { value: 50 }, clientHeight: { value: 600 } })
  return svg
}

it('sizes a long diagram from the source SVG even when the preview is much smaller', () => {
  const svg = diagram('0 0 500 6000')
  const { markup, width, height } = serializeDiagramSvg(svg, 2)
  expect([width, height]).toEqual([1000, 12000])
  const result = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement
  expect(result.getAttribute('viewBox')).toBe('0 0 500 6000')
  expect(result.getAttribute('width')).toBe('1000')
  expect(result.getAttribute('height')).toBe('12000')
  expect(markup).not.toContain('max-width')
  expect(svg.getAttribute('width')).toBe('100%')
})

it('offers SVG when a full-resolution PNG would exceed canvas limits', async () => {
  await expect(createDiagramPng(diagram('0 0 500 15000'))).rejects.toThrow('请导出 SVG')
})
