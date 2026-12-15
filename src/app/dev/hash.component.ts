import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { compare as bcryptCompare, hash as bcryptHash } from 'bcryptjs';
import { HASHES, HashAlg, HmacAlg, fromBase64, fromHex, hash, hmac, toBase64, toHex, utf8 } from './crypto-lib';
import { DEV_STYLES, copyText, errorText } from './dev-shared';

type Source = 'text' | 'file';
type HashOut = 'hex' | 'HEX' | 'base64';

/** Checksums (MD5, SHA-1/2/3, RIPEMD-160) of text or files, HMAC and bcrypt. */
@Component({
  selector: 'app-dev-hash',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="panel">
      <h3>#️⃣ Hash / checksum</h3>
      <div class="bar">
        <nav class="tabs">
          <button type="button" [class.active]="source() === 'text'" (click)="source.set('text'); run()">📝 Text</button>
          <button type="button" [class.active]="source() === 'file'" (click)="source.set('file'); run()">📁 File</button>
        </nav>
        <select class="mono" [ngModel]="out()" (ngModelChange)="out.set($event)">
          <option value="hex">hex (lower case)</option>
          <option value="HEX">HEX (upper case)</option>
          <option value="base64">Base64</option>
        </select>
      </div>
      @if (source() === 'text') {
        <textarea [(ngModel)]="text" (ngModelChange)="run()" spellcheck="false" placeholder="Type or paste text — hashes update as you type"></textarea>
      } @else {
        <label class="drop" (dragover)="$event.preventDefault()" (drop)="onDrop($event)">
          <input type="file" (change)="onFile($event)" hidden />
          <span class="drop-icon" aria-hidden="true">📂</span>
          <strong>{{ file()?.name ?? 'Click to choose a file' }}</strong>
          <span>{{ file() ? fileSize() : 'or drag & drop — it is read in your browser, not uploaded' }}</span>
        </label>
      }
      <label class="field">
        <span>🎯 Expected hash <em>optional — paste a published checksum to verify it</em></span>
        <input class="mono" type="text" [(ngModel)]="expected" spellcheck="false" />
      </label>
      <table class="kv">
        @for (h of hashes; track h.id) {
          <tr [class.match]="matches(h.id)">
            <td>
              {{ h.id }}
              @if (h.weak) {
                <small class="weak" title="Collisions are known — fine for checksums, not for security">⚠️ weak</small>
              }
            </td>
            <td class="val">{{ shown(h.id) }}</td>
            <td><button type="button" class="link" (click)="copy(shown(h.id))">📋 Copy</button></td>
          </tr>
        }
      </table>
      @if (expected.trim()) {
        <p [class]="anyMatch() ? 'ok' : 'bad'">
          {{ anyMatch() ? '✓ Matches ' + anyMatch() : '✗ No hash matches the expected value' }}
        </p>
      }
    </section>

    <div class="grid2">
      <section class="panel">
        <h3>🔏 HMAC</h3>
        <p class="note">A keyed hash: proves a message came from someone who knows the secret (used by webhooks and APIs).</p>
        <div class="row">
          <label class="field grow">
            <span>🔑 Secret key</span>
            <input type="text" [(ngModel)]="hmacKey" (ngModelChange)="runHmac()" autocomplete="off" spellcheck="false" />
          </label>
          <label class="field">
            <span>🗂️ Key is</span>
            <select [(ngModel)]="hmacKeyFormat" (ngModelChange)="runHmac()">
              <option value="text">Text</option>
              <option value="hex">Hex</option>
              <option value="base64">Base64</option>
            </select>
          </label>
          <label class="field">
            <span>Hash</span>
            <select [(ngModel)]="hmacAlg" (ngModelChange)="runHmac()">
              @for (a of hmacAlgs; track a) {
                <option [value]="a">{{ a }}</option>
              }
            </select>
          </label>
        </div>
        <label class="field">
          <span>💬 Message</span>
          <textarea [(ngModel)]="hmacMessage" (ngModelChange)="runHmac()" spellcheck="false"></textarea>
        </label>
        @if (hmacOut(); as h) {
          <table class="kv">
            <tr><td>Hex</td><td class="val">{{ h.hex }}</td><td><button type="button" class="link" (click)="copy(h.hex)">📋 Copy</button></td></tr>
            <tr><td>Base64</td><td class="val">{{ h.b64 }}</td><td><button type="button" class="link" (click)="copy(h.b64)">📋 Copy</button></td></tr>
          </table>
        }
      </section>

      <section class="panel">
        <h3>🧂 bcrypt (password hashing)</h3>
        <p class="note">For storing passwords: slow on purpose and salted. Each hash is different even for the same password.</p>
        <label class="field">
          <span>🔒 Password</span>
          <input type="text" [(ngModel)]="bcryptPassword" autocomplete="off" spellcheck="false" />
        </label>
        <label class="field">
          <span>⏱️ Cost (rounds) <em>{{ bcryptCost }} — about {{ costTime() }}</em></span>
          <input type="range" min="4" max="15" [(ngModel)]="bcryptCost" />
        </label>
        <div class="bar">
          <button type="button" class="primary" [disabled]="busy()" (click)="makeBcrypt()">
            {{ busy() ? '⏳ Hashing…' : '🔨 Create hash' }}
          </button>
        </div>
        <label class="field">
          <span>🧂 bcrypt hash <em>paste one to verify the password above</em></span>
          <input class="mono" type="text" [(ngModel)]="bcryptHashText" spellcheck="false" placeholder="$2b$10$…" />
        </label>
        <div class="bar">
          <button type="button" class="secondary" [disabled]="busy()" (click)="checkBcrypt()">✅ Verify password</button>
          <button type="button" class="secondary" (click)="copy(bcryptHashText)">📋 Copy</button>
        </div>
        @if (bcryptResult(); as r) {
          <p [class]="r.ok ? 'ok' : 'bad'">{{ r.text }}</p>
        }
      </section>
    </div>

    @if (message(); as m) {
      <p [class]="m.ok ? 'ok' : 'error'">{{ m.text }}</p>
    }
  `,
  styles: [
    DEV_STYLES,
    `
      .bar select {
        width: auto;
      }
      tr.match td {
        background: #ecfdf3;
      }
      .weak {
        margin-left: 4px;
        padding: 0 4px;
        border-radius: 4px;
        background: #fff7e6;
        color: #8a5300;
        font-size: 0.7rem;
      }
      .drop span {
        font-size: 0.85rem;
        color: #5b6470;
      }
    `,
  ],
})
export class HashComponent {
  readonly hashes = HASHES;
  readonly hmacAlgs: HmacAlg[] = ['SHA-256', 'SHA-384', 'SHA-512', 'SHA-224', 'SHA-1', 'MD5'];

  readonly source = signal<Source>('text');
  readonly out = signal<HashOut>('hex');
  readonly file = signal<File | null>(null);
  readonly results = signal<Partial<Record<HashAlg, Uint8Array>>>({});
  text = '';
  expected = '';

  hmacKey = '';
  hmacKeyFormat: 'text' | 'hex' | 'base64' = 'text';
  hmacAlg: HmacAlg = 'SHA-256';
  hmacMessage = '';
  readonly hmacOut = signal<{ hex: string; b64: string } | null>(null);

  bcryptPassword = '';
  bcryptCost = 10;
  bcryptHashText = '';
  readonly bcryptResult = signal<{ ok: boolean; text: string } | null>(null);

  readonly busy = signal(false);
  readonly message = signal<{ ok: boolean; text: string } | null>(null);
  readonly fileSize = computed(() => {
    const n = this.file()?.size ?? 0;
    return n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  });

  private runId = 0;

  constructor() {
    this.run();
  }

  costTime(): string {
    const ms = 70 * 2 ** (this.bcryptCost - 10);
    return ms < 1000 ? Math.max(1, Math.round(ms)) + ' ms' : (ms / 1000).toFixed(1) + ' s';
  }

  shown(alg: HashAlg): string {
    const b = this.results()[alg];
    if (!b) return this.source() === 'file' && !this.file() ? '' : '…';
    const o = this.out();
    return o === 'base64' ? toBase64(b) : o === 'HEX' ? toHex(b).toUpperCase() : toHex(b);
  }

  matches(alg: HashAlg): boolean {
    const want = this.expected.trim().replace(/\s/g, '');
    const b = this.results()[alg];
    if (!want || !b) return false;
    return want.toLowerCase() === toHex(b) || want === toBase64(b);
  }

  anyMatch(): string {
    return HASHES.find((h) => this.matches(h.id))?.id ?? '';
  }

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    input.value = '';
    this.run();
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.file.set(event.dataTransfer?.files?.[0] ?? null);
    this.run();
  }

  async run(): Promise<void> {
    const id = ++this.runId;
    this.results.set({});
    let data: Uint8Array;
    if (this.source() === 'text') {
      data = utf8(this.text);
    } else {
      const f = this.file();
      if (!f) return;
      data = new Uint8Array(await f.arrayBuffer());
    }
    for (const h of HASHES) {
      try {
        const r = await hash(h.id, data);
        if (id !== this.runId) return;
        this.results.update((all) => ({ ...all, [h.id]: r }));
      } catch (e) {
        this.message.set({ ok: false, text: `${h.id}: ${errorText(e)}` });
      }
    }
  }

  runHmac(): void {
    try {
      const key =
        this.hmacKeyFormat === 'hex' ? fromHex(this.hmacKey) : this.hmacKeyFormat === 'base64' ? fromBase64(this.hmacKey) : utf8(this.hmacKey);
      const r = hmac(this.hmacAlg, key, utf8(this.hmacMessage));
      this.hmacOut.set({ hex: toHex(r), b64: toBase64(r) });
      this.message.set(null);
    } catch (e) {
      this.hmacOut.set(null);
      this.message.set({ ok: false, text: 'HMAC key: ' + errorText(e) });
    }
  }

  async makeBcrypt(): Promise<void> {
    if (!this.bcryptPassword) {
      this.bcryptResult.set({ ok: false, text: 'Enter a password first.' });
      return;
    }
    this.busy.set(true);
    try {
      this.bcryptHashText = await bcryptHash(this.bcryptPassword, this.bcryptCost);
      this.bcryptResult.set({ ok: true, text: 'Hash created.' });
    } finally {
      this.busy.set(false);
    }
  }

  async checkBcrypt(): Promise<void> {
    if (!/^\$2[abxy]?\$\d{2}\$.{53}$/.test(this.bcryptHashText.trim())) {
      this.bcryptResult.set({ ok: false, text: 'That is not a bcrypt hash (it should look like $2b$10$ followed by 53 characters).' });
      return;
    }
    this.busy.set(true);
    try {
      const ok = await bcryptCompare(this.bcryptPassword, this.bcryptHashText.trim());
      this.bcryptResult.set(ok ? { ok, text: '✓ The password matches this hash.' } : { ok, text: '✗ The password does not match.' });
    } finally {
      this.busy.set(false);
    }
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }
}
