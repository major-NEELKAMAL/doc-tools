import { Component, OnDestroy, OnInit, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { MergeError, PageSize, canvasesToPdf, mergeToPdf, stackImages } from './combine';
import { storeCopies } from './doc-upload';
import { baseName, canvasToBlob, isPdf, loadCanvas } from './image-edit';
import { whitenPaper } from './paper';
import { Preview, replacePreview } from './preview';

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * 'combine' stacks the images top to bottom; 'pdf' makes one PDF page per
 * image; 'merge-pdf' joins PDFs, and images as pages of their own, into one PDF.
 */
export type CombineMode = 'combine' | 'pdf' | 'merge-pdf';

/** A result sent on to one of the single-image tools. */
export interface SendTo {
  tool: 'crop' | 'resize' | 'watermark';
  file: File;
}

interface Item {
  id: number;
  file: File;
  url: string;
  pdf: boolean;
}

/**
 * Several files in a user-chosen order, turned into one tall image, a one-page
 * PDF of that image, a PDF with a page per image, or PDFs merged into one.
 */
@Component({
  selector: 'app-image-combine',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="panel controls">
      <label
        class="drop"
        [class.small]="items().length"
        [class.over]="dragging()"
        (dragover)="onDragOver($event)"
        (dragleave)="dragging.set(false)"
        (drop)="onDrop($event)"
      >
        <input type="file" [accept]="accept()" multiple (change)="onFileInput($event)" hidden />
        @if (items().length) {
          <strong>➕ Add more {{ merging() ? 'files' : 'images' }}</strong>
        } @else {
          <span class="drop-icon" aria-hidden="true">{{ merging() ? '📑' : '🖼️' }}</span>
          <strong>Click to choose {{ merging() ? 'PDFs' : 'images' }}</strong>
          <span>or drag &amp; drop them here</span>
          <small>{{ merging() ? 'PDF, JPG, PNG or WEBP' : 'JPG, PNG or WEBP' }} — pick as many as you need</small>
        }
      </label>

      @if (items().length) {
        <p class="step">
          ↕️ {{ mode() === 'combine' ? 'Top to bottom' : merging() ? 'File order' : 'Page order' }} — drag to reorder or use the arrows.
        </p>
        <ol class="items">
          @for (item of items(); track item.id; let i = $index, first = $first, last = $last) {
            <li
              draggable="true"
              [class.drag-over]="dragOver() === i"
              (dragstart)="dragFrom = i"
              (dragover)="onItemDragOver($event, i)"
              (dragleave)="dragOver.set(null)"
              (drop)="onItemDrop($event, i)"
              (dragend)="dragFrom = null; dragOver.set(null)"
            >
              @if (item.pdf) {
                <span class="pdf-icon" aria-hidden="true">📄</span>
              } @else {
                <img [src]="item.url" alt="" />
              }
              <span class="name" [title]="item.file.name">{{ i + 1 }}. {{ item.file.name }}</span>
              <button type="button" class="icon" title="Move up" [disabled]="first" (click)="move(i, -1)">↑</button>
              <button type="button" class="icon" title="Move down" [disabled]="last" (click)="move(i, 1)">↓</button>
              <button type="button" class="icon" title="Remove" (click)="remove(i)">✕</button>
            </li>
          }
        </ol>
        <button type="button" class="link" (click)="clear()">🗑️ Remove all</button>

        @if (mode() === 'combine') {
          <div class="field">
            <span>💾 Save as</span>
            <div class="tabs">
              <button type="button" [class.active]="output === 'image'" (click)="output = 'image'; changed()">🖼️ Image</button>
              <button type="button" [class.active]="output === 'pdf'" (click)="output = 'pdf'; changed()">📄 PDF</button>
            </div>
          </div>
          <label class="check">
            <input type="checkbox" [(ngModel)]="sameWidth" (ngModelChange)="changed()" />
            📏 Make all images the same width
          </label>
          <label class="field">
            <span>↕️ Space between images <em>{{ gap }} px</em></span>
            <input type="range" min="0" max="80" step="2" [(ngModel)]="gap" (ngModelChange)="changed()" />
          </label>
        }

        @if (mode() === 'pdf' || (mode() === 'combine' && output === 'pdf') || merging()) {
          <div class="field">
            <span>📄 Page size</span>
            <div class="tabs">
              <button type="button" [class.active]="pageSize === 'fit'" (click)="pageSize = 'fit'; changed()">
                {{ merging() ? '↔️ Keep original' : '🖼️ Fit to image' }}
              </button>
              <button type="button" [class.active]="pageSize === 'a4'" (click)="pageSize = 'a4'; changed()">
                📃 {{ merging() ? 'All same (A4)' : 'A4' }}
              </button>
            </div>
          </div>
          @if (merging() && pageSize === 'a4') {
            <label class="check">
              <input type="checkbox" [(ngModel)]="upright" (ngModelChange)="changed()" />
              📏 Same width for wide (landscape) pages too
            </label>
          }
        }

        @if (hasImages()) {
          <label class="check">
            <input type="checkbox" [(ngModel)]="whiten" (ngModelChange)="changed()" />
            📃 Make the paper background white
          </label>
          @if (whiten) {
            <label class="field">
              <span>⚪ Whiteness <em>{{ whiteness }}%</em></span>
              <input type="range" min="0" max="100" step="5" [(ngModel)]="whiteness" (ngModelChange)="changed()" />
            </label>
            <p class="step">
              For photos of paper that look blue, yellow or grey. Lower it if a faint signature or stamp fades.
              {{ merging() ? 'Changes the images only, not the pages of your PDFs.' : '' }}
            </p>
          }
        }
      }

      @if (error()) {
        <p class="error">{{ error() }}</p>
      }

      @if (items().length) {
        <a class="download" [class.disabled]="!result() || busy()" [attr.href]="result()?.url" [attr.download]="result()?.name">
          {{ busy() ? '⏳ Working…' : '⬇️ Download' }}
        </a>
        @if (result(); as r) {
          <small class="hint">{{ r.name }}</small>
          <div class="forward">
            <span>➡️ Use this result in</span>
            <div class="chips">
              @if (!r.pdfUrl) {
                <button type="button" class="secondary" [disabled]="busy()" (click)="sendTo('crop')">✂️ Crop →</button>
                <button type="button" class="secondary" [disabled]="busy()" (click)="sendTo('resize')">📉 Resize →</button>
              }
              <button type="button" class="secondary" [disabled]="busy()" (click)="sendTo('watermark')">💧 Watermark →</button>
            </div>
          </div>
        }
      }
    </section>

    <section class="panel preview">
      @if (result(); as r) {
        @if (r.pdfUrl) {
          <iframe [src]="r.pdfUrl" title="PDF preview"></iframe>
        } @else {
          <img [src]="r.url" alt="Combined preview" />
        }
      } @else {
        <p class="empty">{{ busy() ? '⏳ Working…' : '👀 The preview shows up here' }}</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: contents;
    }
    .drop.small {
      padding: 12px;
    }
    .items {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .items li {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px;
      background: #faf4e6;
      border: 1px solid transparent;
      border-radius: 8px;
      cursor: grab;
    }
    .items li.drag-over {
      border-color: #2c6e63;
      background: #f0f6f0;
    }
    .items img {
      width: 44px;
      height: 44px;
      object-fit: cover;
      border-radius: 4px;
      flex: none;
    }
    .items .pdf-icon {
      width: 44px;
      flex: none;
      font-size: 1.6rem;
      text-align: center;
    }
    .items .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.85rem;
    }
    .icon {
      width: 28px;
      height: 28px;
      flex: none;
      border: 1px solid #dccca6;
      border-radius: 6px;
      background: #fff;
      cursor: pointer;
      font: inherit;
      line-height: 1;
    }
    .preview img {
      max-height: none;
    }
    .preview:has(img) {
      align-items: flex-start;
      max-height: 85vh;
      overflow: auto;
    }
  `,
})
export class ImageCombineComponent implements OnInit, OnDestroy {
  private readonly sanitizer = inject(DomSanitizer);

  readonly mode = input.required<CombineMode>();
  /** The current result, to be opened in the crop, resize or watermark tool. */
  readonly send = output<SendTo>();

  // Settings
  output: 'image' | 'pdf' = 'image';
  sameWidth = true;
  gap = 0;
  pageSize: PageSize = 'fit';
  /** Merge PDF: wide pages also go on a portrait sheet. */
  upright = true;
  whiten = false;
  whiteness = 50;

  // State
  readonly items = signal<Item[]>([]);
  readonly merging = computed(() => this.mode() === 'merge-pdf');
  readonly hasImages = computed(() => this.items().some((it) => !it.pdf));
  readonly accept = computed(() => ACCEPTED.join(',') + (this.merging() ? ',application/pdf,.pdf' : ''));
  readonly busy = signal(false);
  readonly error = signal('');
  readonly dragging = signal(false);
  readonly dragOver = signal<number | null>(null);
  readonly result = signal<Preview | null>(null);
  dragFrom: number | null = null;

  private nextId = 0;
  private debounce?: ReturnType<typeof setTimeout>;
  private run = 0;

  constructor() {
    // Switching between "Combine" and "Images to PDF" keeps the images but re-renders.
    effect(() => {
      this.mode();
      untracked(() => this.changed());
    });
  }

  ngOnInit(): void {
    // Files rarely share a page size, so start with uniform pages.
    if (this.merging()) this.pageSize = 'a4';
  }

  onFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    storeCopies('combine', input.files);
    this.addFiles(input.files);
    input.value = '';
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    storeCopies('combine', event.dataTransfer?.files);
    this.addFiles(event.dataTransfer?.files);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    // Reordering a list item is not a file drop.
    if (this.dragFrom === null) this.dragging.set(true);
  }

  onItemDragOver(event: DragEvent, i: number): void {
    if (this.dragFrom === null) return;
    event.preventDefault();
    this.dragOver.set(i);
  }

  onItemDrop(event: DragEvent, to: number): void {
    if (this.dragFrom === null) return;
    event.preventDefault();
    const from = this.dragFrom;
    this.dragFrom = null;
    this.dragOver.set(null);
    if (from !== to) this.reorder(from, to);
  }

  move(i: number, by: -1 | 1): void {
    this.reorder(i, i + by);
  }

  remove(i: number): void {
    URL.revokeObjectURL(this.items()[i].url);
    this.items.update((list) => list.filter((_, j) => j !== i));
    this.changed();
  }

  clear(): void {
    this.items().forEach((it) => URL.revokeObjectURL(it.url));
    this.items.set([]);
    this.error.set('');
    this.changed();
  }

  sendTo(tool: SendTo['tool']): void {
    const r = this.result();
    if (r) this.send.emit({ tool, file: new File([r.blob], r.name, { type: r.blob.type }) });
  }

  /** Adds files sent over from another tool. */
  add(files: File[]): void {
    this.addFiles(files);
  }

  changed(): void {
    clearTimeout(this.debounce);
    this.run++; // whatever is rendering now is stale
    this.busy.set(this.items().length > 0);
    this.debounce = setTimeout(() => this.render(), 250);
  }

  ngOnDestroy(): void {
    clearTimeout(this.debounce);
    this.run++;
    this.items().forEach((it) => URL.revokeObjectURL(it.url));
    replacePreview(this.sanitizer, this.result, null, '');
  }

  private addFiles(list: FileList | File[] | null | undefined): void {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const usable = files.filter((f) => ACCEPTED.includes(f.type) || (this.merging() && isPdf(f)));
    const kinds = this.merging() ? 'PDFs and JPG, PNG or WEBP images' : 'JPG, PNG and WEBP images';
    this.error.set(usable.length < files.length ? `Only ${kinds} can be added — the rest were skipped.` : '');
    if (!usable.length) return;
    this.items.update((items) => [
      ...items,
      ...usable.map((file) => ({ id: this.nextId++, file, url: URL.createObjectURL(file), pdf: isPdf(file) })),
    ]);
    this.changed();
  }

  private reorder(from: number, to: number): void {
    this.items.update((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
    this.changed();
  }

  /** Reads an image, with its paper made white if that is switched on. */
  private async load(file: File): Promise<HTMLCanvasElement> {
    const canvas = await loadCanvas(file);
    if (this.whiten) whitenPaper(canvas, this.whiteness);
    return canvas;
  }

  private async render(): Promise<void> {
    const files = this.items().map((it) => it.file);
    const run = this.run;
    if (!files.length) {
      replacePreview(this.sanitizer, this.result, null, '');
      this.busy.set(false);
      return;
    }
    const base = baseName(files[0]);
    try {
      let blob: Blob;
      let name: string;
      if (this.mode() !== 'combine') {
        blob = await mergeToPdf(files, this.pageSize, this.merging() && this.upright, (f) => this.load(f));
        name = base + (this.merging() ? '_merged' : files.length > 1 ? '_combined' : '') + '.pdf';
      } else {
        const canvases = [];
        for (const f of files) canvases.push(await this.load(f));
        const canvas = stackImages(canvases, { sameWidth: this.sameWidth, gap: this.gap });
        if (this.output === 'pdf') {
          blob = await canvasesToPdf([canvas], this.pageSize);
          name = base + '_combined.pdf';
        } else {
          const png = files.every((f) => f.type === 'image/png');
          blob = await canvasToBlob(canvas, png ? 'image/png' : 'image/jpeg');
          name = base + '_combined' + (png ? '.png' : '.jpg');
        }
      }
      if (run !== this.run) return; // a newer render superseded this one
      this.error.set('');
      replacePreview(this.sanitizer, this.result, blob, name);
    } catch (e) {
      if (run !== this.run) return;
      console.error(e);
      replacePreview(this.sanitizer, this.result, null, '');
      this.error.set(
        !(e instanceof MergeError)
          ? 'Could not read one of the images. Try removing it, or save it again as JPG / PNG.'
          : e.encrypted
            ? `"${e.file.name}" is password-protected. Remove its password first, or remove it from the list.`
            : `Could not read "${e.file.name}". Remove it from the list, or save it again and retry.`,
      );
    } finally {
      if (run === this.run) this.busy.set(false);
    }
  }
}
