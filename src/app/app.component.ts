import { Component, OnDestroy, WritableSignal, computed, inject, signal, viewChild } from '@angular/core';
import { DOCUMENT, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, Title } from '@angular/platform-browser';
import { ORIGIN, PAGES, PageId, isPlainClick, pageForPath, pageInfo } from './pages';
import { CombineMode, ImageCombineComponent, SendTo } from './image-combine.component';
import { storeCopies } from './doc-upload';
import { DevToolsComponent } from './dev/dev-tools.component';
import { ImageConvertComponent } from './image-convert.component';
import { ImageCropperComponent } from './image-cropper.component';
import { baseName, downloadType, exportImage, isPdf, rotateFile } from './image-edit';
import { Preview, replacePreview } from './preview';
import { ResizeResult, ResizeType, imageSize, resizeImage } from './resize';
import { LandingComponent } from './landing.component';
import { NavBarComponent } from './nav-bar.component';
import { TextCompareComponent } from './text-compare.component';
import { VideoResult } from './video-api';
import { VideoMergeComponent } from './video-merge.component';
import { VideoTrimComponent } from './video-trim.component';
import { WatermarkOptions, WatermarkService } from './watermark.service';

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export type ImageTool = 'crop' | 'resize' | 'watermark';
export type Tool = ImageTool | CombineMode | 'convert' | 'dev' | 'text' | 'video-crop' | 'video-merge';

/** Where the current image / result can be sent next. */
const FORWARD_TARGETS: { id: ImageTool | CombineMode; label: string; icon: string }[] = [
  { id: 'crop', label: 'Crop', icon: '✂️' },
  { id: 'resize', label: 'Resize', icon: '📉' },
  { id: 'watermark', label: 'Watermark', icon: '💧' },
  { id: 'combine', label: 'Combine', icon: '🧩' },
  { id: 'pdf', label: 'Images to PDF', icon: '📄' },
  { id: 'merge-pdf', label: 'Merge PDF', icon: '📑' },
];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DevToolsComponent, FormsModule, ImageCombineComponent, ImageConvertComponent, ImageCropperComponent, LandingComponent, NavBarComponent, TextCompareComponent, VideoMergeComponent, VideoTrimComponent],
  templateUrl: './app.component.html',
})
export class AppComponent implements OnDestroy {
  private readonly watermarker = inject(WatermarkService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly location = inject(Location);
  private readonly titleService = inject(Title);
  private readonly document = inject(DOCUMENT);
  readonly cropper = viewChild(ImageCropperComponent);
  readonly combiner = viewChild<ImageCombineComponent>('combiner');
  readonly merger = viewChild<ImageCombineComponent>('merger');

  // Watermark settings
  text = 'Add watermark';
  addDate = true;
  color = '#d00000';
  opacity = 35;
  sizePercent = 7;
  angle = 30;
  tiled = true;
  imageAsPdf = false;

  // Resize settings
  resizeWidth: number | null = null;
  resizeHeight: number | null = null;
  keepAspect = true;
  maxKb: number | null = null;
  resizeType: ResizeType = 'image/jpeg';
  readonly kbPresets = [20, 50, 100, 200, 500];
  readonly formatBytes = formatBytes;

  // State
  readonly tool = signal<Tool>('crop');
  /** The page the URL shows: the home page or one tool. */
  readonly page = signal<PageId>('home');
  readonly isHome = computed(() => this.page() === 'home');
  /** Pages about images (and home), where the footer tip on readable ID photos applies. */
  readonly isImagePage = computed(() => !['dev', 'text', 'video-crop', 'video-merge'].includes(this.page()));
  readonly current = computed(() => pageInfo(this.page()));
  readonly toolPages = PAGES.filter((p) => p.id !== 'home');
  readonly combineMode = signal<CombineMode>('combine');
  readonly isImageTool = computed(() => ['crop', 'resize', 'watermark'].includes(this.tool()));
  readonly forwardTargets = computed(() => FORWARD_TARGETS.filter((t) => t.id !== this.tool()));
  /** The file as uploaded. */
  readonly original = signal<File | null>(null);
  /** The original with every crop/rotation applied so far. */
  readonly edited = signal<File | null>(null);
  readonly editCount = signal(0);
  readonly fileIsPdf = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly dragging = signal(false);
  readonly editedPreview = signal<Preview | null>(null);
  readonly result = signal<Preview | null>(null);
  /** Pixel size of the edited image (null for a PDF). */
  readonly editedSize = signal<{ width: number; height: number } | null>(null);
  readonly resized = signal<Preview | null>(null);
  readonly resizeInfo = signal<ResizeResult | null>(null);
  /** The Video crop result, offered first in Video merge. */
  readonly croppedVideo = signal<VideoResult | null>(null);

  private debounce?: ReturnType<typeof setTimeout>;
  private resizeDebounce?: ReturnType<typeof setTimeout>;
  private run = 0;
  private resizeRun = 0;

  onFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    storeCopies('crop', input.files?.[0] ? [input.files[0]] : []);
    this.setFile(input.files?.[0]);
    input.value = '';
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    storeCopies('crop', file ? [file] : []);
    this.setFile(file);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  constructor() {
    this.showUrl(this.location.path(), true);
    // Browser back / forward.
    this.location.onUrlChange((url) => this.showUrl(url, false));
  }

  /** A link to a page was clicked: open it here unless it was a new-tab click. */
  navClick(event: MouseEvent, target: PageId): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.navigate(target);
  }

  /** Shows a page in place, gives it its own URL and starts at the top. */
  navigate(target: PageId): void {
    const path = pageInfo(target).path;
    if (pageForPath(this.location.path())?.id !== target) this.location.go(path);
    this.show(target);
    window.scrollTo({ top: 0 });
  }

  /** A combined image / PDF was sent to crop, resize or watermark. */
  openFromCombine(send: SendTo): void {
    this.navigate(send.tool);
    this.setFile(send.file);
  }

  clear(): void {
    this.original.set(null);
    this.setEdited(null);
    this.editCount.set(0);
    this.error.set('');
  }

  /** The current tool's output: the cropped/rotated file, the resized or the watermarked result. */
  outputBlob(): Blob | null {
    switch (this.tool()) {
      case 'crop':
        return this.edited();
      case 'resize':
        return this.fileIsPdf() ? null : (this.resized()?.blob ?? null);
      case 'watermark':
        return this.result()?.blob ?? null;
      default:
        return null;
    }
  }

  canForward(target: ImageTool | CombineMode): boolean {
    const blob = this.outputBlob();
    if (!blob || this.busy()) return false;
    // Only the watermark and merge tools take PDFs.
    return target === 'watermark' || target === 'merge-pdf' || blob.type !== 'application/pdf';
  }

  /** Sends the current output on to another tool, which then works on it. */
  forward(target: ImageTool | CombineMode): void {
    const from = this.tool();
    const blob = this.outputBlob();
    if (!blob || !this.canForward(target)) return;
    const name = from === 'crop' ? this.edited()!.name : (from === 'resize' ? this.resized() : this.result())!.name;
    const file = blob instanceof File ? blob : new File([blob], name, { type: blob.type });
    if (target === 'combine' || target === 'pdf' || target === 'merge-pdf') {
      (target === 'merge-pdf' ? this.merger() : this.combiner())?.add([file]);
      this.navigate(target);
    } else if (from === 'crop') {
      // Crop/rotate already edits the shared image — just switch (keeps "undo all").
      this.navigate(target);
    } else {
      this.navigate(target);
      this.setFile(file);
    }
  }

  async applyCrop(): Promise<void> {
    const cropper = this.cropper();
    if (cropper) await this.edit(() => cropper.crop(), 'Could not crop this image.');
  }

  rotate(deg: 90 | -90 | 180): Promise<void> {
    return this.edit(() => rotateFile(this.edited()!, deg), 'Could not rotate this file.');
  }

  undoAll(): void {
    this.setEdited(this.original());
    this.editCount.set(0);
  }

  /** Download the crop/rotate result without a watermark. */
  async downloadEdited(): Promise<void> {
    const edited = this.edited();
    const original = this.original();
    if (!edited || !original) return;
    if (this.fileIsPdf()) {
      saveBlob(edited, baseName(original) + '_edited.pdf');
      return;
    }
    const type = downloadType(original);
    saveBlob(await exportImage(edited, type), baseName(original) + '_edited' + (type === 'image/png' ? '.png' : '.jpg'));
  }

  /** Called on every watermark settings change — re-renders shortly after. */
  changed(): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.render(), 250);
  }

  /** Width edited — with the aspect ratio locked, the height follows. */
  widthChanged(): void {
    const size = this.editedSize();
    if (this.keepAspect && size) {
      this.resizeHeight = this.resizeWidth ? Math.max(1, Math.round((this.resizeWidth * size.height) / size.width)) : null;
    }
    this.resizeChanged();
  }

  heightChanged(): void {
    const size = this.editedSize();
    if (this.keepAspect && size) {
      this.resizeWidth = this.resizeHeight ? Math.max(1, Math.round((this.resizeHeight * size.width) / size.height)) : null;
    }
    this.resizeChanged();
  }

  setMaxKb(kb: number | null): void {
    this.maxKb = kb;
    this.resizeChanged();
  }

  /** Called on every resize settings change — re-renders shortly after. */
  resizeChanged(): void {
    clearTimeout(this.resizeDebounce);
    this.resizeDebounce = setTimeout(() => this.renderResize(), 300);
  }

  /** Shows the page for a URL; an unknown URL shows the home page. */
  private showUrl(url: string, first: boolean): void {
    const page = pageForPath(url);
    if (!page && first) this.location.replaceState('/');
    this.show(page?.id ?? 'home');
  }

  private show(target: PageId): void {
    this.page.set(target);
    if (target !== 'home') {
      this.tool.set(target);
      if (target === 'combine' || target === 'pdf') this.combineMode.set(target);
      this.error.set('');
      this.refresh();
    }
    const info = pageInfo(target);
    this.titleService.setTitle(info.title);
    this.document.querySelector('link[rel="canonical"]')?.setAttribute('href', ORIGIN + info.path);
    this.document.querySelector('meta[property="og:url"]')?.setAttribute('content', ORIGIN + info.path);
    this.document.querySelector('meta[property="og:title"]')?.setAttribute('content', info.title);
  }

  /** Renders the current tool's result if it is not there yet. */
  private refresh(): void {
    if (!this.edited()) return;
    if (this.tool() === 'watermark' && !this.result()) this.render();
    if (this.tool() === 'resize' && !this.fileIsPdf() && !this.resized()) this.renderResize();
  }

  ngOnDestroy(): void {
    clearTimeout(this.debounce);
    clearTimeout(this.resizeDebounce);
    this.setEdited(null);
  }

  private setFile(file: File | undefined): void {
    if (!file) return;
    if (!ACCEPTED.includes(file.type) && !isPdf(file)) {
      this.error.set('Please choose a JPG, PNG, WEBP image or a PDF.');
      return;
    }
    this.error.set('');
    this.original.set(file);
    this.fileIsPdf.set(isPdf(file));
    this.editCount.set(0);
    this.setEdited(file);
    this.refresh();
  }

  private async edit(op: () => Promise<File>, failure: string): Promise<void> {
    if (!this.edited() || this.busy()) return;
    this.busy.set(true);
    try {
      this.setEdited(await op());
      this.editCount.update((n) => n + 1);
      this.error.set('');
    } catch (e) {
      console.error(e);
      this.error.set(failure);
    } finally {
      this.busy.set(false);
    }
  }

  /** Replaces the edited file; the watermark result is stale from here on. */
  private setEdited(file: File | null): void {
    this.run++;
    this.busy.set(false);
    this.edited.set(file);
    this.replacePreview(this.editedPreview, file, file?.name ?? '');
    this.replacePreview(this.result, null, '');
    this.resizeRun++;
    this.replacePreview(this.resized, null, '');
    this.resizeInfo.set(null);
    this.editedSize.set(null);
    if (file && !isPdf(file)) {
      imageSize(file).then(
        (size) => this.edited() === file && this.editedSize.set(size),
        () => undefined,
      );
    }
  }

  private async render(): Promise<void> {
    const file = this.edited();
    const original = this.original();
    if (!file || !original) return;
    const opts = this.watermarkOptions();
    if (!opts) {
      this.replacePreview(this.result, null, '');
      return;
    }
    const run = ++this.run;
    this.busy.set(true);
    try {
      const out = await this.watermarker.watermark(file, opts, {
        baseName: baseName(original),
        imageType: downloadType(original),
        imageAsPdf: this.imageAsPdf,
      });
      if (run !== this.run) return; // a newer render superseded this one
      this.error.set('');
      this.replacePreview(this.result, out.blob, out.fileName);
    } catch (e) {
      if (run !== this.run) return;
      console.error(e);
      this.replacePreview(this.result, null, '');
      this.error.set(
        this.fileIsPdf()
          ? 'Could not watermark this PDF. It may be password-protected, or the text has characters the PDF font does not support (use plain English letters).'
          : 'Could not read this image.',
      );
    } finally {
      if (run === this.run) this.busy.set(false);
    }
  }

  /** The current watermark settings, or null when there is no text to stamp. */
  private watermarkOptions(): WatermarkOptions | null {
    const lines = [this.text.trim(), this.addDate ? todayDdMmYyyy() : ''].filter(Boolean);
    if (!lines.length) return null;
    return {
      lines,
      color: this.color,
      opacity: this.opacity / 100,
      sizePercent: this.sizePercent,
      angle: this.angle,
      tiled: this.tiled,
    };
  }

  private async renderResize(): Promise<void> {
    const file = this.edited();
    const original = this.original();
    if (!file || !original || this.fileIsPdf()) return;
    const run = ++this.resizeRun;
    this.busy.set(true);
    try {
      const out = await resizeImage(file, {
        width: this.resizeWidth,
        height: this.resizeHeight,
        maxKb: this.maxKb,
        type: this.resizeType,
      });
      if (run !== this.resizeRun) return;
      this.error.set('');
      const ext = { 'image/png': '.png', 'image/webp': '.webp' }[out.blob.type] ?? '.jpg';
      this.resizeInfo.set(out);
      this.replacePreview(this.resized, out.blob, baseName(original) + '_resized' + ext);
    } catch (e) {
      if (run !== this.resizeRun) return;
      console.error(e);
      this.resizeInfo.set(null);
      this.replacePreview(this.resized, null, '');
      this.error.set('Could not resize this image.');
    } finally {
      if (run === this.resizeRun) this.busy.set(false);
    }
  }

  private replacePreview(target: WritableSignal<Preview | null>, blob: Blob | null, name: string): void {
    replacePreview(this.sanitizer, target, blob, name);
  }
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

function todayDdMmYyyy(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}
