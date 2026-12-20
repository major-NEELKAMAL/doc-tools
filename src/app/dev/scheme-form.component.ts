import { Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CIPHERS, cipherInfo, randomBytes, toBase64Url } from './crypto-lib';
import { DEV_STYLES } from './dev-shared';
import { PRESETS, SchemeConfig, presetConfig } from './secrets-lib';

/**
 * The settings that say how values were (or will be) encrypted: algorithm,
 * key, key hashing / derivation, salt, IV and text encoding. A preset fills
 * them in for a common tool; changing any field makes it "Custom".
 */
@Component({
  selector: 'app-scheme-form',
  standalone: true,
  imports: [FormsModule],
  template: `
    @let c = config();
    <div class="row">
      <label class="field grow">
        <span>🧩 Encrypted with</span>
        <select [ngModel]="c.preset" (ngModelChange)="applyPreset($event)">
          @for (p of presets; track p.id) {
            <option [value]="p.id">{{ p.label }}</option>
          }
        </select>
      </label>
    </div>
    <p class="note">{{ presetNote() }}</p>

    <div class="row">
      <label class="field grow">
        <span>🔑 {{ c.kind === 'fernet' ? 'Fernet key' : c.kdf === 'none' ? 'Key' : 'Key / password' }}</span>
        <input type="text" [(ngModel)]="c.key" (ngModelChange)="emit(false)" autocomplete="off" spellcheck="false" />
      </label>
      @if (c.kind === 'cipher') {
        <label class="field">
          <span>🔤 Key is</span>
          <select [(ngModel)]="c.keyFormat" (ngModelChange)="emit()">
            <option value="text">Text</option>
            <option value="hex">Hex</option>
            <option value="base64">Base64</option>
          </select>
        </label>
      } @else {
        <div class="field gen">
          <button type="button" class="secondary" (click)="newFernetKey()">🎲 New key</button>
        </div>
      }
    </div>

    @if (c.kind === 'cipher') {
      <div class="row">
        <label class="field">
          <span>🧮 Algorithm</span>
          <select [(ngModel)]="c.alg" (ngModelChange)="algChanged()">
            @for (a of ciphers; track a.id) {
              <option [value]="a.id">{{ a.label }}</option>
            }
          </select>
        </label>
        @if (keySizes().length > 1) {
          <label class="field">
            <span>📏 Key size</span>
            <select [ngModel]="c.bits" (ngModelChange)="c.bits = +$event; emit()">
              @for (b of keySizes(); track b) {
                <option [value]="b">{{ b }}-bit</option>
              }
            </select>
          </label>
        }
        <label class="field grow">
          <span>#️⃣ Key hashing / derivation</span>
          <select [(ngModel)]="c.kdf" (ngModelChange)="emit()">
            <option value="none">None — the key bytes are used as is</option>
            <option value="sha256">SHA-256 of the key</option>
            <option value="sha1">SHA-1 of the key (first bytes)</option>
            <option value="md5">MD5 of the key</option>
            <option value="sha512">SHA-512 of the key (first bytes)</option>
            <option value="pbkdf2">PBKDF2 (PBKDF2WithHmacSHA…)</option>
            <option value="pbkdf1-md5">PBKDF1-MD5 (Java PBEWithMD5AndDES)</option>
            <option value="evp-md5">OpenSSL EVP_BytesToKey MD5 (CryptoJS passphrase)</option>
          </select>
        </label>
        @if (c.kdf === 'pbkdf2') {
          <label class="field">
            <span>🧂 PBKDF2 hash</span>
            <select [(ngModel)]="c.pbkdfHash" (ngModelChange)="emit()">
              <option value="SHA-1">HMAC-SHA1</option>
              <option value="SHA-256">HMAC-SHA256</option>
              <option value="SHA-512">HMAC-SHA512</option>
            </select>
          </label>
        }
        @if (c.kdf === 'pbkdf2' || c.kdf === 'pbkdf1-md5' || c.kdf === 'evp-md5') {
          <label class="field">
            <span>🔁 Iterations</span>
            <input type="number" min="1" [(ngModel)]="c.iterations" (ngModelChange)="emit()" />
          </label>
        }
      </div>

      <div class="row">
        <label class="field">
          <span>🧂 Salt</span>
          <select [(ngModel)]="c.salt" (ngModelChange)="emit()">
            <option value="none">None</option>
            <option value="prefix">Random, stored at the start</option>
            <option value="openssl">OpenSSL "Salted__" header</option>
            <option value="fixed">Fixed value</option>
          </select>
        </label>
        @if (c.salt === 'prefix') {
          <label class="field">
            <span>📏 Salt bytes</span>
            <input type="number" min="1" max="64" [(ngModel)]="c.saltBytes" (ngModelChange)="emit()" />
          </label>
        }
        @if (c.salt === 'fixed') {
          <label class="field grow">
            <span>🧂 Salt value</span>
            <input class="mono" type="text" [(ngModel)]="c.saltValue" (ngModelChange)="emit()" spellcheck="false" />
          </label>
          <label class="field">
            <span>🔤 Salt is</span>
            <select [(ngModel)]="c.saltFormat" (ngModelChange)="emit()">
              <option value="hex">Hex</option>
              <option value="text">Text</option>
              <option value="base64">Base64</option>
            </select>
          </label>
        }
        @if (ivBytes()) {
          <label class="field">
            <span>🎲 IV ({{ ivBytes() }} bytes)</span>
            <select [(ngModel)]="c.iv" (ngModelChange)="emit()">
              <option value="prefix">Random, stored before the ciphertext</option>
              <option value="derived">Derived together with the key</option>
              <option value="fixed">Fixed value</option>
              <option value="zero">All zero bytes</option>
            </select>
          </label>
          @if (c.iv === 'fixed') {
            <label class="field grow">
              <span>🎲 IV value</span>
              <input class="mono" type="text" [(ngModel)]="c.ivValue" (ngModelChange)="emit()" spellcheck="false" />
            </label>
            <label class="field">
              <span>🔤 IV is</span>
              <select [(ngModel)]="c.ivFormat" (ngModelChange)="emit()">
                <option value="hex">Hex</option>
                <option value="text">Text</option>
                <option value="base64">Base64</option>
              </select>
            </label>
          }
        }
        <label class="field">
          <span>🔣 Values written as</span>
          <select [(ngModel)]="c.encoding" (ngModelChange)="emit()">
            <option value="base64">Base64</option>
            <option value="base64url">URL-safe Base64</option>
            <option value="hex">Hex</option>
          </select>
        </label>
      </div>
      <p class="note layout">📦 Each value is: {{ layout() }}</p>
      @if (cipherNote(); as n) {
        <p class="warn">{{ n }}</p>
      }
    }
  `,
  styles: [
    DEV_STYLES,
    `
      :host {
        gap: 10px;
      }
      .gen {
        flex: 0 0 auto !important;
        justify-content: flex-end;
      }
      .layout {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 0.8rem;
      }
    `,
  ],
})
export class SchemeFormComponent {
  readonly config = input.required<SchemeConfig>();
  readonly changed = output<void>();
  readonly presets = PRESETS;
  readonly ciphers = CIPHERS;

  readonly presetNote = () => PRESETS.find((p) => p.id === this.config().preset)?.note ?? '';
  readonly keySizes = () => cipherInfo(this.config().alg).keySizes;
  readonly ivBytes = () => cipherInfo(this.config().alg).ivBytes;
  readonly cipherNote = () => {
    const info = cipherInfo(this.config().alg);
    return info.legacy ? info.note : '';
  };

  /** e.g. "Base64( salt[16] + IV[16] + ciphertext )". */
  readonly layout = () => {
    const c = this.config();
    const parts: string[] = [];
    if (c.salt === 'prefix') parts.push(`salt[${c.saltBytes}]`);
    if (c.salt === 'openssl') parts.push('"Salted__" + salt[8]');
    if (this.ivBytes() && c.iv === 'prefix') parts.push(`IV[${this.ivBytes()}]`);
    parts.push(c.alg === 'aes-gcm' ? 'ciphertext + tag[16]' : 'ciphertext');
    const enc = c.encoding === 'hex' ? 'hex' : c.encoding === 'base64url' ? 'Base64url' : 'Base64';
    return `${enc}( ${parts.join(' + ')} )`;
  };

  applyPreset(id: string): void {
    Object.assign(this.config(), presetConfig(id, this.config().key));
    this.changed.emit();
  }

  algChanged(): void {
    const c = this.config();
    const sizes = this.keySizes();
    if (!sizes.includes(c.bits)) c.bits = sizes[sizes.length - 1];
    this.emit();
  }

  newFernetKey(): void {
    this.config().key = toBase64Url(randomBytes(32)) + '=';
    this.emit(false);
  }

  /** A field changed; a settings field (not the key) turns the preset into "Custom". */
  emit(setting = true): void {
    if (setting) this.config().preset = 'custom';
    this.changed.emit();
  }
}
