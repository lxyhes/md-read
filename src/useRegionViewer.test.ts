import { afterEach, expect, it, vi } from 'vitest'
import { useRegionViewer } from './useRegionViewer'

afterEach(() => { vi.unstubAllGlobals() })

it.each([[1, 1280, 1], [2, 1280, .5], [1.5, 1280, 1 / 1.5], [2, 256, .25]])(
  'fits a 1024px image at DPR %s in a %spx stage',
  (devicePixelRatio, clientWidth, expected) => {
    vi.stubGlobal('window', { devicePixelRatio })
    vi.stubGlobal('getComputedStyle', () => ({
      paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0',
    }))
    const viewer = useRegionViewer(() => {})
    viewer.viewerStage.value = { clientWidth, clientHeight: 800 } as HTMLElement
    viewer.onViewerImageLoad({ target: { naturalWidth: 1024, naturalHeight: 576 } } as unknown as Event)
    expect(viewer.viewerZoom.value).toBe(expected)
    viewer.fitViewerImage('width')
    expect(viewer.viewerZoom.value).toBe(clientWidth / 1024)
    viewer.fitViewerImage('native')
    expect(viewer.viewerZoom.value).toBe(1 / devicePixelRatio)
  },
)
