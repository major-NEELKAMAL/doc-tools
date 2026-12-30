/** Every tool has its own URL; '/' is the home page with the tool cards. */
export type PageId =
  | 'home'
  | 'crop'
  | 'resize'
  | 'watermark'
  | 'convert'
  | 'combine'
  | 'pdf'
  | 'merge-pdf'
  | 'text'
  | 'dev'
  | 'video-crop'
  | 'video-merge';

export interface PageInfo {
  id: PageId;
  path: string;
  /** Emoji shown before the tab label and heading. */
  icon: string;
  /** Label of the tool tab. */
  tab: string;
  /** Heading shown on the tool page. */
  heading: string;
  /** Browser tab / search result title. */
  title: string;
}

const SITE = 'image-picture.com';
export const ORIGIN = 'https://www.image-picture.com';

export const PAGES: PageInfo[] = [
  {
    id: 'home',
    path: '/',
    icon: '🏠',
    tab: 'Home',
    heading: '',
    title: 'Crop, Resize Image to 20 KB / 50 KB / 100 KB & Text Compare — Free, In Your Browser',
  },
  { id: 'crop', path: '/crop-image', icon: '✂️', tab: 'Crop', heading: 'Crop & rotate an image', title: `Crop & Rotate Image Online — Free | ${SITE}` },
  {
    id: 'resize',
    path: '/resize-image',
    icon: '📉',
    tab: 'Resize',
    heading: 'Resize an image',
    title: `Resize Image to 20 KB, 50 KB, 100 KB or Exact Pixels — Free | ${SITE}`,
  },
  {
    id: 'watermark',
    path: '/watermark',
    icon: '💧',
    tab: 'Watermark',
    heading: 'Watermark an image or PDF',
    title: `Watermark Aadhaar, PAN, Images & PDFs Online — Free | ${SITE}`,
  },
  {
    id: 'convert',
    path: '/convert-image',
    icon: '🔄',
    tab: 'Convert image',
    heading: 'Convert images',
    title: `Convert Image: JPG, PNG, WEBP, BMP, ICO — Free | ${SITE}`,
  },
  { id: 'combine', path: '/combine-images', icon: '🧩', tab: 'Combine images', heading: 'Combine images', title: `Combine Images into One — Free | ${SITE}` },
  { id: 'pdf', path: '/images-to-pdf', icon: '📄', tab: 'Images to PDF', heading: 'Images to PDF', title: `Images to PDF (JPG / PNG to PDF) — Free | ${SITE}` },
  { id: 'merge-pdf', path: '/merge-pdf', icon: '📑', tab: 'Merge PDF', heading: 'Merge PDFs into one', title: `Merge PDF — Join PDFs and Images into One PDF, Free | ${SITE}` },
  { id: 'text', path: '/text-compare', icon: '🔍', tab: 'Text compare', heading: 'Compare two texts', title: `Text Compare — Find the Difference Between Two Texts | ${SITE}` },
  {
    id: 'dev',
    path: '/encrypt-hash-jwt-json',
    icon: '🔐',
    tab: 'Encrypt · Hash · JWT · JSON',
    heading: 'Encrypt, hash, JWT & JSON tools',
    title: `AES / DES / RSA Encrypt & Decrypt, Hash, JWT Decoder, JSON Formatter | ${SITE}`,
  },
  { id: 'video-crop', path: '/video-crop', icon: '🎬', tab: 'Video crop', heading: 'Cut a part out of a video', title: `Video Crop — Cut Part of a Video Online | ${SITE}` },
  { id: 'video-merge', path: '/video-merge', icon: '🎞️', tab: 'Video merge', heading: 'Merge videos', title: `Video Merge — Join Videos Online | ${SITE}` },
];

export function pageInfo(id: PageId): PageInfo {
  return PAGES.find((p) => p.id === id)!;
}

/** The page for a URL path; null for an unknown path. */
export function pageForPath(path: string): PageInfo | null {
  const clean = '/' + path.split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  return PAGES.find((p) => p.path === clean) ?? null;
}

/**
 * True for a plain left click. Ctrl / Cmd / Shift / middle clicks are left to
 * the browser, so a tool can still be opened in a new tab.
 */
export function isPlainClick(e: MouseEvent): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
}
