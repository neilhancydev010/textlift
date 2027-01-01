import { ImageError, inspect, processImage, toJpeg, type ProcessSettings } from './pipeline.ts';
import type { Rect } from '../lib/geometry.ts';

export type ImageRequest =
  | { id: number; kind: 'inspect'; file: Blob }
  | { id: number; kind: 'jpeg'; file: Blob }
  | { id: number; kind: 'process'; file: Blob; settings: ProcessSettings; region?: Rect };

// One at a time: two full-size pages decoded together is what runs out of memory.
let queue: Promise<void> = Promise.resolve();

self.onmessage = ({ data }: MessageEvent<ImageRequest>): void => {
  queue = queue.then(async () => {
    try {
      const result = data.kind === 'inspect' ? await inspect(data.file) : data.kind === 'jpeg' ? await toJpeg(data.file) : await processImage(data.file, data.settings, data.region);
      self.postMessage({ id: data.id, result });
    } catch (e) {
      const error = e instanceof ImageError ? { code: e.code, detail: e.detail } : { code: 'corrupt', detail: String(e) };
      self.postMessage({ id: data.id, error });
    }
  });
};
