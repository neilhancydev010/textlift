import type { Rect } from '../lib/geometry.ts';
import { WorkerClient } from '../lib/worker.ts';
import workerUrl from './image.worker.ts?worker&url';
import { ImageError, inspect, processImage, toJpeg, type ImageErrorCode, type Inspected, type Processed, type ProcessSettings } from './pipeline.ts';

const client = new WorkerClient(workerUrl, (code, detail) => new ImageError(code as ImageErrorCode, detail));
const canDrawInWorker = typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype;

export const inspectFile = (file: Blob): Promise<Inspected> => (canDrawInWorker ? client.call({ kind: 'inspect', file }) : inspect(file));

export const jpegOf = (file: Blob): Promise<Blob> => (canDrawInWorker ? client.call({ kind: 'jpeg', file }) : toJpeg(file));

export const processFile = (file: Blob, settings: ProcessSettings, region?: Rect): Promise<Processed> =>
  canDrawInWorker ? client.call({ kind: 'process', file, settings, region }) : processImage(file, settings, region);
