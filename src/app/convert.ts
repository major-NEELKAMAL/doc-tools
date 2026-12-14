import { canvasToBlob, loadCanvas } from './image-edit';

/** Formats an image can be converted to. JPG and JPEG are the same format, saved with a different extension. */
export type ConvertFormat = 'jpg' | 'jpeg' | 'png' | 'webp' | 'bmp' | 'ico';

export interface FormatInfo {
  id: ConvertFormat;
  label: string;
  mime: string;
  /** Lossy formats take a quality setting. */
  lossy: boolean;
  /** Formats without transparency get a background color. */
  opaque: boolean;
}

export const FORMATS: FormatInfo[] = [
  { id: 'jpg', label: 'JPG', mime: 'image/jpeg', lossy: true, opaque: true },
  { id: 'jpeg', label: 'JPEG', mime: 'image/jpeg', lossy: true, opaque: true },
  { id: 'png', label: 'PNG', mime: 'image/png', lossy: false, opaque: false },
  { id: 'webp', label: 'WEBP', mime: 'image/webp', lossy: true, opaque: false },
  { id: 'bmp', label: 'BMP', mime: 'image/bmp', lossy: false, opaque: true },
  { id: 'ico', label: 'ICO (icon)', mime: 'image/x-icon', lossy: false, opaque: false },
];

export interface ConvertOptions {
  format: ConvertFormat;
  /** 0–1, used by JPG and WEBP. */
  quality: number;
  /** Fills transparent areas for JPG and BMP. */
  background: string;
  /** Side of the square icon, in px. */
  icoSize: number;
}

export function formatInfo(id: ConvertFormat): FormatInfo {
  return FORMATS.find((f) => f.id === id)!;
}

/** Converts any image the browser can open (JPG, PNG, WEBP, GIF, BMP, AVIF, SVG, ICO…) to `opts.format`. */
export async function convertImage(file: Blob, opts: ConvertOptions): Promise<Blob> {
  const info = formatInfo(opts.format);
  let src = await loadAny(file);
  if (opts.format === 'ico') src = fitSquare(src, opts.icoSize);
  if (info.opaque) src = flatten(src, opts.background);

  switch (opts.format) {
    case 'bmp':
      return encodeBmp(src);
    case 'ico':
      return encodeIco(await canvasToBlob(src, 'image/png'), src.width);
    default: {
      const blob = await canvasToBlob(src, info.mime, opts.quality);
      // Browsers that cannot encode a format (e.g. WEBP in older Safari) silently return PNG.
      if (blob.type !== info.mime) throw new UnsupportedFormatError(info.label);
      return blob;
    }
  }
}

export class UnsupportedFormatError extends Error {
  constructor(readonly format: string) {
    super(`This browser cannot save ${format} images`);
  }
}

/**
 * Draws the file on a canvas. createImageBitmap cannot open SVG (and some ICO)
 * files in every browser, so those fall back to an <img> element.
 */
async function loadAny(file: Blob): Promise<HTMLCanvasElement> {
  try {
    return await loadCanvas(file);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      // SVGs without a size report 0 — give them a usable default.
      c.width = img.naturalWidth || 1024;
      c.height = img.naturalHeight || 1024;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** The image scaled to fit inside a size×size square, centered on transparency. */
function fitSquare(src: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const scale = Math.min(size / src.width, size / src.height);
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
  return c;
}

/** The image drawn over a solid background, for formats without transparency. */
function flatten(src: HTMLCanvasElement, background: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0);
  return c;
}

/** A 24-bit uncompressed BMP (browsers cannot encode BMP themselves). */
function encodeBmp(c: HTMLCanvasElement): Blob {
  const { width, height } = c;
  const pixels = c.getContext('2d')!.getImageData(0, 0, width, height).data;
  const rowSize = Math.ceil((width * 3) / 4) * 4; // rows are padded to 4 bytes
  const dataSize = rowSize * height;
  const buf = new ArrayBuffer(54 + dataSize);
  const v = new DataView(buf);
  // File header
  v.setUint8(0, 0x42); // 'B'
  v.setUint8(1, 0x4d); // 'M'
  v.setUint32(2, buf.byteLength, true);
  v.setUint32(10, 54, true); // pixel data offset
  // BITMAPINFOHEADER
  v.setUint32(14, 40, true);
  v.setInt32(18, width, true);
  v.setInt32(22, height, true); // positive = rows stored bottom-up
  v.setUint16(26, 1, true); // planes
  v.setUint16(28, 24, true); // bits per pixel
  v.setUint32(34, dataSize, true);
  v.setInt32(38, 2835, true); // 72 DPI
  v.setInt32(42, 2835, true);

  const out = new Uint8Array(buf);
  for (let y = 0; y < height; y++) {
    let o = 54 + (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      out[o++] = pixels[i + 2]; // B
      out[o++] = pixels[i + 1]; // G
      out[o++] = pixels[i]; // R
    }
  }
  return new Blob([buf], { type: 'image/bmp' });
}

/** A single-image ICO file holding a PNG (supported by Windows Vista+ and every browser). */
async function encodeIco(png: Blob, size: number): Promise<Blob> {
  const header = new ArrayBuffer(22);
  const v = new DataView(header);
  v.setUint16(2, 1, true); // type: icon
  v.setUint16(4, 1, true); // one image
  v.setUint8(6, size >= 256 ? 0 : size); // 0 means 256
  v.setUint8(7, size >= 256 ? 0 : size);
  v.setUint16(10, 1, true); // color planes
  v.setUint16(12, 32, true); // bits per pixel
  v.setUint32(14, png.size, true);
  v.setUint32(18, 22, true); // image data offset
  return new Blob([header, png], { type: 'image/x-icon' });
}
