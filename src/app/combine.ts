import { PDFDocument } from 'pdf-lib';
import { canvasToBlob, isPdf } from './image-edit';

export type PageSize = 'fit' | 'a4';

export interface StackOptions {
  sameWidth: boolean; // scale every image to the widest one
  gap: number; // px between images
}

// Largest canvas every browser can encode (iOS Safari caps the area at 16.7 MP).
const MAX_SIDE = 16384;
const MAX_AREA = 16_000_000;

const A4: [number, number] = [595.28, 841.89];
const A4_MARGIN = 24;

/** Draws the images one below the other, centred, on a white canvas. */
export function stackImages(sources: HTMLCanvasElement[], opts: StackOptions): HTMLCanvasElement {
  const width = Math.max(...sources.map((s) => s.width));
  const sizes = sources.map((s) =>
    opts.sameWidth ? { w: width, h: (s.height * width) / s.width } : { w: s.width, h: s.height },
  );
  const height = sizes.reduce((sum, s) => sum + s.h, 0) + opts.gap * (sources.length - 1);
  const scale = Math.min(1, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)));

  const c = document.createElement('canvas');
  c.width = Math.round(width * scale);
  c.height = Math.round(height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  let y = 0;
  sources.forEach((src, i) => {
    const { w, h } = sizes[i];
    ctx.drawImage(src, ((width - w) / 2) * scale, y * scale, w * scale, h * scale);
    y += h + opts.gap;
  });
  return c;
}

/** A PDF with one page per canvas, each page either sized to it or an A4 sheet. */
export async function canvasesToPdf(canvases: HTMLCanvasElement[], pageSize: PageSize): Promise<Blob> {
  const pdf = await PDFDocument.create();
  for (const c of canvases) await addImagePage(pdf, c, pageSize);
  return toBlob(pdf);
}

/** A file that could not be added to a merged PDF. */
export class MergeError extends Error {
  constructor(
    readonly file: File,
    readonly encrypted: boolean,
  ) {
    super(`Could not add ${file.name}`);
  }
}

/**
 * One PDF with the pages of every file in order. PDF pages are copied as they
 * are (text stays text); each image, read by `load`, becomes a page of its own.
 */
export async function mergeToPdf(
  files: File[],
  pageSize: PageSize,
  load: (file: File) => Promise<HTMLCanvasElement>,
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  for (const file of files) {
    try {
      if (isPdf(file)) {
        // Password-protected files throw here: their pages would come out blank.
        const src = await PDFDocument.load(await file.arrayBuffer());
        for (const page of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(page);
      } else {
        await addImagePage(pdf, await load(file), pageSize);
      }
    } catch (e) {
      console.error(e);
      // pdf-lib's own error class does not survive instanceof, so go by its message.
      throw new MergeError(file, e instanceof Error && /encrypted/i.test(e.message));
    }
  }
  return toBlob(pdf);
}

async function addImagePage(pdf: PDFDocument, c: HTMLCanvasElement, pageSize: PageSize): Promise<void> {
  const jpg = await pdf.embedJpg(new Uint8Array(await (await canvasToBlob(onWhite(c), 'image/jpeg')).arrayBuffer()));
  if (pageSize === 'fit') {
    pdf.addPage([c.width, c.height]).drawImage(jpg, { x: 0, y: 0, width: c.width, height: c.height });
    return;
  }
  // A4 in the image's orientation, image fitted inside the margins.
  const [pw, ph] = c.width > c.height ? [A4[1], A4[0]] : A4;
  const s = Math.min((pw - A4_MARGIN * 2) / c.width, (ph - A4_MARGIN * 2) / c.height);
  const w = c.width * s;
  const h = c.height * s;
  pdf.addPage([pw, ph]).drawImage(jpg, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
}

async function toBlob(pdf: PDFDocument): Promise<Blob> {
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

/** Transparent pixels would turn black in a JPEG, so flatten onto white first. */
function onWhite(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0);
  return c;
}
