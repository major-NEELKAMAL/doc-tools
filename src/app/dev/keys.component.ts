import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  KeyPairType,
  fromHex,
  fromPem,
  generateKeyPair,
  pbkdf2,
  randomBytes,
  toBase64,
  toBase64Url,
  toHex,
  utf8,
} from './crypto-lib';
import { DEV_STYLES, copyText, errorText, readTextFile } from './dev-shared';

type KeyFormat = 'hex' | 'base64' | 'base64url';

const SECRET_TYPES = [
  { id: 'aes128', label: 'AES-128 key', bytes: 16 },
  { id: 'aes192', label: 'AES-192 key', bytes: 24 },
  { id: 'aes256', label: 'AES-256 key', bytes: 32 },
  { id: 'des', label: 'DES key', bytes: 8 },
  { id: '3des', label: 'Triple DES key', bytes: 24 },
  { id: 'iv16', label: 'AES-CBC / CTR IV (16 bytes)', bytes: 16 },
  { id: 'iv12', label: 'AES-GCM nonce (12 bytes)', bytes: 12 },
  { id: 'hs256', label: 'HMAC / JWT HS256 secret', bytes: 32 },
  { id: 'hs512', label: 'HMAC / JWT HS512 secret', bytes: 64 },
  { id: 'salt', label: 'Salt (16 bytes)', bytes: 16 },
  { id: 'custom', label: 'Custom length…', bytes: 0 },
];

interface KeyDetails {
  kind: string;
  rows: [string, string][];
  jwk: string;
}

/** Random secrets, RSA / EC key pairs, PEM key inspection and PBKDF2 key derivation. */
@Component({
  selector: 'app-dev-keys',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="grid2">
      <section class="panel">
        <h3>🎲 Secret key / IV generator</h3>
        <p class="note">Cryptographically random bytes from your browser (<code>crypto.getRandomValues</code>).</p>
        <div class="row">
          <label class="field grow">
            <span>🗂️ Type</span>
            <select [(ngModel)]="secretType" (ngModelChange)="genSecret()">
              @for (t of secretTypes; track t.id) {
                <option [value]="t.id">{{ t.label }}</option>
              }
            </select>
          </label>
          @if (secretType === 'custom') {
            <label class="field">
              <span>🔢 Bytes</span>
              <input type="number" min="1" max="1024" [(ngModel)]="customBytes" (ngModelChange)="genSecret()" />
            </label>
          }
          <label class="field">
            <span>🔤 Format</span>
            <select [(ngModel)]="secretFormat" (ngModelChange)="showSecret()">
              <option value="hex">Hex</option>
              <option value="base64">Base64</option>
              <option value="base64url">Base64URL</option>
            </select>
          </label>
        </div>
        <textarea readonly [value]="secretText()"></textarea>
        <div class="bar">
          <button type="button" class="primary" (click)="genSecret()">🎲 Generate</button>
          <button type="button" class="secondary" (click)="copy(secretText())">📋 Copy</button>
          <span class="note">{{ secret().length }} bytes = {{ secret().length * 8 }} bits</span>
        </div>
      </section>

      <section class="panel">
        <h3>🧪 Derive a key from a password (PBKDF2)</h3>
        <label class="field">
          <span>🔒 Password</span>
          <input type="text" [(ngModel)]="kdfPassword" autocomplete="off" spellcheck="false" />
        </label>
        <label class="field">
          <span>🧂 Salt (hex)</span>
          <div class="bar">
            <input class="mono grow" type="text" [(ngModel)]="kdfSalt" spellcheck="false" />
            <button type="button" class="secondary" (click)="kdfSalt = hex(randomBytes(16))">🎲 Random</button>
          </div>
        </label>
        <div class="row">
          <label class="field grow">
            <span>🔁 Iterations</span>
            <input type="number" min="1" [(ngModel)]="kdfIterations" />
          </label>
          <label class="field">
            <span>#️⃣ Hash</span>
            <select [(ngModel)]="kdfHash">
              <option value="SHA-256">SHA-256</option>
              <option value="SHA-512">SHA-512</option>
              <option value="SHA-1">SHA-1</option>
            </select>
          </label>
          <label class="field">
            <span>📏 Key bytes</span>
            <input type="number" min="1" max="512" [(ngModel)]="kdfLength" />
          </label>
        </div>
        <div class="bar">
          <button type="button" class="primary" (click)="derive()">⚙️ Derive key</button>
          @if (kdfOut()) {
            <button type="button" class="secondary" (click)="copy(kdfOut())">📋 Copy</button>
          }
        </div>
        @if (kdfOut()) {
          <code>{{ kdfOut() }}</code>
        }
      </section>
    </div>

    <section class="panel">
      <h3>🗝️ Public / private key pair</h3>
      <p class="note">
        RSA keys work for RSA-OAEP encryption and RS256 / PS256 JWTs; EC keys for ES256 / ES384 / ES512 JWTs. Keys are made
        in your browser and never leave it.
      </p>
      <div class="bar">
        <select class="mono" [(ngModel)]="pairType">
          <option value="RSA-2048">RSA 2048-bit</option>
          <option value="RSA-3072">RSA 3072-bit</option>
          <option value="RSA-4096">RSA 4096-bit (slow)</option>
          <option value="EC-P256">EC P-256 (ES256)</option>
          <option value="EC-P384">EC P-384 (ES384)</option>
          <option value="EC-P521">EC P-521 (ES512)</option>
        </select>
        <button type="button" class="primary" [disabled]="busy()" (click)="genPair()">
          {{ busy() ? '⏳ Generating…' : '🔑 Generate key pair' }}
        </button>
      </div>
      @if (pair(); as p) {
        <div class="grid2">
          <label class="field">
            <span>🔓 Public key (share this)</span>
            <textarea class="tall" readonly [value]="p.publicPem"></textarea>
            <div class="bar">
              <button type="button" class="secondary" (click)="copy(p.publicPem)">📋 Copy</button>
              <button type="button" class="secondary" (click)="save(p.publicPem, 'public.pem')">⬇️ Download</button>
            </div>
          </label>
          <label class="field">
            <span>🔐 Private key (keep secret)</span>
            <textarea class="tall" readonly [value]="p.privatePem"></textarea>
            <div class="bar">
              <button type="button" class="secondary" (click)="copy(p.privatePem)">📋 Copy</button>
              <button type="button" class="secondary" (click)="save(p.privatePem, 'private.pem')">⬇️ Download</button>
            </div>
          </label>
        </div>
      }
    </section>

    <section class="panel">
      <h3>🔍 Inspect a key</h3>
      <p class="note">Paste a PEM public key (<code>BEGIN PUBLIC KEY</code>) or private key (<code>BEGIN PRIVATE KEY</code>) to see its type, size, fingerprint and JWK.</p>
      <textarea [(ngModel)]="inspectPem" spellcheck="false" placeholder="-----BEGIN PUBLIC KEY-----"></textarea>
      <div class="bar">
        <button type="button" class="primary" (click)="inspect()">🔍 Show key details</button>
        <label class="secondary upload">
          📂 Open .pem file
          <input type="file" accept=".pem,.key,.pub,.txt" (change)="openPem($event)" hidden />
        </label>
      </div>
      @if (details(); as d) {
        <table class="kv">
          <tr><td>Type</td><td>{{ d.kind }}</td></tr>
          @for (r of d.rows; track r[0]) {
            <tr><td>{{ r[0] }}</td><td class="val">{{ r[1] }}</td></tr>
          }
        </table>
        <label class="field">
          <span>🧾 JWK</span>
          <textarea readonly [value]="d.jwk"></textarea>
        </label>
      }
    </section>

    @if (message(); as m) {
      <p [class]="m.ok ? 'ok' : 'error'">{{ m.text }}</p>
    }
  `,
  styles: [
    DEV_STYLES,
    `
      .bar input,
      .bar select {
        min-width: 0;
      }
      .upload {
        padding: 8px 14px;
      }
    `,
  ],
})
export class KeysComponent {
  readonly secretTypes = SECRET_TYPES;
  readonly randomBytes = randomBytes;
  readonly hex = toHex;

  secretType = 'aes256';
  customBytes = 32;
  secretFormat: KeyFormat = 'hex';
  readonly secret = signal(randomBytes(32));
  readonly secretText = signal('');

  kdfPassword = '';
  kdfSalt = toHex(randomBytes(16));
  kdfIterations = 600000;
  kdfHash: 'SHA-1' | 'SHA-256' | 'SHA-512' = 'SHA-256';
  kdfLength = 32;
  readonly kdfOut = signal('');

  pairType: KeyPairType = 'RSA-2048';
  readonly pair = signal<{ publicPem: string; privatePem: string } | null>(null);

  inspectPem = '';
  readonly details = signal<KeyDetails | null>(null);

  readonly busy = signal(false);
  readonly message = signal<{ ok: boolean; text: string } | null>(null);

  constructor() {
    this.showSecret();
  }

  genSecret(): void {
    const t = SECRET_TYPES.find((s) => s.id === this.secretType)!;
    const n = t.bytes || Math.min(1024, Math.max(1, Math.floor(this.customBytes || 1)));
    this.secret.set(randomBytes(n));
    this.showSecret();
  }

  showSecret(): void {
    const b = this.secret();
    this.secretText.set(this.secretFormat === 'hex' ? toHex(b) : this.secretFormat === 'base64' ? toBase64(b) : toBase64Url(b));
  }

  async derive(): Promise<void> {
    try {
      const out = await pbkdf2(utf8(this.kdfPassword), fromHex(this.kdfSalt), this.kdfIterations, this.kdfLength, this.kdfHash);
      this.kdfOut.set(toHex(out));
      this.message.set(null);
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  async genPair(): Promise<void> {
    this.busy.set(true);
    try {
      this.pair.set(await generateKeyPair(this.pairType));
      this.message.set({ ok: true, text: 'Key pair generated.' });
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    } finally {
      this.busy.set(false);
    }
  }

  async openPem(event: Event): Promise<void> {
    const text = await readTextFile(event);
    if (text !== null) {
      this.inspectPem = text;
      await this.inspect();
    }
  }

  async inspect(): Promise<void> {
    try {
      this.details.set(await inspectKey(this.inspectPem));
      this.message.set(null);
    } catch (e) {
      this.details.set(null);
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }

  save(text: string, name: string): void {
    const url = URL.createObjectURL(new Blob([text + '\n'], { type: 'application/x-pem-file' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Works out what a PEM key is by trying the algorithms Web Crypto knows. */
async function inspectKey(pem: string): Promise<KeyDetails> {
  const { label, der } = fromPem(pem);
  const format = label === 'PUBLIC KEY' ? 'spki' : label === 'PRIVATE KEY' ? 'pkcs8' : null;
  if (!format) throw new Error(`"${label}" keys are not supported — paste a "PUBLIC KEY" or "PRIVATE KEY" PEM`);
  const attempts: (RsaHashedImportParams | EcKeyImportParams)[] = [
    { name: 'RSA-PSS', hash: 'SHA-256' },
    { name: 'ECDSA', namedCurve: 'P-256' },
    { name: 'ECDSA', namedCurve: 'P-384' },
    { name: 'ECDSA', namedCurve: 'P-521' },
  ];
  const buf = der.slice().buffer as ArrayBuffer;
  for (const alg of attempts) {
    let key: CryptoKey;
    try {
      key = await crypto.subtle.importKey(format, buf, alg, true, format === 'spki' ? ['verify'] : ['sign']);
    } catch {
      continue;
    }
    const jwk = await crypto.subtle.exportKey('jwk', key);
    delete jwk.key_ops;
    delete jwk.ext;
    delete jwk.alg;
    const fingerprint = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).replace(/(..)(?!$)/g, '$1:');
    const rows: [string, string][] = [['Contains', format === 'spki' ? 'Public key' : 'Private key (keep secret)']];
    let kind: string;
    if (alg.name === 'RSA-PSS') {
      const bits = (key.algorithm as RsaHashedKeyAlgorithm).modulusLength;
      kind = `RSA ${bits}-bit`;
      rows.push(['Exponent', String(parseInt(toHex(fromB64u(jwk.e!)), 16))]);
      rows.push(['Usable for', 'RSA-OAEP encryption, RS256 / PS256 signatures']);
      if (bits < 2048) rows.push(['Warning', 'Keys under 2048 bits are considered weak']);
    } else {
      const curve = (alg as EcKeyImportParams).namedCurve;
      kind = `EC ${curve}`;
      rows.push(['Usable for', `ES${curve === 'P-521' ? 512 : curve.slice(2)} signatures`]);
    }
    rows.push(['DER size', `${der.length} bytes`]);
    rows.push(['SHA-256 fingerprint', fingerprint]);
    return { kind, rows, jwk: JSON.stringify(jwk, null, 2) };
  }
  throw new Error('Could not read this key — it is not an RSA or EC (P-256/384/521) key, or the PEM is damaged');
}

function fromB64u(s: string): Uint8Array {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );
}
