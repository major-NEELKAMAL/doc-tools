import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DEV_STYLES, copyText, errorText } from './dev-shared';
import { SchemeFormComponent } from './scheme-form.component';
import { Found, MarkerOptions, SchemeConfig, decryptValue, encryptValue, findEncrypted, presetConfig, wholeFile } from './secrets-lib';

/** One encrypted value found in the file, and what was done with it. */
interface Item {
  f: Found;
  include: boolean;
  plain?: string;
  error?: string;
  newCipher?: string;
  newError?: string;
}

type Version = 'original' | 'decrypted' | 'encrypted';
type View = 'decrypt' | 'encrypt' | 'both';

interface Seg {
  t: string;
  m: boolean;
}

interface Row {
  n: number;
  left: Seg[];
  right: Seg[];
  changed: boolean;
}

const VIEWS: { id: View; label: string; from: Version; to: Version; badge: string }[] = [
  { id: 'decrypt', label: '🔓 Original ↔ Decrypted', from: 'original', to: 'decrypted', badge: '🔓 Decrypted' },
  { id: 'encrypt', label: '🔒 Decrypted ↔ Re-encrypted', from: 'decrypted', to: 'encrypted', badge: '🔒 Re-encrypted' },
  { id: 'both', label: '🔁 Original ↔ Re-encrypted', from: 'original', to: 'encrypted', badge: '🔁 New key' },
];

/**
 * Re-keys the secrets in a config or source file: finds the encrypted values,
 * decrypts them with the old settings, shows the changes line by line, and
 * encrypts them again with a new key.
 */
@Component({
  selector: 'app-dev-secrets',
  standalone: true,
  imports: [FormsModule, SchemeFormComponent],
  template: `
    <!-- 1. The file -->
    <section class="panel">
      <div class="bar">
        <h3 class="grow">① 📄 File with encrypted values</h3>
        <label class="secondary upload">
          📤 Upload file
          <input type="file" (change)="onFile($event)" hidden />
        </label>
        @if (text()) {
          <button type="button" class="secondary" (click)="clearAll()">🧹 Clear</button>
        }
      </div>
      @if (fileName()) {
        <p class="note">📎 {{ fileName() }} · {{ lineCount() }} lines</p>
      }
      <textarea
        class="tall src"
        [ngModel]="text()"
        (ngModelChange)="setText($event)"
        spellcheck="false"
        placeholder="Upload any text file — .properties, .yml, .java, .py, .env, .json, .xml … — or paste its content here."
      ></textarea>

      <div class="markers">
        <span class="lbl">🔎 Find values marked as</span>
        <label class="check"><input type="checkbox" [(ngModel)]="markers.enc" (ngModelChange)="find()" /> <code>ENC(…)</code></label>
        <label class="check"><input type="checkbox" [(ngModel)]="markers.cipher" (ngModelChange)="find()" /> <code>{{ '{' }}cipher{{ '}' }}…</code></label>
        <label class="check"><input type="checkbox" [(ngModel)]="markers.bare" (ngModelChange)="find()" /> Values that look encrypted (Base64 / hex, a guess)</label>
        <label class="check"><input type="checkbox" [ngModel]="whole()" (ngModelChange)="whole.set($event); find()" /> The whole file is one encrypted value</label>
      </div>
      <div class="row">
        <label class="field">
          <span>🏷️ Own marker — text before</span>
          <input class="mono" type="text" [(ngModel)]="markers.customPrefix" (ngModelChange)="find()" placeholder="e.g. SECRET(" spellcheck="false" />
        </label>
        <label class="field">
          <span>🏷️ Text after</span>
          <input class="mono" type="text" [(ngModel)]="markers.customSuffix" (ngModelChange)="find()" placeholder="e.g. )" spellcheck="false" />
        </label>
      </div>

      @if (text()) {
        @if (items().length) {
          <p class="ok">🔐 {{ items().length }} encrypted value{{ items().length === 1 ? '' : 's' }} found on {{ encLines() }} line{{ encLines() === 1 ? '' : 's' }}.</p>
        } @else {
          <p class="warn">No encrypted values found. Tick another marker above, set your own marker, or tick "the whole file".</p>
        }
      }
    </section>

    @if (items().length) {
      <!-- 2. Old settings and decryption -->
      <section class="panel">
        <h3>② 🔓 How the values were encrypted (old key)</h3>
        <p class="note">Fill in what the program that encrypted them used — the language does not matter, only these settings.</p>
        <app-scheme-form [config]="oldCfg" (changed)="settingsChanged('old')" />
        <div class="bar">
          <button type="button" class="primary" [disabled]="busy()" (click)="decrypt()">🔓 Decrypt {{ included() }} value{{ included() === 1 ? '' : 's' }}</button>
        </div>
      </section>

      <!-- The values -->
      <section class="panel">
        <h3>🔐 Encrypted values</h3>
        <div class="scroll">
          <table class="vals">
            <thead>
              <tr>
                <th></th>
                <th>Line</th>
                <th>Encrypted value</th>
                <th>Decrypted value <em>(you can edit it)</em></th>
                @if (anyNew()) {
                  <th>New encrypted value</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (it of items(); track it.f.id) {
                <tr [class.off]="!it.include">
                  <td><input type="checkbox" [(ngModel)]="it.include" (ngModelChange)="touch()" [title]="'Include this value'" /></td>
                  <td class="num">{{ it.f.line < 0 ? 'all' : it.f.line + 1 }}</td>
                  <td class="mono-cell" [title]="it.f.cipher">
                    {{ short(it.f.cipher) }}
                    @if (it.f.guess) {
                      <span class="tag">guess</span>
                    }
                  </td>
                  <td>
                    @if (it.plain !== undefined) {
                      <input class="mono plain" type="text" [ngModel]="it.plain" (ngModelChange)="editPlain(it, $event)" spellcheck="false" />
                    } @else if (it.error) {
                      <span class="bad">✖ {{ it.error }}</span>
                    } @else {
                      <span class="muted">—</span>
                    }
                  </td>
                  @if (anyNew()) {
                    <td class="mono-cell" [title]="it.newCipher ?? ''">
                      @if (it.newCipher) {
                        {{ short(it.newCipher) }}
                      } @else if (it.newError) {
                        <span class="bad">✖ {{ it.newError }}</span>
                      } @else {
                        <span class="muted">unchanged</span>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }

    @if (decryptedCount()) {
      <!-- 3. New settings and encryption -->
      <section class="panel">
        <div class="bar">
          <h3 class="grow">③ 🔒 Encrypt again with a new key</h3>
          <button type="button" class="secondary" (click)="copyOldSettings()">📋 Same settings as above (except the key)</button>
        </div>
        <app-scheme-form [config]="newCfg" (changed)="settingsChanged('new')" />
        <div class="bar">
          <button type="button" class="primary" [disabled]="busy()" (click)="encrypt()">🔒 Encrypt {{ decryptedCount() }} value{{ decryptedCount() === 1 ? '' : 's' }} with the new key</button>
        </div>
        @if (verify(); as v) {
          <p [class]="v.ok ? 'ok' : 'bad'">{{ v.text }}</p>
        }
      </section>
    }

    @if (message(); as m) {
      <p [class]="m.ok ? 'ok' : 'error'">{{ m.text }}</p>
    }

    @if (decryptedCount()) {
      <!-- Comparison -->
      <section class="panel">
        <div class="bar">
          <h3 class="grow">🔍 Line-by-line comparison</h3>
          <nav class="tabs">
            @for (v of views; track v.id) {
              <button type="button" [class.active]="view() === v.id" [disabled]="v.to === 'encrypted' && !anyNew()" (click)="view.set(v.id)">
                {{ v.label }}
              </button>
            }
          </nav>
        </div>
        <div class="bar">
          <p class="note grow">{{ summary() }}</p>
          <label class="check"><input type="checkbox" [ngModel]="onlyChanged()" (ngModelChange)="onlyChanged.set($event)" /> Only changed lines</label>
        </div>
        <div class="diff">
          <table>
            <thead>
              <tr>
                <th class="num">#</th>
                <th>{{ heading(currentView().from) }}</th>
                <th>{{ heading(currentView().to) }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (r of shownRows(); track r.n) {
                <tr [class.changed]="r.changed">
                  <td class="num">{{ r.n }}</td>
                  <td class="code left">@for (s of r.left; track $index) {<span [class.mark]="s.m">{{ s.t }}</span>}</td>
                  <td class="code right">@for (s of r.right; track $index) {<span [class.mark]="s.m">{{ s.t }}</span>}</td>
                  <td class="badge">
                    @if (r.changed) {
                      <span>{{ currentView().badge }}</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="bar">
          <button type="button" class="primary" (click)="download('decrypted')">⬇️ Download decrypted file</button>
          <button type="button" class="secondary" (click)="copy('decrypted')">📋 Copy decrypted</button>
          @if (anyNew()) {
            <button type="button" class="primary" (click)="download('encrypted')">⬇️ Download re-encrypted file</button>
            <button type="button" class="secondary" (click)="copy('encrypted')">📋 Copy re-encrypted</button>
          }
        </div>
        <p class="warn">The decrypted file holds your secrets in plain text. Don't commit or share it.</p>
      </section>
    }
  `,
  styles: [
    DEV_STYLES,
    `
      .upload {
        padding: 8px 14px;
        cursor: pointer;
      }
      textarea.src {
        white-space: pre;
        overflow: auto;
      }
      .markers {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 18px;
        align-items: center;
      }
      .markers .lbl {
        font-weight: 600;
        color: #374151;
      }
      .scroll {
        overflow-x: auto;
      }
      table.vals {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.85rem;
      }
      table.vals th,
      table.vals td {
        padding: 6px 8px;
        border-top: 1px solid #eef0f2;
        text-align: left;
        vertical-align: middle;
      }
      table.vals th {
        color: #5b6470;
        font-weight: 600;
        white-space: nowrap;
      }
      table.vals th em {
        font-weight: 400;
      }
      table.vals tr.off {
        opacity: 0.5;
      }
      .num {
        color: #8a94a3;
        text-align: right;
        white-space: nowrap;
        width: 1%;
      }
      .mono-cell {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        white-space: nowrap;
      }
      input.plain {
        min-width: 200px;
        padding: 5px 8px;
      }
      .tag {
        margin-left: 6px;
        padding: 1px 6px;
        border-radius: 999px;
        background: #fff7e6;
        color: #8a5300;
        font-size: 0.75rem;
      }
      .muted {
        color: #8a94a3;
      }
      .tabs button {
        padding: 7px 12px;
      }
      .diff {
        max-height: 70vh;
        overflow: auto;
        border: 1px solid #e3e6ea;
        border-radius: 8px;
      }
      .diff table {
        width: 100%;
        border-collapse: collapse;
        font: 0.8rem/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      .diff th {
        position: sticky;
        top: 0;
        z-index: 1;
        padding: 6px 8px;
        background: #f8fafc;
        border-bottom: 1px solid #e3e6ea;
        font-family: inherit;
        text-align: left;
        color: #5b6470;
      }
      .diff td {
        padding: 1px 8px;
        vertical-align: top;
      }
      .diff td.code {
        width: 50%;
        white-space: pre-wrap;
        word-break: break-all;
      }
      .diff td.left {
        border-right: 1px solid #eef0f2;
      }
      .diff tr.changed td.left {
        background: #fff1f0;
      }
      .diff tr.changed td.right {
        background: #ecfdf3;
      }
      .diff tr.changed td.left .mark {
        background: #fecdca;
        border-radius: 3px;
      }
      .diff tr.changed td.right .mark {
        background: #a6f4c5;
        border-radius: 3px;
      }
      .diff td.badge {
        white-space: nowrap;
        font-family: system-ui, sans-serif;
        font-size: 0.75rem;
        color: #067647;
        font-weight: 600;
      }
      @media (max-width: 700px) {
        .diff table {
          min-width: 640px;
        }
      }
    `,
  ],
})
export class SecretsComponent {
  readonly views = VIEWS;
  markers: MarkerOptions = { enc: true, cipher: true, customPrefix: '', customSuffix: '', bare: false };
  readonly oldCfg: SchemeConfig = presetConfig('jasypt-aes');
  readonly newCfg: SchemeConfig = presetConfig('jasypt-aes');

  readonly text = signal('');
  readonly fileName = signal('');
  readonly whole = signal(false);
  readonly items = signal<Item[]>([]);
  readonly busy = signal(false);
  readonly message = signal<{ ok: boolean; text: string } | null>(null);
  readonly verify = signal<{ ok: boolean; text: string } | null>(null);
  readonly view = signal<View>('decrypt');
  readonly onlyChanged = signal(false);
  /** Bumped when an item changes in place, so the comparison is rebuilt. */
  private readonly tick = signal(0);

  readonly lines = computed(() => this.text().split('\n'));
  readonly lineCount = computed(() => this.text().replace(/\n$/, '').split('\n').length);
  readonly encLines = computed(() => new Set(this.items().map((i) => i.f.line)).size);
  readonly included = computed(() => (this.tick(), this.items().filter((i) => i.include).length));
  readonly decryptedCount = computed(() => (this.tick(), this.items().filter((i) => i.include && i.plain !== undefined).length));
  readonly anyNew = computed(() => (this.tick(), this.items().some((i) => i.newCipher)));
  readonly currentView = computed(() => VIEWS.find((v) => v.id === this.view())!);

  readonly rows = computed<Row[]>(() => {
    this.tick();
    const { from, to } = this.currentView();
    const items = this.items();
    if (this.whole()) {
      const a = this.render(from).split('\n');
      const b = this.render(to).split('\n');
      const changed = this.render(from) !== this.render(to);
      return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({
        n: i + 1,
        left: [{ t: a[i] ?? '', m: changed }],
        right: [{ t: b[i] ?? '', m: changed }],
        changed,
      }));
    }
    const byLine = new Map<number, Item[]>();
    for (const it of items) byLine.set(it.f.line, [...(byLine.get(it.f.line) ?? []), it]);
    const lines = this.lines();
    // A file ending in a newline has no real last line.
    const count = lines.length > 1 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
    return lines.slice(0, count).map((line, i) => {
      const its = byLine.get(i) ?? [];
      const left = this.segs(line, its, from, to);
      const right = this.segs(line, its, to, from);
      return { n: i + 1, left, right, changed: left.some((s) => s.m) };
    });
  });
  readonly shownRows = computed(() => (this.onlyChanged() ? this.rows().filter((r) => r.changed) : this.rows()));
  readonly summary = computed(() => {
    const rows = this.rows();
    const changed = rows.filter((r) => r.changed).length;
    const what = this.view() === 'decrypt' ? 'decrypted' : this.view() === 'encrypt' ? 're-encrypted' : 'changed';
    if (!changed) return 'No lines changed.';
    if (changed === rows.length) return `All ${rows.length} lines ${what}.`;
    return `${changed} of ${rows.length} lines ${what}; the other lines are unchanged.`;
  });

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      this.fileName.set(file.name);
      this.setText(await file.text());
    } catch (e) {
      this.message.set({ ok: false, text: 'Could not read the file as text: ' + errorText(e) });
    }
  }

  setText(t: string): void {
    this.text.set(t.replace(/\r\n/g, '\n'));
    this.find();
  }

  /** Looks for encrypted values again; previous results are cleared. */
  find(): void {
    const t = this.text();
    const found = !t.trim() ? [] : this.whole() ? [wholeFile(t)] : findEncrypted(t, this.markers);
    this.items.set(found.map((f) => ({ f, include: true })));
    this.message.set(null);
    this.verify.set(null);
    this.view.set('decrypt');
  }

  clearAll(): void {
    this.fileName.set('');
    this.setText('');
  }

  settingsChanged(which: 'old' | 'new'): void {
    this.message.set(null);
    if (which === 'new') this.verify.set(null);
  }

  copyOldSettings(): void {
    Object.assign(this.newCfg, { ...this.oldCfg, key: this.newCfg.key });
    this.verify.set(null);
  }

  touch(): void {
    this.tick.update((n) => n + 1);
  }

  editPlain(it: Item, value: string): void {
    it.plain = value;
    // The new ciphertext no longer matches the edited value.
    it.newCipher = undefined;
    it.newError = undefined;
    this.verify.set(null);
    this.touch();
  }

  decrypt(): Promise<void> {
    return this.work(async () => {
      let ok = 0;
      let bad = 0;
      for (const it of this.items()) {
        it.newCipher = it.newError = undefined;
        if (!it.include) continue;
        try {
          it.plain = await decryptValue(this.oldCfg, it.f.cipher);
          it.error = undefined;
          ok++;
        } catch (e) {
          it.plain = undefined;
          it.error = errorText(e);
          bad++;
        }
      }
      this.verify.set(null);
      this.view.set('decrypt');
      if (!ok) throw new Error(`None of the ${bad} values could be decrypted: check the key and the settings.`);
      return bad ? `🔓 Decrypted ${ok}; ${bad} could not be decrypted (left as they were).` : `🔓 Decrypted all ${ok} values.`;
    });
  }

  encrypt(): Promise<void> {
    return this.work(async () => {
      if (!this.newCfg.key) throw new Error('Enter the new key');
      let ok = 0;
      let mismatch = 0;
      for (const it of this.items()) {
        it.newCipher = it.newError = undefined;
        if (!it.include || it.plain === undefined) continue;
        try {
          it.newCipher = await encryptValue(this.newCfg, it.plain);
          // Check it decrypts back with the new settings.
          if ((await decryptValue(this.newCfg, it.newCipher)) !== it.plain) mismatch++;
          ok++;
        } catch (e) {
          it.newError = errorText(e);
        }
      }
      const failed = this.items().filter((i) => i.newError).length;
      const left = this.items().filter((i) => !i.newCipher).length;
      this.verify.set(
        mismatch || failed
          ? { ok: false, text: `✖ ${failed} failed, ${mismatch} did not decrypt back to the same value.` }
          : { ok: true, text: `✅ Checked: all ${ok} new values decrypt back to the same text with the new key.` },
      );
      this.view.set('encrypt');
      if (!ok) throw new Error('Nothing was encrypted: ' + (this.items().find((i) => i.newError)?.newError ?? 'check the settings'));
      return left
        ? `🔒 Encrypted ${ok}. ${left} value${left === 1 ? '' : 's'} could not be decrypted earlier and still use the old key.`
        : `🔒 Encrypted all ${ok} values with the new key.`;
    });
  }

  heading(v: Version): string {
    return v === 'original' ? '📄 Original' : v === 'decrypted' ? '🔓 Decrypted' : '🔒 Re-encrypted';
  }

  short(s: string): string {
    return s.length > 44 ? s.slice(0, 20) + '…' + s.slice(-20) : s;
  }

  async copy(v: Version): Promise<void> {
    const ok = await copyText(this.render(v));
    this.message.set(ok ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }

  download(v: Version): void {
    const name = this.fileName() || 'file.txt';
    const dot = name.lastIndexOf('.');
    const tag = v === 'decrypted' ? 'decrypted' : 'reencrypted';
    const out = dot > 0 ? `${name.slice(0, dot)}.${tag}${name.slice(dot)}` : `${name}.${tag}`;
    const url = URL.createObjectURL(new Blob([this.render(v)], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = out;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** The text of a value in one version of the file (marker included). */
  private value(it: Item, v: Version): string {
    const original = it.f.prefix + it.f.cipher + it.f.suffix;
    const plain = it.include && it.plain !== undefined ? it.plain : undefined;
    if (v === 'decrypted') return plain ?? original;
    if (v === 'encrypted') return it.include && it.newCipher ? it.f.prefix + it.newCipher + it.f.suffix : plain !== undefined ? plain : original;
    return original;
  }

  /** The whole file in one version. */
  private render(v: Version): string {
    const items = this.items();
    if (this.whole()) return items[0] ? (v === 'original' ? this.text() : this.value(items[0], v)) : this.text();
    const byLine = new Map<number, Item[]>();
    for (const it of items) byLine.set(it.f.line, [...(byLine.get(it.f.line) ?? []), it]);
    return this.lines()
      .map((line, i) => this.segs(line, byLine.get(i) ?? [], v, v).map((s) => s.t).join(''))
      .join('\n');
  }

  /** A line in version `v`, with the values that differ from version `other` marked. */
  private segs(line: string, items: Item[], v: Version, other: Version): Seg[] {
    const out: Seg[] = [];
    let pos = 0;
    for (const it of items) {
      if (it.f.start > pos) out.push({ t: line.slice(pos, it.f.start), m: false });
      const t = this.value(it, v);
      out.push({ t, m: t !== this.value(it, other) });
      pos = it.f.end;
    }
    if (pos < line.length || !out.length) out.push({ t: line.slice(pos), m: false });
    return out;
  }

  private async work(op: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    try {
      this.message.set({ ok: true, text: await op() });
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    } finally {
      this.busy.set(false);
      this.touch();
    }
  }
}
