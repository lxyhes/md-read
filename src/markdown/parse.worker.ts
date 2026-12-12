import { markdownProcessor } from './processor'

self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    self.postMessage({ tree: markdownProcessor.parse(data) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
