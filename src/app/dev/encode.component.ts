import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fromBase64, fromHex, fromUtf8, toBase64, toBase64Url, toHex, utf8 } from './crypto-lib';
import { DEV_STYLES, copyText, errorText } from './dev-shared';

type Codec = 'base64' | 'base64url' | 'url' | 'url-full' | 'hex' | 'html' | 'unicode' | 'binary';

const CODECS: { id: Codec; label: string; encode: (s: string) => string; decode: (s: string) => string }[] = [
  { id: 'base64', label: 'Base64', encode: (s) => toBase64(utf8(s)), decode: (s) => fromUtf8(fromBase64(s)) },
  { id: 'base64url', label: 'Base64URL', encode: (s) => toBase64Url(utf8(s)), decode: (s) => fromUtf8(fromBase64(s)) },
  { id: 'url', label: 'URL (component)', encode: encodeURIComponent, decode: (s) => decodeURIComponent(s.replace(/\+/g, ' ')) },
  { id: 'url-full', label: 'URL (full address)', encode: encodeURI, decode: decodeURI },
  { id: 'hex', label: 'Hex', encode: (s) => toHex(utf8(s)), decode: (s) => fromUtf8(fromHex(s)) },
  {
    id: 'html',
    label: 'HTML entities',
    encode: (s) =>
      s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!),
    decode: (s) => new DOMParser().parseFromString(`<!doctype html><body>${s}`, 'text/html').body.textContent ?? '',
  },
  {
    id: 'unicode',
    label: 'Unicode escapes (\\uXXXX)',
    encode: (s) =>
      Array.from(s, (ch) => {
        const cp = ch.codePointAt(0)!;
        if (cp < 128) return ch;
        return cp > 0xffff ? `\\u{${cp.toString(16)}}` : '\\u' + cp.toString(16).padStart(4, '0');
      }).join(''),
    decode: (s) =>
      s.replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})/gi, (_, a, b) => String.fromCodePoint(parseInt(a ?? b, 16))),
  },
  {
    id: 'binary',
    label: 'Binary (bits)',
    encode: (s) => Array.from(utf8(s), (b) => b.toString(2).padStart(8, '0')).join(' '),
    decode: (s) => {
      const bits = s.replace(/\s/g, '');
      if (/[^01]/.test(bits) || bits.length % 8) throw new Error('Binary must be groups of 8 zeros and ones');
      return fromUtf8(Uint8Array.from(bits.match(/.{8}/g) ?? [], (b) => parseInt(b, 2)));
    },
  },
];

/** Text encoders / decoders, side by side. */
@Component({
  selector: 'app-dev-encode',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="panel">
      <div class="bar">
        <span class="note">🔣 Encoding:</span>
        <nav class="chips">
          @for (c of codecs; track c.id) {
            <button type="button" class="secondary" [class.active]="codec() === c.id" (click)="codec.set(c.id); message.set(null)">
              {{ c.label }}
            </button>
          }
        </nav>
      </div>
      <p class="note">💡 Encoding is not encryption — anyone can decode it. Use the Encrypt tab to keep data secret.</p>
    </section>
    <div class="grid2">
      <section class="panel">
        <h3>📝 Plain text</h3>
        <textarea class="tall" [(ngModel)]="plain" spellcheck="false"></textarea>
        <div class="bar">
          <button type="button" class="primary" (click)="encode()">🔣 Encode →</button>
          <button type="button" class="secondary" (click)="copy(plain)">📋 Copy</button>
        </div>
      </section>
      <section class="panel">
        <h3>🔣 Encoded</h3>
        <textarea class="tall" [(ngModel)]="encoded" spellcheck="false"></textarea>
        <div class="bar">
          <button type="button" class="primary" (click)="decode()">← 📝 Decode</button>
          <button type="button" class="secondary" (click)="copy(encoded)">📋 Copy</button>
          <button type="button" class="link" (click)="swap()">⇄ Swap</button>
        </div>
      </section>
    </div>
    @if (message(); as m) {
      <p [class]="m.ok ? 'ok' : 'error'">{{ m.text }}</p>
    }
  `,
  styles: [DEV_STYLES],
})
export class EncodeComponent {
  readonly codecs = CODECS;
  readonly codec = signal<Codec>('base64');
  readonly message = signal<{ ok: boolean; text: string } | null>(null);
  plain = '';
  encoded = '';

  private get current() {
    return CODECS.find((c) => c.id === this.codec())!;
  }

  encode(): void {
    try {
      this.encoded = this.current.encode(this.plain);
      this.message.set(null);
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  decode(): void {
    try {
      this.plain = this.current.decode(this.encoded.trim());
      this.message.set(null);
    } catch (e) {
      this.message.set({ ok: false, text: `Not valid ${this.current.label}: ${errorText(e)}` });
    }
  }

  swap(): void {
    [this.plain, this.encoded] = [this.encoded, this.plain];
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }
}
