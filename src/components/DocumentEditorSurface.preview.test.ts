// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'
import { parseMarkdown } from '../parser'
import DocumentEditorSurface from './DocumentEditorSurface.vue'

vi.mock('./MarkdownEditor.vue', () => ({ __esModule: true, default: { render: () => null } }))

it('mounts only a window of a long preview and can jump to a heading outside it', async () => {
  const sections = Array.from({ length: 300 }, (_, index) => `## Section ${index}\n\nParagraph ${index}`)
  const source = ['See the note[^note].', ...sections, '[^note]: The note at the end.'].join('\n\n')
  const article = parseMarkdown('long-preview.md', source)
  const surface = ref<InstanceType<typeof DocumentEditorSurface>>()
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({
    render: () => h(DocumentEditorSurface, {
      ref: surface, modelValue: source, mode: 'preview', document: article, previewSource: source,
      cursor: { offset: 0, line: 1, column: 1 }, outlineOpen: false,
      spellcheck: false, typewriter: false, focusMode: false, resolveUrl: url => url,
    }),
  })
  app.mount(host)
  try {
    const preview = host.querySelector<HTMLElement>('.editor-preview-scroll')!
    const target = article.headings[250].regionId
    const rendered = () => preview.querySelectorAll('[data-editor-region-id]')
    const heading = () => preview.querySelector(`[data-editor-region-id="${target}"]`)
    expect(rendered().length).toBeGreaterThan(0)
    expect(rendered().length).toBeLessThan(100)
    expect(heading()).toBeNull()

    preview.querySelector<HTMLAnchorElement>('a[href="#footnote-1"]')!.click()
    await vi.waitFor(() => expect(preview.querySelector('#footnote-1')?.textContent).toContain('The note at the end.'))
    preview.querySelector<HTMLAnchorElement>('a[href="#footnote-ref-1"]')!.click()
    await vi.waitFor(() => expect(preview.querySelector('#footnote-ref-1')).not.toBeNull())

    await surface.value!.scrollToPreviewRegion(target)
    expect(heading()?.textContent).toContain('Section 250')
    expect(rendered().length).toBeLessThan(100)
    expect(preview.scrollTop).toBeGreaterThan(10_000)
  } finally {
    app.unmount()
    host.remove()
  }
})
