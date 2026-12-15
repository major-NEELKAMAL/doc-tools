import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, computed, input, output, signal, viewChild } from '@angular/core';
import { PageId, PageInfo, isPlainClick } from './pages';

/** Below this width every link goes into the hamburger menu and the bar shows only the logo. */
const MOBILE_MAX = 600;
/** Space kept between the links, and for the hamburger button (px). */
const GAP = 4;
const MENU_BUTTON = 48;

/**
 * Top navigation bar: the logo on the left, tool links on the right. Links that
 * do not fit on one line move into the hamburger menu; on phones they all do.
 */
@Component({
  selector: 'app-nav-bar',
  standalone: true,
  template: `
    <header class="nav-bar" #bar>
      <a href="/" class="nav-logo" aria-label="image-picture.com — Home" (click)="click($event, 'home')">
        <img src="logo.svg" alt="" width="38" height="38" />
        <span class="nav-name">image-picture<span>.com</span></span>
      </a>

      <nav class="nav-links" aria-label="Tools">
        @for (p of shown(); track p.id) {
          <a [href]="p.path" [class.active]="p.id === active()" (click)="click($event, p.id)">
            <span aria-hidden="true">{{ p.icon }}</span> {{ p.tab }}
          </a>
        }
      </nav>

      @if (hidden().length) {
        <button
          type="button"
          class="nav-burger"
          [class.open]="menuOpen()"
          [attr.aria-expanded]="menuOpen()"
          aria-controls="nav-menu"
          aria-label="Menu"
          (click)="toggle($event)"
        >
          <span></span><span></span><span></span>
        </button>
      }

      @if (menuOpen() && hidden().length) {
        <nav id="nav-menu" class="nav-menu" aria-label="More tools">
          @for (p of hidden(); track p.id) {
            <a [href]="p.path" [class.active]="p.id === active()" (click)="click($event, p.id)">
              <span aria-hidden="true">{{ p.icon }}</span> {{ p.tab }}
            </a>
          }
        </nav>
      }

      <!-- Every link, laid out off-screen, to measure how wide each one is. -->
      <div class="nav-measure" #measure aria-hidden="true">
        @for (p of pages(); track p.id) {
          <a><span>{{ p.icon }}</span> {{ p.tab }}</a>
        }
      </div>
    </header>
  `,
})
export class NavBarComponent implements AfterViewInit, OnDestroy {
  readonly pages = input.required<PageInfo[]>();
  readonly active = input<PageId>('home');
  readonly go = output<PageId>();

  private readonly bar = viewChild.required<ElementRef<HTMLElement>>('bar');
  private readonly measure = viewChild.required<ElementRef<HTMLElement>>('measure');

  /** How many links fit in the bar; the rest go into the menu. */
  private readonly fit = signal(0);
  readonly menuOpen = signal(false);
  readonly shown = computed(() => this.pages().slice(0, this.fit()));
  readonly hidden = computed(() => this.pages().slice(this.fit()));

  private observer?: ResizeObserver;

  ngAfterViewInit(): void {
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(this.bar().nativeElement);
    // Emoji / web fonts can change the widths once they have loaded.
    document.fonts?.ready.then(() => this.layout());
    this.layout();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  /** Works out how many links fit next to the logo at the current width. */
  private layout(): void {
    const total = this.pages().length;
    if (window.innerWidth <= MOBILE_MAX) {
      this.fit.set(0);
      return;
    }
    const widths = Array.from(this.measure().nativeElement.children, (el) => (el as HTMLElement).offsetWidth);
    const bar = this.bar().nativeElement;
    const logo = bar.querySelector<HTMLElement>('.nav-logo')!;
    const style = getComputedStyle(bar);
    const room =
      bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - logo.offsetWidth - 16;

    const all = widths.reduce((sum, w) => sum + w + GAP, 0);
    if (all <= room) {
      this.fit.set(total);
      this.menuOpen.set(false);
      return;
    }
    let used = MENU_BUTTON;
    let n = 0;
    while (n < total && used + widths[n] + GAP <= room) used += widths[n++] + GAP;
    this.fit.set(n);
  }

  click(event: MouseEvent, id: PageId): void {
    this.menuOpen.set(false);
    if (!isPlainClick(event)) return;
    event.preventDefault();
    this.go.emit(id);
  }

  toggle(event: MouseEvent): void {
    event.stopPropagation();
    this.menuOpen.update((open) => !open);
  }

  /** Clicking anywhere outside the open menu closes it. */
  @HostListener('document:click', ['$event'])
  outside(event: MouseEvent): void {
    if (this.menuOpen() && !this.bar().nativeElement.contains(event.target as Node)) this.menuOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.menuOpen.set(false);
  }
}
