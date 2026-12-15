import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ByteFormat,
  CIPHERS,
  CipherAlg,
  cipherInfo,
  decryptPassphrase,
  decryptRaw,
  encryptPassphrase,
  encryptRaw,
  formatBytes,
  fromHex,
  fromUtf8,
  generateKeyPair,
  parseBytes,
  randomBytes,
  rsaDecrypt,
  rsaEncrypt,
  toHex,
  utf8,
} from './crypto-lib';
import { DEV_STYLES, copyText, errorText } from './dev-shared';

type Alg = CipherAlg | 'rsa-oaep';
type KeySource = 'passphrase' | 'raw';

/** Text encryption and decryption with AES, DES, Triple DES or RSA. */
@Component({
  selector: 'app-dev-cipher',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="panel">
      <div class="row wrap">
        <label class="field grow">
          <span>🧮 Algorithm</span>
          <select [ngModel]="alg()" (ngModelChange)="setAlg($event)">
            <optgroup label="Symmetric (one shared key)">
              @for (c of ciphers; track c.id) {
                <option [value]="c.id">{{ c.label }}{{ c.legacy ? ' (legacy)' : '' }}</option>
              }
            </optgroup>
            <optgroup label="Asymmetric (public / private key)">
              <option value="rsa-oaep">RSA-OAEP (SHA-256)</option>
            </optgroup>
          </select>
        </label>
        @if (info(); as c) {
          @if (c.keySizes.length > 1) {
            <label class="field">
              <span>📏 Key size</span>
              <select [ngModel]="bits()" (ngModelChange)="bits.set(+$event)">
                @for (b of c.keySizes; track b) {
                  <option [value]="b">{{ b }}-bit</option>
                }
              </select>
            </label>
          }
          <label class="field">
            <span>🔑 Key from</span>
            <select [ngModel]="source()" (ngModelChange)="source.set($event)">
              <option value="passphrase">Passphrase</option>
              <option value="raw">Key + IV (hex)</option>
            </select>
          </label>
        }
        <label class="field">
          <span>🔤 Ciphertext as</span>
          <select [(ngModel)]="format">
            <option value="base64">Base64</option>
            <option value="hex">Hex</option>
          </select>
        </label>
      </div>

      @if (info(); as c) {
        <p [class]="c.legacy ? 'warn' : 'note'">{{ c.note }}</p>
        @if (source() === 'passphrase') {
          <div class="row wrap">
            <label class="field grow">
              <span>🔑 Passphrase</span>
              <input type="text" [(ngModel)]="passphrase" autocomplete="off" spellcheck="false" />
            </label>
            <label class="field">
              <span>🔁 PBKDF2 iterations</span>
              <input type="number" min="1" [(ngModel)]="iterations" />
            </label>
          </div>
          @if (c.openssl) {
            <p class="note">
              🐚 OpenSSL compatible:
              <code>openssl enc -{{ c.openssl(bits()) }} -pbkdf2 -iter {{ iterations }} -md sha256 {{ format === 'base64' ? '-a -A' : '' }}</code>
              (add <code>-d</code> to decrypt).
            </p>
          } @else {
            <p class="note">Format: "Salted__" + 8-byte salt + ciphertext + 16-byte tag; key and IV from PBKDF2-SHA256.</p>
          }
        } @else {
          <label class="field">
            <span>🗝️ Key (hex, {{ bits() / 8 }} bytes)</span>
            <div class="bar">
              <input class="mono grow" type="text" [(ngModel)]="keyHex" spellcheck="false" />
              <button type="button" class="secondary" (click)="newKey()">🎲 Generate</button>
            </div>
          </label>
          @if (c.ivBytes) {
            <label class="field">
              <span>🎲 IV / nonce (hex, {{ c.ivBytes }} bytes) <em>new random one per message</em></span>
              <div class="bar">
                <input class="mono grow" type="text" [(ngModel)]="ivHex" spellcheck="false" />
                <button type="button" class="secondary" (click)="newIv()">🎲 Generate</button>
              </div>
            </label>
            <label class="check">
              <input type="checkbox" [(ngModel)]="ivPrefix" />
              The IV is stored at the start of the ciphertext (common practice)
            </label>
          }
        }
      } @else {
        <p class="note">
          Encrypt with the <strong>public key</strong>, decrypt with the <strong>private key</strong>. RSA can only encrypt short
          messages (about 190 bytes with a 2048-bit key) — use it to send an AES key.
        </p>
        <div class="grid2">
          <label class="field">
            <span>🔓 Public key (PEM) — to encrypt</span>
            <textarea [(ngModel)]="publicPem" spellcheck="false" placeholder="-----BEGIN PUBLIC KEY-----"></textarea>
          </label>
          <label class="field">
            <span>🔐 Private key (PEM) — to decrypt</span>
            <textarea [(ngModel)]="privatePem" spellcheck="false" placeholder="-----BEGIN PRIVATE KEY-----"></textarea>
          </label>
        </div>
        <div class="bar">
          <button type="button" class="secondary" [disabled]="busy()" (click)="newRsa()">🔑 Generate a 2048-bit key pair</button>
        </div>
      }
    </section>

    <div class="grid2">
      <section class="panel">
        <h3>📝 Plain text</h3>
        <textarea class="tall" [(ngModel)]="plain" spellcheck="false" placeholder="Text to encrypt…"></textarea>
        <div class="bar">
          <button type="button" class="primary" [disabled]="busy()" (click)="encrypt()">🔒 Encrypt →</button>
          <button type="button" class="secondary" (click)="copy(plain)">📋 Copy</button>
        </div>
      </section>
      <section class="panel">
        <h3>🔒 Encrypted ({{ format === 'hex' ? 'hex' : 'Base64' }})</h3>
        <textarea class="tall" [(ngModel)]="cipher" spellcheck="false" placeholder="Ciphertext to decrypt…"></textarea>
        <div class="bar">
          <button type="button" class="primary" [disabled]="busy()" (click)="decrypt()">← 🔓 Decrypt</button>
          <button type="button" class="secondary" (click)="copy(cipher)">📋 Copy</button>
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
      .row.wrap {
        flex-wrap: wrap;
      }
      .row .field:not(.grow) {
        min-width: 140px;
      }
      .bar input {
        min-width: 0;
      }
    `,
  ],
})
export class CipherComponent {
  readonly ciphers = CIPHERS;
  readonly alg = signal<Alg>('aes-gcm');
  readonly bits = signal(256);
  readonly source = signal<KeySource>('passphrase');
  readonly info = computed(() => {
    const a = this.alg();
    return a === 'rsa-oaep' ? null : cipherInfo(a);
  });
  readonly busy = signal(false);
  readonly message = signal<{ ok: boolean; text: string } | null>(null);

  format: ByteFormat = 'base64';
  passphrase = '';
  iterations = 10000;
  keyHex = '';
  ivHex = '';
  ivPrefix = true;
  publicPem = '';
  privatePem = '';
  plain = '';
  cipher = '';

  setAlg(alg: Alg): void {
    this.alg.set(alg);
    const info = this.info();
    if (info && !info.keySizes.includes(this.bits())) this.bits.set(info.keySizes[info.keySizes.length - 1]);
    this.message.set(null);
  }

  newKey(): void {
    this.keyHex = toHex(randomBytes(this.bits() / 8));
    this.newIv();
  }

  newIv(): void {
    const n = this.info()?.ivBytes ?? 0;
    this.ivHex = n ? toHex(randomBytes(n)) : '';
  }

  async newRsa(): Promise<void> {
    await this.work(async () => {
      const pair = await generateKeyPair('RSA-2048');
      this.publicPem = pair.publicPem;
      this.privatePem = pair.privatePem;
      return 'New key pair made. Keep the private key secret.';
    });
  }

  encrypt(): Promise<void> {
    return this.work(async () => {
      const data = utf8(this.plain);
      const info = this.info();
      if (!info) {
        this.cipher = formatBytes(await rsaEncrypt(this.publicPem, data), this.format);
      } else if (this.source() === 'passphrase') {
        if (!this.passphrase) throw new Error('Enter a passphrase');
        this.cipher = formatBytes(
          await encryptPassphrase(info.id, this.bits(), this.passphrase, this.iterations, data),
          this.format,
        );
      } else {
        // A fresh IV for every message when the IV travels with it.
        if (info.ivBytes && (this.ivPrefix || !this.ivHex.trim())) this.newIv();
        const iv = fromHex(this.ivHex);
        const out = await encryptRaw(info.id, { key: fromHex(this.keyHex), iv }, data);
        this.cipher = formatBytes(this.ivPrefix && info.ivBytes ? join(iv, out) : out, this.format);
      }
      return 'Encrypted.';
    });
  }

  decrypt(): Promise<void> {
    return this.work(async () => {
      let data: Uint8Array;
      try {
        data = parseBytes(this.cipher.trim(), this.format);
      } catch {
        throw new Error(`The ciphertext is not valid ${this.format === 'hex' ? 'hex' : 'Base64'}`);
      }
      const info = this.info();
      let out: Uint8Array;
      if (!info) {
        out = await rsaDecrypt(this.privatePem, data);
      } else if (this.source() === 'passphrase') {
        out = await decryptPassphrase(info.id, this.bits(), this.passphrase, this.iterations, data);
      } else {
        let iv = info.ivBytes ? fromHex(this.ivHex) : new Uint8Array();
        if (this.ivPrefix && info.ivBytes) {
          iv = data.slice(0, info.ivBytes);
          data = data.slice(info.ivBytes);
          this.ivHex = toHex(iv);
        }
        out = await decryptRaw(info.id, { key: fromHex(this.keyHex), iv }, data);
      }
      try {
        this.plain = fromUtf8(out);
      } catch {
        this.plain = toHex(out);
        return 'Decrypted, but the result is not text — shown as hex. Check the key if you expected text.';
      }
      return 'Decrypted.';
    });
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }

  private async work(op: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    try {
      this.message.set({ ok: true, text: await op() });
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    } finally {
      this.busy.set(false);
    }
  }
}

function join(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}
