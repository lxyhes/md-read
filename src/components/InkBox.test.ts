// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import InkBox from './InkBox.vue'

it('places the pen box near the selection and restores the dock without a selection', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const selection = ref<DOMRect | undefined>(new DOMRect(400,140,100,20))
  const app = createApp({ render: () => h(InkBox, {
    selection:selection.value, open:true, dark:false, quiet:false, undoable:false
  }) })
  let width = 900
  vi.spyOn(host,'getBoundingClientRect').mockImplementation(() => new DOMRect(100,80,width,800))
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue(new DOMRect(940,820,38,36))
  vi.spyOn(HTMLElement.prototype,'offsetWidth','get').mockReturnValue(284)
  vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(360)
  vi.spyOn(HTMLElement.prototype,'scrollHeight','get').mockReturnValue(358)
  try {
    app.mount(host)
    await nextTick()
    const style = host.querySelector<HTMLElement>('.case-panel')!.style
    expect(parseFloat(style.top)+820).toBe(170)
    expect(parseFloat(style.left)+940).toBe(308)
    const header = host.querySelector('header')!
    header.setPointerCapture = vi.fn()
    const pointer = (type:string, clientX:number, clientY:number) =>
      new PointerEvent(type, { bubbles:true, pointerId:1, button:0, clientX, clientY })
    header.querySelector('button')!.dispatchEvent(pointer('pointerdown',950,830))
    expect(header.setPointerCapture).not.toHaveBeenCalled()
    header.dispatchEvent(pointer('pointerdown',950,830))
    header.dispatchEvent(pointer('pointermove',510,310))
    await nextTick()
    expect(parseFloat(style.left)+940).toBe(500)
    expect(parseFloat(style.top)+820).toBe(300)
    header.dispatchEvent(pointer('pointermove',-200,1500))
    header.dispatchEvent(pointer('pointerup',-200,1500))
    await nextTick()
    expect(parseFloat(style.left)+940).toBe(108)
    expect(parseFloat(style.top)+820).toBe(512)
    selection.value = new DOMRect(900,810,80,20)
    await nextTick()
    expect(parseFloat(style.left)+940).toBe(108)
    header.dispatchEvent(new MouseEvent('dblclick'))
    await nextTick()
    expect(parseFloat(style.top)+820+360).toBe(800)
    expect(parseFloat(style.left)+940+284).toBe(992)
    selection.value = new DOMRect(200,390,100,190)
    await nextTick()
    expect(parseFloat(style.left)+940).toBe(310)
    width = 320
    selection.value = new DOMRect(110,390,290,190)
    await nextTick()
    expect(style.maxHeight).toBe('292px')
    selection.value = undefined
    await nextTick()
    expect(style.left).toBe('')
    expect(style.top).toBe('')
    expect(style.bottom).not.toBe('auto')
  } finally {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
  }
})
