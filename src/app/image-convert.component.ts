import { Component, OnDestroy, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConvertFormat, FORMATS, UnsupportedFormatError, convertImage, formatInfo } from './convert';
import { storeCopies } from './doc-upload';
import { baseName } from './image-edit';

/** Files the converter opens: anything image/* plus extensions some systems report without a type. */
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|avif|svg|ico|tiff?|heic)$/i;

interface Item {
  id: number;
  file: File;
  /** Object URL of the original, for the thumbnail. */
  thumb: string;
  /** The converted file, once ready. */
  result: { blob: Blob; url: string; name: string } | null;
  error: string;
}

/**
 * Converts one or more images to JPG, JPEG, PNG, WEBP, BMP or ICO in the
 * browser. Every image is re-converted when a setting changes.
 */
@Component({
  selector: 'app-image-convert',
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
        <input type="file" accept="image/*,.heic,.ico,.svg" multiple (change)="onFileInput($event)" hidden />
        @if (items().length) {
          <strong>➕ Add more images</strong>
        } @else {
          <span class="drop-icon" aria-hidden="true">🖼️</span>
          <strong>Click to choose images</strong>
          <span>or drag &amp; drop them here</span>
          <small>JPG, JPEG, PNG, WEBP, GIF, BMP, AVIF, SVG or ICO — as many as you like</small>
        }
      </label>

      <div class="field">
        <span>🔄 Convert to</span>
        <div class="chips">
          @for (f of formats; track f.id) {
            <button type="button" class="secondary" [class.active]="format === f.id" (click)="setFormat(f.id)">
              {{ f.label }}
            </button>
          }
        </div>
      </div>

      @if (info().lossy) {
        <label class="field">
          <span>✨ Quality <em>{{ quality }}%</em></span>
          <input type="range" min="10" max="100" [(ngModel)]="quality" (ngModelChange)="changed()" />
        </label>
      }
      @if (info().opaque) {
        <label class="field color">
          <span>🎨 Background for transparent areas</span>
          <input type="color" [(ngModel)]="background" (ngModelChange)="changed()" />
        </label>
      }
      @if (format === 'ico') {
        <label class="field">
          <span>📏 Icon size</span>
          <select [(ngModel)]="icoSize" (ngModelChange)="changed()">
            @for (s of icoSizes; track s) {
              <option [ngValue]="s">{{ s }} × {{ s }} px</option>
            }
          </select>
        </label>
      }

      @if (items().length) {
        <ol class="items">
          @for (item of items(); track item.id; let i = $index) {
            <li [class.selected]="selected() === item.id" (click)="selected.set(item.id)">
              <img [src]="item.thumb" alt="" />
              <span class="name" [title]="item.file.name">
                {{ item.file.name }}
                <small>
                  @if (item.error) {
                    <span class="bad">{{ item.error }}</span>
                  } @else if (item.result) {
                    {{ formatBytes(item.file.size) }} → {{ formatBytes(item.result.blob.size) }}
                  } @else {
                    ⏳ Converting…
                  }
                </small>
              </span>
              <a
                class="icon"
                title="Download"
                [class.disabled]="!item.result"
                [attr.href]="item.result?.url"
                [attr.download]="item.result?.name"
                (click)="$event.stopPropagation()"
              >⬇</a>
              <button type="button" class="icon" title="Remove" (click)="remove(i); $event.stopPropagation()">✕</button>
            </li>
          }
        </ol>
        <button type="button" class="link" (click)="clear()">🗑️ Remove all</button>

        <button type="button" class="primary" [disabled]="busy() || !readyCount()" (click)="downloadAll()">
          {{ busy() ? '⏳ Converting…' : items().length > 1 ? '⬇️ Download all (' + readyCount() + ')' : '⬇️ Download ' + info().label }}
        </button>
      }

      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
    </section>

    <section class="panel preview">
      @if (current(); as item) {
        @if (item.result) {
          <img [src]="item.result.url" [alt]="item.result.name" />
        } @else {
          <p class="empty">{{ item.error || '⏳ Converting…' }}</p>
        }
      } @else {
        <p class="empty">👀 The converted image shows up here</p>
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
      cursor: pointer;
    }
    .items li.selected {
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
    .items .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.85rem;
    }
    .items small {
      display: block;
      color: #6b5c44;
    }
    .items .bad {
      color: #b42318;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      flex: none;
      border: 1px solid #dccca6;
      border-radius: 6px;
      background: #fff;
      color: inherit;
      cursor: pointer;
      font: inherit;
      line-height: 1;
      text-decoration: none;
    }
    .icon.disabled {
      opacity: 0.4;
      pointer-events: none;
    }
  `,
})
export class ImageConvertComponent implements OnDestroy {
  readonly formats = FORMATS;
  readonly icoSizes = [16, 32, 48, 64, 128, 256];
  readonly formatBytes = formatBytes;

  // Settings
  format: ConvertFormat = 'jpg';
  quality = 92;
  background = '#ffffff';
  icoSize = 256;

  readonly items = signal<Item[]>([]);
  readonly selected = signal<number | null>(null);
  readonly dragging = signal(false);
  readonly error = signal('');
  readonly settings = signal(0); // bumped on every settings change, for info()
  readonly info = computed(() => (this.settings(), formatInfo(this.format)));
  readonly current = computed(() => this.items().find((i) => i.id === this.selected()) ?? null);
  readonly readyCount = computed(() => this.items().filter((i) => i.result).length);
  readonly busy = computed(() => this.items().some((i) => !i.result && !i.error));

  private nextId = 1;
  private run = 0;
  private debounce?: ReturnType<typeof setTimeout>;

  onFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.add(input.files);
    input.value = '';
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.add(event.dataTransfer?.files);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  add(files: ArrayLike<File> | null | undefined): void {
    const all = Array.from(files ?? []);
    const images = all.filter((f) => f.type.startsWith('image/') || IMAGE_EXT.test(f.name));
    this.error.set(images.length < all.length ? 'Some files were skipped — only images can be converted.' : '');
    if (!images.length) return;
    storeCopies('convert', images);
    const added = images.map((file) => ({
      id: this.nextId++,
      file,
      thumb: URL.createObjectURL(file),
      result: null,
      error: '',
    }));
    this.items.update((list) => [...list, ...added]);
    if (this.selected() === null) this.selected.set(added[0].id);
    for (const item of added) this.convert(item.id, this.run);
  }

  setFormat(format: ConvertFormat): void {
    this.format = format;
    this.changed();
  }

  /** A setting changed: re-convert every image shortly after. */
  changed(): void {
    this.settings.update((n) => n + 1);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.convertAll(), 250);
  }

  remove(index: number): void {
    const item = this.items()[index];
    this.revoke(item);
    this.items.update((list) => list.filter((_, j) => j !== index));
    if (this.selected() === item.id) this.selected.set(this.items()[0]?.id ?? null);
  }

  clear(): void {
    this.items().forEach((i) => this.revoke(i));
    this.items.set([]);
    this.selected.set(null);
    this.error.set('');
  }

  /** Saves every converted image; browsers may ask once to allow several downloads. */
  async downloadAll(): Promise<void> {
    for (const item of this.items()) {
      if (!item.result) continue;
      const a = document.createElement('a');
      a.href = item.result.url;
      a.download = item.result.name;
      a.click();
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.debounce);
    this.items().forEach((i) => this.revoke(i));
  }

  private convertAll(): void {
    const run = ++this.run;
    this.items.update((list) => list.map((i) => this.patched(i, { result: null, error: '' })));
    for (const item of this.items()) this.convert(item.id, run);
  }

  private async convert(id: number, run: number): Promise<void> {
    const item = this.items().find((i) => i.id === id);
    if (!item) return;
    const info = formatInfo(this.format);
    try {
      const blob = await convertImage(item.file, {
        format: this.format,
        quality: this.quality / 100,
        background: this.background,
        icoSize: this.icoSize,
      });
      if (run !== this.run || !this.items().some((i) => i.id === id)) return; // superseded or removed
      const result = { blob, url: URL.createObjectURL(blob), name: `${baseName(item.file)}.${info.id}` };
      this.items.update((list) => list.map((i) => (i.id === id ? this.patched(i, { result }) : i)));
    } catch (e) {
      if (run !== this.run) return;
      console.error(e);
      const error =
        e instanceof UnsupportedFormatError
          ? `This browser cannot save ${e.format} — pick another format`
          : 'Could not read this image';
      this.items.update((list) => list.map((i) => (i.id === id ? this.patched(i, { error }) : i)));
    }
  }

  /** A copy of `item` with `change`, revoking its old result URL if that is replaced. */
  private patched(item: Item, change: Partial<Item>): Item {
    if ('result' in change && item.result && item.result !== change.result) URL.revokeObjectURL(item.result.url);
    return { ...item, ...change };
  }

  private revoke(item: Item): void {
    URL.revokeObjectURL(item.thumb);
    if (item.result) URL.revokeObjectURL(item.result.url);
  }
}

function formatBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
