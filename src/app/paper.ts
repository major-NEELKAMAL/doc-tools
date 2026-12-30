/**
 * Makes the paper in a photographed or scanned page white: a blue, yellow or
 * grey tint and soft shadows go, while text, signatures and stamps keep their
 * own colour.
 *
 * The paper colour is estimated per small block of the page, because light is
 * never even across a photo, and every pixel is divided by the paper colour
 * around it.
 */

type Rgb = [number, number, number];

/** The page is analysed at this size (px, longest side), in blocks of BLOCK px. */
const SAMPLE_SIDE = 800;
const BLOCK = 16;

const luminance = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** Whitens `c` in place. `strength` is 0–100: higher also clears stains and show-through, but fades faint marks. */
export function whitenPaper(c: HTMLCanvasElement, strength: number): void {
  const { cols, rows, map } = paperMap(c);
  // Anything at least this bright relative to the paper becomes pure white.
  const white = 1 - 0.35 * (strength / 100);

  const ctx = c.getContext('2d')!;
  const image = ctx.getImageData(0, 0, c.width, c.height);
  const px = image.data;
  for (let y = 0; y < c.height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, ((y + 0.5) * rows) / c.height - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fy = gy - y0;
    for (let x = 0; x < c.width; x++) {
      const gx = Math.min(cols - 1, Math.max(0, ((x + 0.5) * cols) / c.width - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(cols - 1, x0 + 1);
      const fx = gx - x0;
      const i = (y * c.width + x) * 4;
      const alpha = px[i + 3] / 255;
      for (let ch = 0; ch < 3; ch++) {
        const top = map[(y0 * cols + x0) * 3 + ch] * (1 - fx) + map[(y0 * cols + x1) * 3 + ch] * fx;
        const bottom = map[(y1 * cols + x0) * 3 + ch] * (1 - fx) + map[(y1 * cols + x1) * 3 + ch] * fx;
        const paper = top * (1 - fy) + bottom * fy;
        // Transparent pixels count as white (Uint8ClampedArray caps at 255).
        px[i + ch] = ((px[i + ch] * 255) / (paper * white)) * alpha + 255 * (1 - alpha);
      }
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** The paper colour of each block, row by row, 3 values per block. */
function paperMap(src: HTMLCanvasElement): { cols: number; rows: number; map: Float32Array } {
  const scale = Math.min(1, SAMPLE_SIDE / Math.max(src.width, src.height));
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(src.width * scale));
  small.height = Math.max(1, Math.round(src.height * scale));
  const ctx = small.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, small.width, small.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, small.width, small.height);
  const px = ctx.getImageData(0, 0, small.width, small.height).data;

  const cols = Math.ceil(small.width / BLOCK);
  const rows = Math.ceil(small.height / BLOCK);
  const blocks: Rgb[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      blocks.push(blockPaper(px, small.width, small.height, col * BLOCK, row * BLOCK));
    }
  }

  // Most of a page is paper, so a fairly bright block is a safe reference for it.
  const byLight = [...blocks].sort((a, b) => luminance(...a) - luminance(...b));
  const ref = byLight[Math.floor(byLight.length * 0.7)];
  let map = blocks.map((b) => (isPaper(b, ref) ? b : null));
  // Blocks covered by a photo, a stamp or a thick line take the paper colour around them.
  while (map.some((b) => !b)) map = map.map((b, i) => b ?? average(neighbours(map, i, cols, rows)));
  let smooth = map as Rgb[];
  for (let pass = 0; pass < 2; pass++) smooth = smooth.map((_, i) => average(neighbours(smooth, i, cols, rows))!);

  // Never 0: the map is a divisor.
  return { cols, rows, map: Float32Array.from(smooth.flat(), (v) => Math.max(1, v)) };
}

/** Mean of a block's bright pixels, i.e. the paper between the letters. */
function blockPaper(px: Uint8ClampedArray, width: number, height: number, left: number, top: number): Rgb {
  const pixels: Rgb[] = [];
  for (let y = top; y < Math.min(height, top + BLOCK); y++) {
    for (let x = left; x < Math.min(width, left + BLOCK); x++) {
      const i = (y * width + x) * 4;
      pixels.push([px[i], px[i + 1], px[i + 2]]);
    }
  }
  pixels.sort((a, b) => luminance(...b) - luminance(...a));
  return average(pixels.slice(0, Math.ceil(pixels.length * 0.3)))!;
}

/** True when a block is about the reference paper colour, allowing for shadow and uneven light. */
function isPaper(block: Rgb, ref: Rgb): boolean {
  const ratios = block.map((v, ch) => (v + 1) / (ref[ch] + 1));
  return luminance(...block) >= luminance(...ref) * 0.55 && Math.max(...ratios) / Math.min(...ratios) < 1.3;
}

/** The known blocks in the 3 × 3 around block `i`, itself included. */
function neighbours(map: (Rgb | null)[], i: number, cols: number, rows: number): Rgb[] {
  const col = i % cols;
  const row = Math.floor(i / cols);
  const out: Rgb[] = [];
  for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++) {
    for (let x = Math.max(0, col - 1); x <= Math.min(cols - 1, col + 1); x++) {
      const b = map[y * cols + x];
      if (b) out.push(b);
    }
  }
  return out;
}

function average(colors: Rgb[]): Rgb | null {
  if (!colors.length) return null;
  const sum = colors.reduce<Rgb>((s, c) => [s[0] + c[0], s[1] + c[1], s[2] + c[2]], [0, 0, 0]);
  return [sum[0] / colors.length, sum[1] / colors.length, sum[2] / colors.length];
}
