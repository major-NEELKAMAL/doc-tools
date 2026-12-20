import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DEV_STYLES, copyText, errorText } from './dev-shared';
import { SchemeFormComponent } from './scheme-form.component';
import {
  Found,
  MarkerOptions,
  PRESETS,
  SchemeConfig,
  decryptValue,
  encryptValue,
  findEncrypted,
  presetConfig,
  splitLine,
  wholeFile,
} from './secrets-lib';

/** One encrypted value found in the file, and its decrypted text. */
interface Item {
  f: Found;
  include: boolean;
  plain?: string;
  error?: string;
}

type Step = 1 | 2 | 3 | 4 | 5;
/** What step 4 encrypts: the values that were encrypted before, chosen lines, or the whole file. */
type Target = 'values' | 'lines' | 'whole';
type Marker = 'enc' | 'cipher' | 'none' | 'custom';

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

interface Result {
  text: string;
  count: number;
  errors: string[];
  verified: boolean;
}

/**
 * Re-keys the secrets in a config or source file, one step at a time: the
 * file, the old key, the decrypted file, the new key and what to encrypt, and
 * the new encrypted file. The steps are listed on the left; the open step
 * fills the panel on the right, so nothing needs scrolling.
 */
@Component({
  selector: 'app-dev-secrets',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, SchemeFormComponent],
  template: `
    <div class="wizard">
      <!-- The steps -->
      <nav class="steps" aria-label="Steps">
        @for (s of steps(); track s.n) {
          @if (s.visible) {
            <button
              type="button"
              class="step"
              [class.child]="s.child"
              [class.active]="step() === s.n"
              [class.done]="s.done"
              [disabled]="!s.enabled"
              (click)="step.set(s.n)"
            >
              <span class="dot">{{ s.done && step() !== s.n ? '✓' : s.n }}</span>
              <span class="txt">
                <strong>{{ s.icon }} {{ s.title }}</strong>
                <small>{{ s.sub }}</small>
              </span>
            </button>
          }
        }
      </nav>

      <section class="stage">
        @switch (step()) {
          <!-- ① The file -->
          @case (1) {
            <header class="stage-head">
              <h3>① 📄 File with encrypted values</h3>
              <label class="secondary upload">
                📤 Upload file
                <input type="file" (change)="onFile($event)" hidden />
              </label>
              @if (text()) {
                <button type="button" class="secondary" (click)="clearAll()">🧹 Clear</button>
              }
            </header>
            <div class="stage-body">
              @if (fileName()) {
                <p class="note">📎 {{ fileName() }} · {{ lineCount() }} lines</p>
              }
              <textarea
                class="fill src"
                [ngModel]="text()"
                (ngModelChange)="setText($event)"
                spellcheck="false"
                placeholder="Upload any text file — .properties, .yml, .java, .py, .env, .json, .xml … — or paste its content here."
              ></textarea>
              <div class="markers">
                <span class="lbl">🔎 Find values marked as</span>
                <label class="check"><input type="checkbox" [(ngModel)]="markers.enc" (ngModelChange)="find()" /> <code>ENC(…)</code></label>
                <label class="check"><input type="checkbox" [(ngModel)]="markers.cipher" (ngModelChange)="find()" /> <code>{{ '{' }}cipher{{ '}' }}…</code></label>
                <label class="check"><input type="checkbox" [(ngModel)]="markers.bare" (ngModelChange)="find()" /> Values that look encrypted (a guess)</label>
                <label class="check"><input type="checkbox" [ngModel]="whole()" (ngModelChange)="whole.set($event); find()" /> The whole file is one encrypted value</label>
                <label class="inline">
                  🏷️ Own marker
                  <input class="mono sm" type="text" [(ngModel)]="markers.customPrefix" (ngModelChange)="find()" placeholder="before, e.g. SECRET(" spellcheck="false" />
                  <input class="mono sm" type="text" [(ngModel)]="markers.customSuffix" (ngModelChange)="find()" placeholder="after, e.g. )" spellcheck="false" />
                </label>
              </div>
            </div>
            <footer class="stage-foot">
              @if (text()) {
                @if (items().length) {
                  <span class="ok grow">🔐 {{ items().length }} encrypted value{{ plural(items().length) }} found on {{ encLines() }} line{{ plural(encLines()) }}.</span>
                } @else {
                  <span class="warn grow">No encrypted values found. Tick another marker, set your own, or tick "the whole file".</span>
                }
              } @else {
                <span class="note grow">Upload or paste a file to start.</span>
              }
              <button type="button" class="primary" [disabled]="!items().length" (click)="step.set(2)">Next: old key →</button>
            </footer>
          }

          <!-- ② Old key and settings -->
          @case (2) {
            <header class="stage-head">
              <h3>② 🔑 How the values were encrypted (old key)</h3>
            </header>
            <div class="stage-body">
              <p class="note">Fill in what the program that encrypted them used — the language does not matter, only these settings.</p>
              <app-scheme-form [config]="oldCfg" (changed)="message.set(null)" />
            </div>
            <footer class="stage-foot">
              <button type="button" class="secondary" (click)="step.set(1)">← Back</button>
              <span class="grow">
                @if (message(); as m) {
                  <span [class]="m.ok ? 'ok' : 'bad'">{{ m.text }}</span>
                }
              </span>
              <button type="button" class="primary" [disabled]="busy() || !included()" (click)="decrypt()">
                🔓 Decrypt {{ included() }} value{{ plural(included()) }} →
              </button>
            </footer>
          }

          <!-- ③ The decrypted file -->
          @case (3) {
            <header class="stage-head">
              <h3>③ 🔓 Decrypted file</h3>
              <nav class="tabs">
                <button type="button" [class.active]="decTab() === 'diff'" (click)="decTab.set('diff')">🔍 Comparison</button>
                <button type="button" [class.active]="decTab() === 'values'" (click)="decTab.set('values')">🔐 Values ({{ items().length }})</button>
              </nav>
            </header>
            <div class="stage-body">
              @if (decTab() === 'diff') {
                <ng-container *ngTemplateOutlet="diffView; context: { rows: decRows(), left: '📄 Original', right: '🔓 Decrypted', badge: '🔓 Decrypted', what: 'decrypted' }" />
              } @else {
                <div class="fill scroll">
                  <table class="vals">
                    <thead>
                      <tr>
                        <th></th>
                        <th>Line</th>
                        <th>Encrypted value</th>
                        <th>Decrypted value <em>(you can edit it)</em></th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (it of items(); track it.f.id) {
                        <tr [class.off]="!it.include">
                          <td><input type="checkbox" [(ngModel)]="it.include" (ngModelChange)="changedValues()" title="Include this value" /></td>
                          <td class="num">{{ it.f.line < 0 ? 'all' : it.f.line + 1 }}</td>
                          <td class="mono-cell" [title]="it.f.cipher">
                            {{ short(it.f.cipher) }}
                            @if (it.f.guess) {
                              <span class="tag">guess</span>
                            }
                          </td>
                          <td>
                            @if (it.plain !== undefined) {
                              <input class="mono plain" type="text" [ngModel]="it.plain" (ngModelChange)="it.plain = $event; changedValues()" spellcheck="false" />
                            } @else if (it.error) {
                              <span class="bad">✖ {{ it.error }}</span>
                            } @else {
                              <span class="muted">— not decrypted</span>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>
            <footer class="stage-foot">
              <button type="button" class="secondary" (click)="download(decrypted(), 'decrypted')">⬇️ Download</button>
              <button type="button" class="secondary" (click)="copy(decrypted())">📋 Copy</button>
              <span class="grow small">
                @if (message(); as m) {
                  <span [class]="m.ok ? 'ok' : 'bad'">{{ m.text }}</span>
                } @else {
                  <span class="warn-text">⚠️ Holds your secrets in plain text — don't commit or share it.</span>
                }
              </span>
              <button type="button" class="primary" (click)="startEncrypt()">🔒 Encrypt it again with a new key →</button>
            </footer>
          }

          <!-- ④ New key and what to encrypt -->
          @case (4) {
            <header class="stage-head">
              <h3>④ 🔒 New key — and what to encrypt</h3>
              <nav class="tabs">
                <button type="button" [class.active]="target() === 'values'" (click)="setTarget('values')">🔐 Values encrypted before ({{ decryptedCount() }})</button>
                <button type="button" [class.active]="target() === 'lines'" (click)="setTarget('lines')">☑️ Lines I choose</button>
                <button type="button" [class.active]="target() === 'whole'" (click)="setTarget('whole')">📄 Whole file</button>
              </nav>
            </header>
            <div class="stage-body split">
              <!-- The decrypted file; in "lines" mode each line has a checkbox. -->
              <div class="pane">
                <div class="pane-head">
                  <strong>🔓 Decrypted file</strong>
                  @if (target() === 'lines') {
                    <span class="grow"></span>
                    <button type="button" class="link" (click)="selectLines('encrypted')">Lines encrypted before</button>
                    <button type="button" class="link" (click)="selectLines('all')">All</button>
                    <button type="button" class="link" (click)="selectLines('none')">None</button>
                  }
                </div>
                <div class="lines">
                  @for (l of decLines(); track $index) {
                    <label class="line" [class.pick]="isPicked($index)" [class.dim]="target() === 'lines' && !l.parts">
                      @if (target() === 'lines') {
                        <input type="checkbox" [disabled]="!l.parts" [checked]="picked().has($index)" (change)="togglePick($index)" />
                      }
                      <span class="num">{{ $index + 1 }}</span>
                      <code class="lt">@if (isPicked($index) && l.parts) {<span>{{ l.parts.head }}</span><mark>{{ l.parts.value }}</mark><span>{{ l.parts.tail }}</span>} @else if (target() === 'whole') {<mark>{{ l.text }}</mark>} @else {<span>{{ l.text }}</span>}</code>
                    </label>
                  }
                </div>
                <p class="note">{{ targetNote() }}</p>
              </div>

              <div class="pane form">
                @if (target() !== 'values') {
                  <div class="row">
                    <label class="field">
                      <span>🏷️ Mark the new values as</span>
                      <select [ngModel]="marker()" (ngModelChange)="marker.set($event); result.set(null)">
                        <option value="enc">ENC(…)</option>
                        <option value="cipher">{{ '{' }}cipher{{ '}' }}…</option>
                        <option value="none">No marker</option>
                        <option value="custom">Own marker</option>
                      </select>
                    </label>
                    @if (marker() === 'custom') {
                      <label class="field">
                        <span>Before</span>
                        <input class="mono" type="text" [(ngModel)]="customBefore" spellcheck="false" />
                      </label>
                      <label class="field">
                        <span>After</span>
                        <input class="mono" type="text" [(ngModel)]="customAfter" spellcheck="false" />
                      </label>
                    }
                  </div>
                }
                <div class="bar">
                  <strong class="grow">🔑 New key and settings</strong>
                  <button type="button" class="link" (click)="copyOldSettings()">📋 Same settings as the old key</button>
                </div>
                <app-scheme-form [config]="newCfg" (changed)="result.set(null)" />
              </div>
            </div>
            <footer class="stage-foot">
              <button type="button" class="secondary" (click)="step.set(3)">← Back</button>
              <span class="grow">
                @if (message(); as m) {
                  <span [class]="m.ok ? 'ok' : 'bad'">{{ m.text }}</span>
                }
              </span>
              <button type="button" class="primary" [disabled]="busy() || !targetCount()" (click)="encrypt()">
                🔒 Encrypt {{ targetLabel() }} →
              </button>
            </footer>
          }

          <!-- ⑤ The new encrypted file -->
          @case (5) {
            <header class="stage-head">
              <h3>⑤ 📦 New encrypted file</h3>
              <nav class="tabs">
                <button type="button" [class.active]="newTab() === 'dec'" (click)="newTab.set('dec')">🔓 Decrypted ↔ New</button>
                <button type="button" [class.active]="newTab() === 'orig'" (click)="newTab.set('orig')">📄 Original ↔ New</button>
              </nav>
            </header>
            <div class="stage-body">
              @if (result(); as r) {
                <p [class]="r.verified ? 'ok' : 'bad'">
                  {{ r.verified ? '✅ Checked: all ' + r.count + ' new value' + plural(r.count) + ' decrypt back to the same text with the new key.' : '✖ ' + r.errors.join(' · ') }}
                </p>
                @if (newTab() === 'dec') {
                  <ng-container *ngTemplateOutlet="diffView; context: { rows: newRows(), left: '🔓 Decrypted', right: '🔒 New encrypted', badge: '🔒 Encrypted', what: 'encrypted' }" />
                } @else {
                  <ng-container *ngTemplateOutlet="diffView; context: { rows: origRows(), left: '📄 Original', right: '🔒 New encrypted', badge: '🔁 New key', what: 'changed' }" />
                }
              }
            </div>
            <footer class="stage-foot">
              <button type="button" class="secondary" (click)="step.set(4)">← Back</button>
              <span class="grow">
                @if (message(); as m) {
                  <span [class]="m.ok ? 'ok' : 'bad'">{{ m.text }}</span>
                }
              </span>
              <button type="button" class="secondary" (click)="copy(result()?.text ?? '')">📋 Copy</button>
              <button type="button" class="primary" (click)="download(result()?.text ?? '', 'encrypted')">⬇️ Download new file</button>
            </footer>
          }
        }
      </section>
    </div>

    <!-- Line-by-line comparison, used by steps ③ and ⑤. -->
    <ng-template #diffView let-rows="rows" let-left="left" let-right="right" let-badge="badge" let-what="what">
      <div class="bar">
        <span class="note grow">{{ summary(rows, what) }}</span>
        <label class="check"><input type="checkbox" [ngModel]="onlyChanged()" (ngModelChange)="onlyChanged.set($event)" /> Only changed lines</label>
      </div>
      <div class="diff fill">
        <table>
          <thead>
            <tr>
              <th class="num">#</th>
              <th>{{ left }}</th>
              <th>{{ right }}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows; track r.n) {
              @if (r.changed || !onlyChanged()) {
                <tr [class.changed]="r.changed">
                  <td class="num">{{ r.n }}</td>
                  <td class="code left">@for (s of r.left; track $index) {<span [class.mark]="s.m">{{ s.t }}</span>}</td>
                  <td class="code right">@for (s of r.right; track $index) {<span [class.mark]="s.m">{{ s.t }}</span>}</td>
                  <td class="badge">
                    @if (r.changed) {
                      <span>{{ badge }}</span>
                    }
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
    </ng-template>
  `,
  styles: [
    DEV_STYLES,
    `
      /* Steps on the left, the open step on the right; the whole tool fits the window. */
      .wizard {
        display: grid;
        grid-template-columns: 250px minmax(0, 1fr);
        gap: 14px;
        height: max(440px, calc(100vh - 300px));
      }
      .steps {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px;
        border: 1px solid #e3e6ea;
        border-radius: 12px;
        background: #fff;
        overflow: auto;
      }
      .step {
        position: relative;
        display: flex;
        align-items: flex-start;
        gap: 10px;
        width: 100%;
        padding: 9px 10px;
        border: 1px solid transparent;
        border-radius: 10px;
        background: none;
        color: #1f2937;
        font: inherit;
        text-align: left;
        cursor: pointer;
        box-shadow: none;
      }
      .step:hover:not(:disabled) {
        background: #f5f3ff;
        filter: none;
        transform: none;
      }
      .step.active {
        border-color: #c4b5fd;
        background: #f5f3ff;
      }
      .step:disabled {
        opacity: 0.45;
        cursor: default;
      }
      /* ④ and ⑤ hang off ③ like branches of a tree. */
      .step.child {
        margin-left: 22px;
        width: calc(100% - 22px);
      }
      .step.child::before {
        content: '';
        position: absolute;
        left: -12px;
        top: -4px;
        width: 10px;
        height: 26px;
        border-left: 2px solid #d8d2f5;
        border-bottom: 2px solid #d8d2f5;
        border-bottom-left-radius: 6px;
      }
      .dot {
        flex: 0 0 26px;
        height: 26px;
        border-radius: 50%;
        display: grid;
        place-items: center;
        background: #eef0f2;
        color: #5b6470;
        font-weight: 700;
        font-size: 0.85rem;
      }
      .step.done .dot {
        background: #d1fadf;
        color: #067647;
      }
      .step.active .dot {
        background: var(--brand-gradient);
        color: #fff;
      }
      .txt {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .txt strong {
        font-size: 0.9rem;
      }
      .txt small {
        color: #6b7280;
        font-size: 0.78rem;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .stage {
        display: flex;
        flex-direction: column;
        min-height: 0;
        border: 1px solid #e3e6ea;
        border-radius: 12px;
        background: #fff;
        overflow: hidden;
      }
      .stage-head,
      .stage-foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 10px;
        padding: 12px 16px;
      }
      .stage-head {
        border-bottom: 1px solid #eef0f2;
      }
      .stage-head h3 {
        flex: 1 0 auto;
      }
      .stage-foot {
        border-top: 1px solid #eef0f2;
        background: #fafbfc;
      }
      .stage-foot .primary,
      .stage-foot .secondary,
      .stage-head .secondary {
        padding: 8px 14px;
      }
      .grow {
        flex: 1;
        min-width: 0;
      }
      .small {
        font-size: 0.85rem;
      }
      .warn-text {
        color: #8a5300;
      }
      .stage-body {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px 16px;
        overflow: auto;
      }
      /* The main element of a step (text box, table, comparison) takes the room left. */
      .fill {
        flex: 1 1 0;
        min-height: 160px;
      }
      textarea.fill {
        resize: none;
      }
      textarea.src {
        white-space: pre;
        overflow: auto;
      }
      .upload {
        cursor: pointer;
      }
      .markers {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
        align-items: center;
        font-size: 0.9rem;
      }
      .markers .lbl {
        font-weight: 600;
        color: #374151;
      }
      .inline {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      input.sm {
        width: 150px;
        padding: 5px 8px;
      }
      .tabs button {
        padding: 7px 12px;
      }
      button.link {
        padding: 2px 6px;
        font-size: 0.85rem;
      }

      /* Values table */
      .scroll {
        overflow: auto;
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
        position: sticky;
        top: 0;
        background: #fff;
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
        min-width: 220px;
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

      /* Step ④: the file on the left, the new key on the right. */
      .split {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 16px;
        overflow: hidden;
      }
      .pane {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-height: 0;
      }
      .pane.form {
        overflow: auto;
        padding-right: 4px;
      }
      .pane-head {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .lines {
        flex: 1;
        min-height: 0;
        overflow: auto;
        border: 1px solid #e3e6ea;
        border-radius: 8px;
        background: #fbfcfd;
      }
      .line {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 1px 8px;
        cursor: pointer;
        font-size: 0.8rem;
      }
      .line:hover {
        background: #f5f3ff;
      }
      .line.pick {
        background: #fff7e6;
      }
      .line.dim {
        cursor: default;
        opacity: 0.55;
      }
      .line input {
        margin: 3px 0 0;
      }
      .line .num {
        min-width: 2.5em;
        line-height: 1.6;
      }
      code.lt {
        padding: 0;
        background: none;
        font-size: inherit;
        line-height: 1.6;
        white-space: pre-wrap;
        word-break: break-all;
      }
      code.lt mark {
        background: #fde68a;
        border-radius: 3px;
      }

      /* Comparison */
      .diff {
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

      /* Narrow screens: the steps become a row on top, and the page scrolls normally. */
      @media (max-width: 900px) {
        .wizard {
          grid-template-columns: minmax(0, 1fr);
          height: auto;
        }
        .steps {
          flex-direction: row;
          overflow-x: auto;
        }
        .step,
        .step.child {
          flex: 0 0 auto;
          width: auto;
          margin-left: 0;
        }
        .step.child::before {
          display: none;
        }
        .txt small {
          display: none;
        }
        .stage-body {
          overflow: visible;
        }
        .fill {
          flex: none;
          height: 55vh;
        }
        .split {
          grid-template-columns: minmax(0, 1fr);
          overflow: visible;
        }
        .lines {
          max-height: 45vh;
        }
        .diff table {
          min-width: 640px;
        }
      }
    `,
  ],
})
export class SecretsComponent {
  markers: MarkerOptions = { enc: true, cipher: true, customPrefix: '', customSuffix: '', bare: false };
  readonly oldCfg: SchemeConfig = presetConfig('jasypt-aes');
  readonly newCfg: SchemeConfig = presetConfig('jasypt-aes');
  customBefore = 'ENC(';
  customAfter = ')';

  readonly step = signal<Step>(1);
  readonly text = signal('');
  readonly fileName = signal('');
  readonly whole = signal(false);
  readonly items = signal<Item[]>([]);
  readonly busy = signal(false);
  readonly message = signal<{ ok: boolean; text: string } | null>(null);
  readonly decTab = signal<'diff' | 'values'>('diff');
  readonly newTab = signal<'dec' | 'orig'>('dec');
  readonly onlyChanged = signal(false);
  /** The user asked to encrypt the decrypted file again (opens steps ④ and ⑤). */
  readonly wantEncrypt = signal(false);
  readonly target = signal<Target>('values');
  readonly marker = signal<Marker>('enc');
  /** Lines chosen in "lines" mode (0-based). */
  readonly picked = signal<Set<number>>(new Set());
  readonly result = signal<Result | null>(null);
  /** Bumped when an item changes in place. */
  private readonly tick = signal(0);

  readonly lineCount = computed(() => trimEnd(this.text()).split('\n').length);
  readonly encLines = computed(() => new Set(this.items().map((i) => i.f.line)).size);
  readonly included = computed(() => (this.tick(), this.items().filter((i) => i.include).length));
  readonly decryptedCount = computed(() => (this.tick(), this.items().filter((i) => i.include && i.plain !== undefined).length));

  readonly decrypted = computed(() => (this.tick(), this.render((it) => (it.include && it.plain !== undefined ? it.plain : null))));
  readonly decLines = computed(() => trimEnd(this.decrypted()).split('\n').map((text) => ({ text, parts: splitLine(text) })));
  readonly decRows = computed(() => lineDiff(this.text(), this.decrypted()));
  readonly newRows = computed(() => lineDiff(this.decrypted(), this.result()?.text ?? ''));
  readonly origRows = computed(() => lineDiff(this.text(), this.result()?.text ?? ''));

  readonly targetCount = computed(() => {
    const t = this.target();
    return t === 'values' ? this.decryptedCount() : t === 'lines' ? this.picked().size : 1;
  });
  readonly targetLabel = computed(() => {
    const n = this.targetCount();
    const t = this.target();
    return t === 'whole' ? 'the whole file' : `${n} ${t === 'values' ? 'value' : 'line'}${this.plural(n)}`;
  });
  readonly targetNote = computed(() => {
    switch (this.target()) {
      case 'values':
        return '🔐 The values that were encrypted before (highlighted) are encrypted again with the new key, keeping their markers.';
      case 'lines':
        return '☑️ Tick the lines to encrypt. The value after "=" or ":" is encrypted (inside the quotes when it is quoted); a line without a key is encrypted whole.';
      case 'whole':
        return '📄 The whole decrypted file becomes one encrypted value.';
    }
  });

  readonly steps = computed(() => {
    const items = this.items().length;
    const dec = this.decryptedCount();
    const r = this.result();
    const preset = PRESETS.find((p) => p.id === this.oldCfg.preset)?.label.split(' (')[0] ?? '';
    return [
      { n: 1 as Step, icon: '📄', title: 'File', sub: this.fileName() || (items ? `${items} encrypted value${this.plural(items)}` : 'Upload or paste'), enabled: true, done: items > 0, child: false, visible: true },
      { n: 2 as Step, icon: '🔑', title: 'Old key', sub: dec ? `${dec} decrypted` : preset, enabled: items > 0, done: dec > 0, child: false, visible: true },
      { n: 3 as Step, icon: '🔓', title: 'Decrypted file', sub: dec ? `${dec} value${this.plural(dec)} decrypted` : 'Decrypt first', enabled: dec > 0, done: this.wantEncrypt(), child: false, visible: true },
      { n: 4 as Step, icon: '🔒', title: 'New key & lines', sub: this.targetLabel(), enabled: dec > 0 && this.wantEncrypt(), done: !!r, child: true, visible: this.wantEncrypt() },
      { n: 5 as Step, icon: '📦', title: 'New encrypted file', sub: r ? `${r.count} encrypted${r.verified ? ' ✓' : ''}` : 'Encrypt first', enabled: !!r, done: false, child: true, visible: this.wantEncrypt() },
    ];
  });

  plural(n: number): string {
    return n === 1 ? '' : 's';
  }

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

  /** Looks for encrypted values again; everything after step ① starts over. */
  find(): void {
    const t = this.text();
    const found = !t.trim() ? [] : this.whole() ? [wholeFile(t)] : findEncrypted(t, this.markers);
    this.items.set(found.map((f) => ({ f, include: true })));
    this.message.set(null);
    this.result.set(null);
    this.wantEncrypt.set(false);
    this.picked.set(new Set());
  }

  clearAll(): void {
    this.fileName.set('');
    this.setText('');
  }

  /** A decrypted value was edited or (un)ticked: the new file no longer matches. */
  changedValues(): void {
    this.result.set(null);
    this.tick.update((n) => n + 1);
  }

  decrypt(): Promise<void> {
    return this.work(async () => {
      let ok = 0;
      let bad = 0;
      for (const it of this.items()) {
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
      this.result.set(null);
      if (!ok) throw new Error(`None of the ${bad} values could be decrypted: check the key and the settings.`);
      this.decTab.set('diff');
      this.step.set(3);
      return bad ? `🔓 Decrypted ${ok}; ${bad} could not be decrypted (see Values).` : `🔓 Decrypted all ${ok} values.`;
    });
  }

  startEncrypt(): void {
    this.wantEncrypt.set(true);
    this.message.set(null);
    this.step.set(4);
  }

  setTarget(t: Target): void {
    this.target.set(t);
    this.result.set(null);
    this.message.set(null);
    if (t === 'lines' && !this.picked().size) this.selectLines('encrypted');
    if (t === 'whole') this.marker.set('none');
    else if (this.marker() === 'none') this.marker.set(this.defaultMarker());
  }

  /** The marker the file already uses. */
  private defaultMarker(): Marker {
    const p = this.items()[0]?.f.prefix ?? '';
    return p.startsWith('{cipher}') ? 'cipher' : p && !p.startsWith('ENC(') ? 'custom' : 'enc';
  }

  selectLines(which: 'encrypted' | 'all' | 'none'): void {
    const lines = this.decLines();
    const set = new Set<number>();
    if (which === 'all') lines.forEach((l, i) => l.parts && set.add(i));
    if (which === 'encrypted') {
      for (const it of this.items()) if (it.include && it.plain !== undefined && it.f.line >= 0 && lines[it.f.line]?.parts) set.add(it.f.line);
    }
    this.picked.set(set);
    this.result.set(null);
  }

  togglePick(i: number): void {
    const set = new Set(this.picked());
    if (set.has(i)) set.delete(i);
    else set.add(i);
    this.picked.set(set);
    this.result.set(null);
  }

  /** Whether line i is highlighted as "will be encrypted" in step ④. */
  isPicked(i: number): boolean {
    const t = this.target();
    if (t === 'lines') return this.picked().has(i);
    if (t === 'values') return this.items().some((it) => it.f.line === i && it.include && it.plain !== undefined);
    return false;
  }

  copyOldSettings(): void {
    Object.assign(this.newCfg, { ...this.oldCfg, key: this.newCfg.key });
    this.result.set(null);
  }

  encrypt(): Promise<void> {
    return this.work(async () => {
      if (!this.newCfg.key) throw new Error('Enter the new key');
      const errors: string[] = [];
      let count = 0;
      let mismatch = 0;
      const enc = async (plain: string, where: string): Promise<string | null> => {
        try {
          const c = await encryptValue(this.newCfg, plain);
          if ((await decryptValue(this.newCfg, c)) !== plain) mismatch++;
          count++;
          return c;
        } catch (e) {
          errors.push(`${where}: ${errorText(e)}`);
          return null;
        }
      };

      let text: string;
      const t = this.target();
      if (t === 'values') {
        const fresh = new Map<number, string>();
        for (const it of this.items()) {
          if (!it.include || it.plain === undefined) continue;
          const c = await enc(it.plain, `line ${it.f.line + 1}`);
          if (c) fresh.set(it.f.id, c);
        }
        // Values that could not be decrypted keep their old ciphertext.
        text = this.render((it) => {
          const c = fresh.get(it.f.id);
          return c ? it.f.prefix + c + it.f.suffix : null;
        });
      } else if (t === 'lines') {
        const lines = trimEnd(this.decrypted()).split('\n');
        for (const i of [...this.picked()].sort((a, b) => a - b)) {
          const parts = splitLine(lines[i]);
          if (!parts) continue;
          const c = await enc(parts.value, `line ${i + 1}`);
          if (c) lines[i] = parts.head + this.wrap(c) + parts.tail;
        }
        text = lines.join('\n') + (this.decrypted().endsWith('\n') ? '\n' : '');
      } else {
        const c = await enc(this.decrypted(), 'whole file');
        text = c ? this.wrap(c) + '\n' : this.decrypted();
      }

      if (!count) throw new Error('Nothing was encrypted: ' + (errors[0] ?? 'check the settings'));
      if (mismatch) errors.push(`${mismatch} value${this.plural(mismatch)} did not decrypt back to the same text`);
      this.result.set({ text, count, errors, verified: !errors.length });
      this.newTab.set('dec');
      this.step.set(5);
      return `🔒 Encrypted ${count} value${this.plural(count)} with the new key.`;
    });
  }

  private wrap(cipher: string): string {
    switch (this.marker()) {
      case 'enc':
        return `ENC(${cipher})`;
      case 'cipher':
        return `{cipher}${cipher}`;
      case 'custom':
        return this.customBefore + cipher + this.customAfter;
      default:
        return cipher;
    }
  }

  summary(rows: Row[], what: string): string {
    const changed = rows.filter((r) => r.changed).length;
    if (!changed) return 'No lines changed.';
    if (changed === rows.length) return `All ${rows.length} lines ${what}.`;
    return `${changed} of ${rows.length} lines ${what}; the other lines are unchanged.`;
  }

  short(s: string): string {
    return s.length > 44 ? s.slice(0, 20) + '…' + s.slice(-20) : s;
  }

  async copy(text: string): Promise<void> {
    const ok = text && (await copyText(text));
    this.message.set(ok ? { ok: true, text: '📋 Copied.' } : { ok: false, text: 'Could not copy.' });
  }

  download(text: string, tag: 'decrypted' | 'encrypted'): void {
    const name = this.fileName() || 'file.txt';
    const dot = name.lastIndexOf('.');
    const suffix = tag === 'decrypted' ? 'decrypted' : 'reencrypted';
    const out = dot > 0 ? `${name.slice(0, dot)}.${suffix}${name.slice(dot)}` : `${name}.${suffix}`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = out;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** The file with each found value replaced by `swap(item)` (null keeps the original text). */
  private render(swap: (it: Item) => string | null): string {
    const items = this.items();
    if (this.whole()) return (items[0] && swap(items[0])) ?? this.text();
    const byLine = new Map<number, Item[]>();
    for (const it of items) byLine.set(it.f.line, [...(byLine.get(it.f.line) ?? []), it]);
    return this.text()
      .split('\n')
      .map((line, i) => {
        let out = '';
        let pos = 0;
        for (const it of byLine.get(i) ?? []) {
          out += line.slice(pos, it.f.start) + (swap(it) ?? line.slice(it.f.start, it.f.end));
          pos = it.f.end;
        }
        return out + line.slice(pos);
      })
      .join('\n');
  }

  private async work(op: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    try {
      this.message.set({ ok: true, text: await op() });
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    } finally {
      this.busy.set(false);
      this.tick.update((n) => n + 1);
    }
  }
}

/** The text without the final newline, so a file ending in one has no empty last line. */
function trimEnd(text: string): string {
  return text.endsWith('\n') ? text.slice(0, -1) : text;
}

/** Compares two texts line by line; in a changed line only the part that differs is marked. */
function lineDiff(a: string, b: string): Row[] {
  const left = trimEnd(a).split('\n');
  const right = trimEnd(b).split('\n');
  return Array.from({ length: Math.max(left.length, right.length) }, (_, i) => {
    const x = left[i] ?? '';
    const y = right[i] ?? '';
    if (x === y) return { n: i + 1, left: [{ t: x, m: false }], right: [{ t: y, m: false }], changed: false };
    let p = 0;
    while (p < x.length && p < y.length && x[p] === y[p]) p++;
    let s = 0;
    while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s++;
    const segs = (z: string): Seg[] =>
      [
        { t: z.slice(0, p), m: false },
        { t: z.slice(p, z.length - s), m: true },
        { t: z.slice(z.length - s), m: false },
      ].filter((g) => g.t);
    return { n: i + 1, left: segs(x), right: segs(y), changed: true };
  });
}
