import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DEV_STYLES, copyText, errorText, readTextFile } from './dev-shared';

type View = 'tree' | 'text';

/** One collapsible node of the JSON tree. Clicking a key reports its path. */
@Component({
  selector: 'app-json-node',
  standalone: true,
  template: `
    @if (isContainer()) {
      <details [open]="depth() < 2">
        <summary>
          @if (name() !== null) {
            <span class="key" (click)="pick.emit(path())">{{ name() }}</span>:
          }
          <span class="meta">{{ isArray() ? '[' + entries().length + ']' : '{' + entries().length + '}' }}</span>
        </summary>
        <div class="children">
          @for (e of entries(); track e[0]) {
            <app-json-node [name]="e[0]" [value]="e[1]" [path]="childPath(e[0])" [depth]="depth() + 1" (pick)="pick.emit($event)" />
          }
        </div>
      </details>
    } @else {
      <div class="leaf">
        @if (name() !== null) {
          <span class="key" (click)="pick.emit(path())">{{ name() }}</span>:
        }
        <span [class]="type()">{{ shown() }}</span>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      font: 0.82rem/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    summary {
      cursor: pointer;
    }
    .children {
      padding-left: 18px;
      border-left: 1px dashed #e2d5b5;
      margin-left: 4px;
    }
    .leaf {
      padding-left: 14px;
      word-break: break-all;
    }
    .key {
      color: #7c3aed;
      cursor: copy;
    }
    .key:hover {
      text-decoration: underline;
    }
    .meta {
      color: #7a6a50;
    }
    .string {
      color: #067647;
    }
    .number {
      color: #1d4ed8;
    }
    .boolean {
      color: #b45309;
    }
    .null {
      color: #7a6a50;
      font-style: italic;
    }
  `,
})
export class JsonNodeComponent {
  readonly name = input<string | null>(null);
  readonly value = input<unknown>(null);
  readonly path = input('$');
  readonly depth = input(0);
  readonly pick = output<string>();

  readonly isArray = computed(() => Array.isArray(this.value()));
  readonly isContainer = computed(() => this.value() !== null && typeof this.value() === 'object');
  readonly entries = computed(() => Object.entries(this.value() as object));
  readonly type = computed(() => (this.value() === null ? 'null' : typeof this.value()));
  readonly shown = computed(() => JSON.stringify(this.value()));

  childPath(key: string): string {
    if (this.isArray()) return `${this.path()}[${key}]`;
    return /^[A-Za-z_$][\w$]*$/.test(key) ? `${this.path()}.${key}` : `${this.path()}[${JSON.stringify(key)}]`;
  }
}

/** JSON viewer, formatter, validator and converter. */
@Component({
  selector: 'app-dev-json',
  standalone: true,
  imports: [FormsModule, JsonNodeComponent],
  template: `
    <div class="grid2">
      <section class="panel">
        <div class="bar">
          <h3 class="grow">📥 JSON input</h3>
          <label class="secondary upload">
            📂 Open file
            <input type="file" accept=".json,.txt,.csv,application/json,text/*" (change)="openFile($event)" hidden />
          </label>
          <button type="button" class="secondary" (click)="loadSample()">🧪 Sample</button>
          <button type="button" class="link" (click)="text.set('')">🧹 Clear</button>
        </div>
        <textarea class="editor" [ngModel]="text()" (ngModelChange)="text.set($event)" spellcheck="false" placeholder='Paste JSON, e.g. {"name": "value"}'></textarea>
        <div class="bar">
          <select class="mono" [(ngModel)]="indent">
            <option value="2">2 spaces</option>
            <option value="4">4 spaces</option>
            <option value="tab">Tab</option>
          </select>
          <button type="button" class="primary" (click)="format()">✨ Format</button>
          <button type="button" class="secondary" (click)="minify()">🗜️ Minify</button>
          <button type="button" class="secondary" (click)="sortKeys()">🔤 Sort keys</button>
          <button type="button" class="secondary" (click)="copy(text())">📋 Copy</button>
          <button type="button" class="secondary" (click)="download()">⬇️ Download</button>
        </div>
        <div class="bar">
          <span class="note">🔄 Convert:</span>
          <button type="button" class="secondary" (click)="escape()">🧵 Escape as string</button>
          <button type="button" class="secondary" (click)="unescape()">🪡 Unescape string</button>
          <button type="button" class="secondary" (click)="toCsv()">📊 JSON → CSV</button>
          <button type="button" class="secondary" (click)="fromCsv()">🧾 CSV → JSON</button>
        </div>
        @if (parsed().error; as err) {
          <p class="bad">✗ {{ err }}</p>
        } @else if (text().trim()) {
          <p class="ok">✓ Valid JSON · {{ stats() }}</p>
        }
      </section>

      <section class="panel">
        <div class="bar">
          <nav class="tabs grow">
            <button type="button" [class.active]="view() === 'tree'" (click)="view.set('tree')">🌳 Tree</button>
            <button type="button" [class.active]="view() === 'text'" (click)="view.set('text')">📃 Formatted</button>
          </nav>
        </div>
        <label class="field">
          <span>🔎 Query <em>e.g. $.users[0].name — or click a key in the tree</em></span>
          <input class="mono" type="text" [ngModel]="query()" (ngModelChange)="query.set($event)" spellcheck="false" />
        </label>
        @if (query().trim() && query().trim() !== '$') {
          @if (queried(); as q) {
            @if (q.error) {
              <p class="bad">{{ q.error }}</p>
            } @else {
              <pre class="out small">{{ q.text }}</pre>
              <div class="bar"><button type="button" class="secondary" (click)="copy(q.text)">📋 Copy value</button></div>
            }
          }
        }
        <div class="viewer">
          @if (parsed().error === '' && text().trim()) {
            @if (view() === 'tree') {
              <app-json-node [value]="parsed().value" (pick)="query.set($event)" />
            } @else {
              <pre class="out">{{ pretty() }}</pre>
            }
          } @else {
            <p class="empty">🌳 The JSON tree shows up here</p>
          }
        </div>
      </section>
    </div>
    @if (message(); as m) {
      <p [class]="m.ok ? 'ok' : 'error'">{{ m.text }}</p>
    }
  `,
  styles: [
    DEV_STYLES,
    `
      textarea.editor {
        min-height: 420px;
        white-space: pre;
        overflow: auto;
      }
      .bar select {
        width: auto;
      }
      .upload {
        padding: 8px 14px;
      }
      .viewer {
        min-height: 300px;
        max-height: 600px;
        overflow: auto;
        padding: 10px;
        border: 1px solid #eadfc4;
        border-radius: 8px;
        background: #fefbf4;
      }
      pre.out {
        margin: 0;
        font-size: 0.82rem;
        white-space: pre-wrap;
        word-break: break-all;
      }
      pre.small {
        max-height: 160px;
        overflow: auto;
        padding: 8px;
        border-radius: 8px;
        background: #f8f1df;
      }
      h3.grow {
        flex: 1;
      }
    `,
  ],
})
export class JsonComponent {
  readonly text = signal('');
  readonly view = signal<View>('tree');
  readonly query = signal('$');
  readonly message = signal<{ ok: boolean; text: string } | null>(null);
  indent: '2' | '4' | 'tab' = '2';

  readonly parsed = computed<{ value: unknown; error: string }>(() => {
    const t = this.text();
    if (!t.trim()) return { value: null, error: '' };
    try {
      return { value: JSON.parse(t), error: '' };
    } catch (e) {
      return { value: null, error: describeError(t, e) };
    }
  });
  readonly pretty = computed(() => JSON.stringify(this.parsed().value, null, 2));
  readonly stats = computed(() => {
    let keys = 0;
    let depth = 0;
    const walk = (v: unknown, d: number) => {
      depth = Math.max(depth, d);
      if (v && typeof v === 'object') {
        for (const [, c] of Object.entries(v)) {
          if (!Array.isArray(v)) keys++;
          walk(c, d + 1);
        }
      }
    };
    walk(this.parsed().value, 0);
    const bytes = new TextEncoder().encode(this.text()).length;
    return `${keys} keys · depth ${depth} · ${bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KB'}`;
  });
  readonly queried = computed(() => {
    try {
      const v = runQuery(this.parsed().value, this.query().trim());
      return { text: v === undefined ? 'undefined (no such path)' : JSON.stringify(v, null, 2), error: '' };
    } catch (e) {
      return { text: '', error: errorText(e) };
    }
  });

  private space(): string | number {
    return this.indent === 'tab' ? '\t' : +this.indent;
  }

  /** Runs `op` on the parsed JSON and replaces the text with its result. */
  private transform(op: (value: unknown) => string): void {
    const p = this.parsed();
    if (p.error) {
      this.message.set({ ok: false, text: 'Fix the JSON first: ' + p.error });
      return;
    }
    try {
      this.text.set(op(p.value));
      this.message.set(null);
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  format(): void {
    this.transform((v) => JSON.stringify(v, null, this.space()));
  }

  minify(): void {
    this.transform((v) => JSON.stringify(v));
  }

  sortKeys(): void {
    this.transform((v) => JSON.stringify(sortDeep(v), null, this.space()));
  }

  escape(): void {
    this.text.set(JSON.stringify(this.text()));
  }

  unescape(): void {
    try {
      const v = JSON.parse(this.text());
      if (typeof v !== 'string') throw new Error('The input is not a JSON string (it should start and end with ")');
      this.text.set(v);
      this.message.set(null);
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  toCsv(): void {
    this.transform((v) => {
      const rows = Array.isArray(v) ? v : [v];
      if (!rows.every((r) => r && typeof r === 'object' && !Array.isArray(r))) {
        throw new Error('JSON → CSV needs an array of objects, e.g. [{"a":1},{"a":2}]');
      }
      const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      const cell = (x: unknown) => {
        const s = x === undefined || x === null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x);
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      return [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
    });
  }

  fromCsv(): void {
    try {
      const rows = parseCsv(this.text());
      if (rows.length < 1) throw new Error('No CSV rows found');
      const [head, ...body] = rows;
      const out = body
        .filter((r) => r.some((c) => c !== ''))
        .map((r) => Object.fromEntries(head.map((h, i) => [h, guess(r[i] ?? '')])));
      this.text.set(JSON.stringify(out, null, this.space()));
      this.message.set(null);
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  loadSample(): void {
    this.text.set(
      JSON.stringify(
        {
          id: 42,
          name: 'Sample order',
          paid: true,
          coupon: null,
          customer: { name: 'Asha', email: 'asha@example.com', tags: ['new', 'mobile'] },
          items: [
            { sku: 'A-100', qty: 2, price: 199.5 },
            { sku: 'B-200', qty: 1, price: 999 },
          ],
        },
        null,
        2,
      ),
    );
  }

  async openFile(event: Event): Promise<void> {
    const t = await readTextFile(event);
    if (t !== null) this.text.set(t);
  }

  download(): void {
    const url = URL.createObjectURL(new Blob([this.text()], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'data.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }
}

/** The parse error with a line and column, when the browser gives a position. */
function describeError(text: string, e: unknown): string {
  const msg = errorText(e);
  const m = /position (\d+)/.exec(msg);
  if (!m) return msg;
  const pos = +m[1];
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  const col = pos - before.lastIndexOf('\n');
  return `${msg.replace(/ in JSON at position \d+.*$/, '')} — line ${line}, column ${col}`;
}

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

/** A small path language: $, .key, ["key"], [0], [-1]. */
function runQuery(root: unknown, q: string): unknown {
  if (!q.startsWith('$')) throw new Error('A query starts with $, e.g. $.items[0].sku');
  const re = /\.([A-Za-z_$][\w$]*)|\[(-?\d+)\]|\[("(?:[^"\\]|\\.)*")\]/y;
  let v: unknown = root;
  re.lastIndex = 1;
  while (re.lastIndex < q.length) {
    const start = re.lastIndex;
    const m = re.exec(q);
    if (!m) throw new Error(`Cannot read the query from "${q.slice(start)}"`);
    if (v === null || typeof v !== 'object') return undefined;
    if (m[2] !== undefined) {
      const arr = v as unknown[];
      const i = +m[2];
      v = Array.isArray(arr) ? arr[i < 0 ? arr.length + i : i] : undefined;
    } else {
      v = (v as Record<string, unknown>)[m[1] ?? JSON.parse(m[3])];
    }
  }
  return v;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** CSV cells as numbers, booleans or null when they clearly are. */
function guess(s: string): unknown {
  if (s === 'true' || s === 'false') return s === 'true';
  if (s === 'null') return null;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && s.length < 16) return +s;
  return s;
}
