import { Component, output } from '@angular/core';
import { isPlainClick, pageInfo } from './pages';

/** The tools a landing card can open (same ids as AppComponent's Tool). */
export type LandingTool = 'crop' | 'resize' | 'watermark' | 'convert' | 'dev' | 'combine' | 'pdf' | 'merge-pdf' | 'text' | 'video-crop' | 'video-merge';

interface Card {
  tool: LandingTool;
  icon: string;
  title: string;
  text: string;
  /** What the tool does, shown as a short list on the card. */
  points: string[];
  /** Who it is for / when to use it. */
  for: string;
}

interface Faq {
  q: string;
  a: string;
}

/**
 * Landing content above the tools: what the tools do, how
 * they work, and an FAQ. Keep the FAQ in sync with the FAQPage JSON-LD in
 * index.html — Google wants the structured data to match the visible text.
 */
@Component({
  selector: 'app-landing',
  standalone: true,
  template: `
    <section class="hero">
      <h1><span class="emoji" aria-hidden="true">✨</span> Crop, resize &amp; compare — free, in your browser</h1>
      <p class="lead">
        Crop and rotate photos, reduce an image to 20 KB, 50 KB or 100 KB, watermark Aadhaar or PAN copies, convert JPG, PNG and WEBP, merge
        images into a PDF, compare two texts side by side, encrypt text, hash files, decode JWTs and format JSON, and crop or merge videos. No sign-up, no limits.
      </p>
      <div class="hero-actions">
        <a class="primary" [href]="url('resize')" (click)="go($event, 'resize')">📉 Resize an image</a>
        <a class="secondary" [href]="url('text')" (click)="go($event, 'text')">🔍 Compare text</a>
      </div>
    </section>

    <section class="about" aria-label="About">
      <div>
        <strong>📄 Documents &amp; ID cards</strong>
        <span>Make exam, job and KYC uploads fit the size limit, and watermark copies before sharing.</span>
      </div>
      <div>
        <strong>🖼️ Images &amp; video</strong>
        <span>Crop, resize, convert, combine and cut — with a live preview before you download.</span>
      </div>
      <div>
        <strong>🔐 Developers &amp; security</strong>
        <span>Encrypt, hash, decode JWTs and format JSON. Runs only in your browser — nothing is uploaded.</span>
      </div>
      <div>
        <strong>✅ Free, no sign-up</strong>
        <span>No account, no limits and no watermark of ours on your files. Works on phone and computer.</span>
      </div>
    </section>

    <h2 class="cards-title"><span class="emoji" aria-hidden="true">🧰</span> All tools — pick one to open it</h2>
    <section class="cards" aria-label="Tools">
      @for (c of cards; track c.title) {
        <a class="card" [href]="url(c.tool)" (click)="go($event, c.tool)">
          <span class="icon" aria-hidden="true">{{ c.icon }}</span>
          <h2>{{ c.title }}</h2>
          <p>{{ c.text }}</p>
          <ul class="points">
            @for (pt of c.points; track pt) {
              <li><span aria-hidden="true">✔️</span> {{ pt }}</li>
            }
          </ul>
          <p class="for"><strong>🎯 Good for:</strong> {{ c.for }}</p>
          <span class="go">👉 Open {{ c.title.split(' (')[0] }} →</span>
        </a>
      }
    </section>

    <section class="steps" aria-label="How it works">
      <h2>⚙️ How it works</h2>
      <ol>
        <li><strong>📂 Pick a file</strong> — a JPG, PNG, WEBP image, a PDF, or plain text.</li>
        <li><strong>✏️ Edit it</strong> — crop, rotate, resize, watermark, convert, combine or compare, with a live preview.</li>
        <li><strong>⬇️ Download</strong> — save the finished file to your phone or computer. A copy of the file you opened is kept for 1 year (<a href="/privacy.html">privacy policy</a>).</li>
      </ol>
    </section>

    <section class="faq" aria-label="Frequently asked questions">
      <h2>❓ Frequently asked questions</h2>
      @for (f of faqs; track f.q) {
        <details>
          <summary>💬 {{ f.q }}</summary>
          <p>{{ f.a }}</p>
        </details>
      }
    </section>
  `,
})
export class LandingComponent {
  readonly open = output<LandingTool>();

  url(tool: LandingTool): string {
    return pageInfo(tool).path;
  }

  /** Opens the tool in place; modified clicks (new tab etc.) follow the link normally. */
  go(event: MouseEvent, tool: LandingTool): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.open.emit(tool);
  }

  readonly cards: Card[] = [
    {
      tool: 'crop',
      icon: '✂️',
      title: 'Crop & rotate images',
      text: 'Cut a photo, ID card or document to exactly the area you need and straighten it.',
      points: ['Drag a box to cut out exactly what you need', 'Rotate left, right or 180°', 'Rotate the pages of a PDF'],
      for: 'ID cards, signatures, passport photos and scanned pages',
    },
    {
      tool: 'resize',
      icon: '📉',
      title: 'Resize image to 20 KB, 50 KB, 100 KB',
      text: 'Shrink a photo or signature to a file size or pixel size for exam and job forms.',
      points: ['One click for 20 KB, 50 KB, 100 KB, 200 KB or 500 KB', 'Exact width × height in pixels', 'Save as JPG, PNG or WEBP'],
      for: 'government exam, job and university application forms',
    },
    {
      tool: 'watermark',
      icon: '💧',
      title: 'Watermark Aadhaar, PAN & documents',
      text: 'Stamp "for verification only" text and the date on ID copies and PDFs before you share them.',
      points: ['Your text, colour, size, angle and opacity', 'Repeat across the page or stamp once, with the date', 'Works on images and PDFs'],
      for: 'Aadhaar, PAN, passport and bank copies you share for KYC',
    },
    {
      tool: 'convert',
      icon: '🔄',
      title: 'Convert images (JPG, PNG, WEBP…)',
      text: 'Change JPG to PNG, PNG to JPG, WEBP or GIF to JPG, or make a BMP or ICO icon — many at once.',
      points: ['JPG ⇄ PNG ⇄ WEBP, plus BMP and ICO', 'Many images at once, download all', 'Quality and background colour settings'],
      for: 'websites, app icons, and forms that only accept one format',
    },
    {
      tool: 'combine',
      icon: '🧩',
      title: 'Combine images',
      text: 'Stack the front and back of a card, or several photos, into one image or one-page PDF.',
      points: ['Stack images top to bottom in any order', 'Same width or original sizes, adjustable gap', 'Save as one image or a one-page PDF'],
      for: 'front and back of an ID card on one page',
    },
    {
      tool: 'pdf',
      icon: '📄',
      title: 'Images to PDF',
      text: 'Turn photos and scans into a single PDF, one page per image, at image size or A4.',
      points: ['One page per image, drag to reorder', 'Page size: fit to image or A4', 'Turn bluish or grey paper white'],
      for: 'submitting scanned documents as a single PDF',
    },
    {
      tool: 'merge-pdf',
      icon: '📑',
      title: 'Merge PDF',
      text: 'Join several PDFs into one, in the order you choose. Photos and scans can go in between as pages.',
      points: ['Any number of PDFs, drag to reorder', 'Add JPG, PNG or WEBP images as pages', 'Make every page the same size, or keep the originals'],
      for: 'adding a signed page to a document, or sending many PDFs as one',
    },
    {
      tool: 'text',
      icon: '🔍',
      title: 'Text compare',
      text: 'Paste or upload two texts and see every added, removed and changed line side by side.',
      points: ['Side-by-side or unified view', 'Added, removed and changed lines highlighted', 'Paste text or upload .txt, .json, .csv files'],
      for: 'checking contract edits, code and config changes',
    },
    {
      tool: 'dev',
      icon: '🔐',
      title: 'Encrypt, hash, JWT & JSON',
      text: 'AES / DES / RSA encrypt and decrypt, generate keys, MD5 / SHA hashes, bcrypt, decode and sign JWTs, format JSON — all in your browser.',
      points: ['AES, DES, Triple DES and RSA encrypt / decrypt', 'Generate keys; MD5, SHA-256, HMAC and bcrypt', 'Decode, verify and sign JWTs; format and view JSON'],
      for: 'developers, testers and anyone sharing secrets safely',
    },
    {
      tool: 'video-crop',
      icon: '🎬',
      title: 'Video crop',
      text: 'Cut a part out of a video between two times and keep the rest, with a preview before you download.',
      points: ['Pick the start and end in hours, minutes, seconds', 'Preview before you download', 'Videos up to 1 GB'],
      for: 'removing an unwanted part of a clip',
    },
    {
      tool: 'video-merge',
      icon: '🎞️',
      title: 'Video merge',
      text: 'Join several videos — or your edited clip and more — into one, in the order you choose.',
      points: ['Join several videos into one', 'Choose the order', 'Use your cropped clip straight from Video crop'],
      for: 'putting clips together for sharing',
    },
  ];

  readonly faqs: Faq[] = [
    {
      q: 'Are my files stored?',
      a: 'Yes. A copy of each file you open is uploaded and kept in encrypted storage on our servers for 1 year, then deleted automatically. Image and text editing happens in your browser; Video crop and merge run on our servers, and their results are deleted within 2 hours. See the privacy policy for details.',
    },
    {
      q: 'How do I reduce a photo to 20 KB, 50 KB or 100 KB?',
      a: 'Open Resize, choose your image and pick a size such as 20 KB, 50 KB or 100 KB. The tool lowers the quality and, if needed, the pixel size until the file fits, then you download it.',
    },
    {
      q: 'Can I resize an image to exact pixels?',
      a: 'Yes. Open Resize and enter the width and height in pixels. Keep aspect ratio on to avoid stretching the image.',
    },
    {
      q: 'Is it free?',
      a: 'Yes, all tools are free to use with no sign-up and no watermark of ours added to your files.',
    },
    {
      q: 'How do I compare two texts?',
      a: 'Open Text compare, paste or upload the original and the changed text, and click Compare to see the differences side by side or in one unified view.',
    },
  ];
}
