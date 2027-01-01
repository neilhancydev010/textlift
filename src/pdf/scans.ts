import { PDFDocument } from 'pdf-lib';
import { PAGE_SIZES } from './sizes.ts';

export interface ScanOptions {
  /** 'image' gives each page the shape of its image. */
  pageSize: 'a4' | 'letter' | 'image';
  /** Points. */
  margin: number;
}

/** One PDF with each JPEG centred on its own page, as large as fits. */
export async function buildScanPdf(jpegs: Blob[], options: ScanOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle('Scanned pages');
  doc.setCreator('TextLift');
  doc.setProducer('TextLift (pdf-lib)');
  doc.setCreationDate(new Date());
  const { margin } = options;
  for (const jpeg of jpegs) {
    const image = await doc.embedJpg(await jpeg.arrayBuffer());
    const [short, long] = PAGE_SIZES[options.pageSize === 'letter' ? 'letter' : 'a4'];
    // Paper turns sideways for a wide image.
    const wide = image.width > image.height;
    const room = { width: (wide ? long : short) - margin * 2, height: (wide ? short : long) - margin * 2 };
    const scale = Math.min(room.width / image.width, room.height / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    const paper = options.pageSize === 'image' ? { width, height } : room;
    const page = doc.addPage([paper.width + margin * 2, paper.height + margin * 2]);
    page.drawImage(image, { x: margin + (paper.width - width) / 2, y: margin + (paper.height - height) / 2, width, height });
  }
  return doc.save({ addDefaultPage: false });
}
