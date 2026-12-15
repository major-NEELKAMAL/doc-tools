import { Component, OnDestroy, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DEV_STYLES, copyText } from './dev-shared';

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?/~',
};
const AMBIGUOUS = /[O0oIl1|`'"]/g;

/** Unbiased random integer in [0, n). */
function randomInt(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

/** Passwords, UUIDs and Unix timestamps. */
@Component({
  selector: 'app-dev-generate',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="grid2">
      <section class="panel">
        <h3>🔑 Password generator</h3>
        <label class="field">
          <span>📏 Length <em>{{ pwLength }}</em></span>
          <input type="range" min="6" max="128" [(ngModel)]="pwLength" (ngModelChange)="genPasswords()" />
        </label>
        <div class="checks">
          <label class="check"><input type="checkbox" [(ngModel)]="useLower" (ngModelChange)="genPasswords()" /> a–z</label>
          <label class="check"><input type="checkbox" [(ngModel)]="useUpper" (ngModelChange)="genPasswords()" /> A–Z</label>
          <label class="check"><input type="checkbox" [(ngModel)]="useDigits" (ngModelChange)="genPasswords()" /> 0–9</label>
          <label class="check"><input type="checkbox" [(ngModel)]="useSymbols" (ngModelChange)="genPasswords()" /> !&#64;#$</label>
          <label class="check"><input type="checkbox" [(ngModel)]="noAmbiguous" (ngModelChange)="genPasswords()" /> No look-alikes (0 O l 1)</label>
        </div>
        <label class="field">
          <span>How many</span>
          <input type="number" min="1" max="50" [(ngModel)]="pwCount" (ngModelChange)="genPasswords()" />
        </label>
        <textarea readonly [value]="passwords().join('\\n')"></textarea>
        <div class="bar">
          <button type="button" class="primary" (click)="genPasswords()">🎲 Generate</button>
          <button type="button" class="secondary" (click)="copy(passwords().join('\\n'))">📋 Copy</button>
          <span [class]="entropy() >= 80 ? 'ok' : entropy() >= 60 ? 'note' : 'bad'">
            {{ entropy() }} bits — {{ entropy() >= 100 ? 'very strong' : entropy() >= 80 ? 'strong' : entropy() >= 60 ? 'fair' : 'weak' }}
          </span>
        </div>
      </section>

      <section class="panel">
        <h3>🆔 UUID generator (v4)</h3>
        <div class="row">
          <label class="field grow">
            <span>How many</span>
            <input type="number" min="1" max="500" [(ngModel)]="uuidCount" (ngModelChange)="genUuids()" />
          </label>
        </div>
        <div class="checks">
          <label class="check"><input type="checkbox" [(ngModel)]="uuidUpper" (ngModelChange)="genUuids()" /> UPPER CASE</label>
          <label class="check"><input type="checkbox" [(ngModel)]="uuidNoDash" (ngModelChange)="genUuids()" /> No hyphens</label>
          <label class="check"><input type="checkbox" [(ngModel)]="uuidBraces" (ngModelChange)="genUuids()" /> {{ '{' }}braces{{ '}' }}</label>
        </div>
        <textarea class="tall" readonly [value]="uuids().join('\\n')"></textarea>
        <div class="bar">
          <button type="button" class="primary" (click)="genUuids()">🎲 Generate</button>
          <button type="button" class="secondary" (click)="copy(uuids().join('\\n'))">📋 Copy</button>
        </div>
      </section>
    </div>

    <section class="panel">
      <h3>🕒 Unix timestamp converter</h3>
      <p class="note">⏰ Now: <code>{{ nowSec() }}</code> seconds · <code>{{ nowSec() * 1000 }}</code> ms</p>
      <div class="grid2">
        <div class="col">
          <label class="field">
            <span>🔢 Timestamp <em>seconds or milliseconds</em></span>
            <div class="bar">
              <input class="mono grow" type="text" [(ngModel)]="tsInput" (ngModelChange)="fromTs()" />
              <button type="button" class="secondary" (click)="tsInput = '' + nowSec(); fromTs()">⏱️ Now</button>
            </div>
          </label>
          @if (tsResult(); as r) {
            <table class="kv">
              @for (row of r; track row[0]) {
                <tr><td>{{ row[0] }}</td><td class="val">{{ row[1] }}</td></tr>
              }
            </table>
          }
        </div>
        <div class="col">
          <label class="field">
            <span>📅 Date &amp; time (your time zone)</span>
            <input class="mono" type="datetime-local" step="1" [(ngModel)]="dateInput" (ngModelChange)="fromDate()" />
          </label>
          @if (dateResult(); as d) {
            <table class="kv">
              <tr><td>Seconds</td><td class="val">{{ d.s }}</td><td><button type="button" class="link" (click)="copy('' + d.s)">📋 Copy</button></td></tr>
              <tr><td>Milliseconds</td><td class="val">{{ d.ms }}</td><td><button type="button" class="link" (click)="copy('' + d.ms)">📋 Copy</button></td></tr>
            </table>
          }
        </div>
      </div>
    </section>
    @if (message(); as m) {
      <p [class]="m.ok ? 'ok' : 'error'">{{ m.text }}</p>
    }
  `,
  styles: [
    DEV_STYLES,
    `
      .checks {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .bar input {
        min-width: 0;
      }
    `,
  ],
})
export class GenerateComponent implements OnDestroy {
  pwLength = 20;
  pwCount = 5;
  useLower = true;
  useUpper = true;
  useDigits = true;
  useSymbols = true;
  noAmbiguous = false;
  readonly passwords = signal<string[]>([]);
  readonly alphabet = signal('');
  readonly entropy = computed(() => Math.floor(this.pwLengthSig() * Math.log2(Math.max(1, this.alphabet().length))));
  private readonly pwLengthSig = signal(20);

  uuidCount = 5;
  uuidUpper = false;
  uuidNoDash = false;
  uuidBraces = false;
  readonly uuids = signal<string[]>([]);

  tsInput = '';
  dateInput = '';
  readonly tsResult = signal<[string, string][] | null>(null);
  readonly dateResult = signal<{ s: number; ms: number } | null>(null);
  readonly nowSec = signal(Math.floor(Date.now() / 1000));
  private readonly clock = setInterval(() => this.nowSec.set(Math.floor(Date.now() / 1000)), 1000);

  readonly message = signal<{ ok: boolean; text: string } | null>(null);

  constructor() {
    this.genPasswords();
    this.genUuids();
    this.tsInput = String(this.nowSec());
    this.fromTs();
  }

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }

  genPasswords(): void {
    const chosen = [
      this.useLower && SETS.lower,
      this.useUpper && SETS.upper,
      this.useDigits && SETS.digits,
      this.useSymbols && SETS.symbols,
    ].filter((s): s is string => !!s);
    const sets = chosen.map((s) => (this.noAmbiguous ? s.replace(AMBIGUOUS, '') : s));
    const all = sets.join('');
    this.alphabet.set(all);
    this.pwLengthSig.set(this.pwLength);
    if (!all) {
      this.passwords.set([]);
      this.message.set({ ok: false, text: 'Pick at least one character type.' });
      return;
    }
    this.message.set(null);
    const n = Math.min(50, Math.max(1, Math.floor(this.pwCount || 1)));
    this.passwords.set(Array.from({ length: n }, () => this.password(sets, all)));
  }

  /** A password with at least one character from every chosen set. */
  private password(sets: string[], all: string): string {
    const chars = Array.from({ length: this.pwLength }, () => all[randomInt(all.length)]);
    if (this.pwLength >= sets.length) {
      const slots = [...chars.keys()];
      for (const set of sets) {
        const slot = slots.splice(randomInt(slots.length), 1)[0];
        chars[slot] = set[randomInt(set.length)];
      }
    }
    return chars.join('');
  }

  genUuids(): void {
    const n = Math.min(500, Math.max(1, Math.floor(this.uuidCount || 1)));
    this.uuids.set(
      Array.from({ length: n }, () => {
        let u: string = crypto.randomUUID();
        if (this.uuidNoDash) u = u.replace(/-/g, '');
        if (this.uuidUpper) u = u.toUpperCase();
        return this.uuidBraces ? `{${u}}` : u;
      }),
    );
  }

  fromTs(): void {
    const raw = this.tsInput.trim();
    if (!/^-?\d+(\.\d+)?$/.test(raw)) {
      this.tsResult.set(raw ? [['Error', 'Enter a number of seconds or milliseconds']] : null);
      return;
    }
    const n = Number(raw);
    const ms = Math.abs(n) >= 1e11 ? n : n * 1000; // 11+ digits: already milliseconds
    const d = new Date(ms);
    if (isNaN(d.getTime())) {
      this.tsResult.set([['Error', 'Out of range']]);
      return;
    }
    const diff = (ms - Date.now()) / 1000;
    const abs = Math.abs(diff);
    const rel =
      abs < 60 ? `${Math.round(abs)} s` : abs < 3600 ? `${Math.round(abs / 60)} min` : abs < 172800 ? `${(abs / 3600).toFixed(1)} h` : `${Math.round(abs / 86400)} days`;
    this.tsResult.set([
      ['Read as', Math.abs(n) >= 1e11 ? 'milliseconds' : 'seconds'],
      ['Your time', d.toLocaleString()],
      ['UTC', d.toUTCString()],
      ['ISO 8601', d.toISOString()],
      ['Relative', diff >= 0 ? `in ${rel}` : `${rel} ago`],
    ]);
  }

  fromDate(): void {
    const d = new Date(this.dateInput);
    this.dateResult.set(isNaN(d.getTime()) ? null : { s: Math.floor(d.getTime() / 1000), ms: d.getTime() });
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }
}
