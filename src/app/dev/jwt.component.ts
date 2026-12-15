import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { fromBase64, fromUtf8, importPem, toBase64Url, utf8 } from './crypto-lib';
import { DEV_STYLES, copyText, errorText } from './dev-shared';

const ALGS = ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512'] as const;
type JwtAlg = (typeof ALGS)[number];

const CLAIM_NAMES: Record<string, string> = {
  iss: 'Issuer',
  sub: 'Subject',
  aud: 'Audience',
  exp: 'Expires',
  nbf: 'Not before',
  iat: 'Issued at',
  jti: 'Token ID',
  scope: 'Scope',
  azp: 'Authorized party',
  name: 'Name',
  email: 'Email',
  roles: 'Roles',
};
const TIME_CLAIMS = ['exp', 'nbf', 'iat', 'auth_time'];

interface Decoded {
  parts: string[];
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  headerJson: string;
  payloadJson: string;
  claims: { key: string; label: string; value: string; note?: string; bad?: boolean }[];
}

/** JSON Web Tokens: decode and inspect, verify signatures, and create signed tokens. */
@Component({
  selector: 'app-dev-jwt',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="grid2">
      <section class="panel">
        <h3>🔓 Decode &amp; verify a token</h3>
        <textarea class="tall token" [ngModel]="token()" (ngModelChange)="token.set($event.trim()); verifyResult.set(null)" spellcheck="false" placeholder="Paste a JWT (eyJhbGciOi…)"></textarea>
        @if (decoded(); as d) {
          <p class="colored">
            <span class="h">{{ d.parts[0] }}</span>.<span class="p">{{ d.parts[1] }}</span>.<span class="s">{{ d.parts[2] }}</span>
          </p>
        }
        @if (decodeError()) {
          <p class="error">{{ decodeError() }}</p>
        }

        @if (decoded(); as d) {
          <h3>🛡️ Verify signature <small class="note">({{ d.header['alg'] }})</small></h3>
          @if (String(d.header['alg']).startsWith('HS')) {
            <div class="row">
              <label class="field grow">
                <span>🔑 Secret</span>
                <input type="text" [(ngModel)]="verifySecret" autocomplete="off" spellcheck="false" />
              </label>
              <label class="check">
                <input type="checkbox" [(ngModel)]="verifySecretB64" /> Base64 secret
              </label>
            </div>
          } @else if (d.header['alg'] !== 'none') {
            <label class="field">
              <span>🔓 Public key (PEM)</span>
              <textarea [(ngModel)]="verifyKey" spellcheck="false" placeholder="-----BEGIN PUBLIC KEY-----"></textarea>
            </label>
          }
          <div class="bar">
            <button type="button" class="primary" (click)="verify()">✅ Verify signature</button>
          </div>
          @if (verifyResult(); as r) {
            <p [class]="r.ok ? 'ok' : 'bad'">{{ r.text }}</p>
          }
        }
      </section>

      <section class="panel">
        @if (decoded(); as d) {
          <h3>🏷️ Header</h3>
          <pre class="json">{{ d.headerJson }}</pre>
          <h3>📦 Payload</h3>
          <pre class="json">{{ d.payloadJson }}</pre>
          <h3>📜 Claims</h3>
          <table class="kv">
            @for (c of d.claims; track c.key) {
              <tr>
                <td>{{ c.label }} <code>{{ c.key }}</code></td>
                <td class="val">
                  {{ c.value }}
                  @if (c.note) {
                    <br /><span [class]="c.bad ? 'bad' : 'note'">{{ c.note }}</span>
                  }
                </td>
              </tr>
            }
          </table>
          <div class="bar">
            <button type="button" class="secondary" (click)="copy(d.payloadJson)">📋 Copy payload</button>
            <button type="button" class="secondary" (click)="editDecoded(d)">✏️ Edit &amp; re-sign below ↓</button>
          </div>
        } @else {
          <p class="empty">🔓 The decoded header, payload and claims show up here</p>
        }
      </section>
    </div>

    <section class="panel">
      <h3>🪙 Create a token</h3>
      <div class="grid2">
        <div class="col">
          <label class="field">
            <span>🧮 Algorithm</span>
            <select [(ngModel)]="signAlg">
              @for (a of algs; track a) {
                <option [value]="a">{{ a }}</option>
              }
            </select>
          </label>
          <label class="field">
            <span>📦 Payload (JSON)</span>
            <textarea class="tall" [(ngModel)]="signPayload" spellcheck="false"></textarea>
          </label>
          <div class="bar">
            <button type="button" class="secondary" (click)="setClaim('iat', 0)">🕒 + iat now</button>
            <button type="button" class="secondary" (click)="setClaim('exp', 3600)">⏰ + exp 1 hour</button>
            <button type="button" class="secondary" (click)="setClaim('exp', 86400)">📅 + exp 1 day</button>
            <button type="button" class="secondary" (click)="setClaim('jti')">🆔 + jti</button>
          </div>
        </div>
        <div class="col">
          @if (signAlg.startsWith('HS')) {
            <label class="field">
              <span>🔑 Secret <em>at least {{ +signAlg.slice(2) / 8 }} bytes for {{ signAlg }}</em></span>
              <div class="bar">
                <input class="mono grow" type="text" [(ngModel)]="signSecret" autocomplete="off" spellcheck="false" />
                <button type="button" class="secondary" (click)="randomSecret()">🎲 Random</button>
              </div>
            </label>
          } @else {
            <label class="field">
              <span>🔐 Private key (PEM) <em>{{ signAlg.startsWith('ES') ? 'EC ' + curve(signAlg) : 'RSA' }} — make one in the Keys tab</em></span>
              <textarea class="tall" [(ngModel)]="signKey" spellcheck="false" placeholder="-----BEGIN PRIVATE KEY-----"></textarea>
            </label>
          }
          <div class="bar">
            <button type="button" class="primary" (click)="sign()">🪙 Create token</button>
          </div>
          @if (signed()) {
            <textarea readonly class="token" [value]="signed()"></textarea>
            <div class="bar">
              <button type="button" class="secondary" (click)="copy(signed())">📋 Copy token</button>
              <button type="button" class="secondary" (click)="openSigned()">🔍 Decode it ↑</button>
            </div>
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
      .token {
        word-break: break-all;
      }
      .colored {
        margin: 0;
        font: 0.8rem/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        word-break: break-all;
      }
      .colored .h {
        color: #d0312d;
      }
      .colored .p {
        color: #7c3aed;
      }
      .colored .s {
        color: #0e7490;
      }
      pre.json {
        margin: 0;
        padding: 10px;
        border-radius: 8px;
        background: #f8fafc;
        border: 1px solid #e3e6ea;
        font-size: 0.8rem;
        overflow: auto;
        max-height: 320px;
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
export class JwtComponent {
  readonly algs = ALGS;
  readonly String = String;

  readonly token = signal('');
  private readonly state = computed<{ value: Decoded | null; error: string }>(() => {
    const t = this.token();
    if (!t) return { value: null, error: '' };
    try {
      return { value: decode(t), error: '' };
    } catch (e) {
      return { value: null, error: errorText(e) };
    }
  });
  readonly decoded = computed(() => this.state().value);
  readonly decodeError = computed(() => this.state().error);

  verifySecret = '';
  verifySecretB64 = false;
  verifyKey = '';
  readonly verifyResult = signal<{ ok: boolean; text: string } | null>(null);

  signAlg: JwtAlg = 'HS256';
  signSecret = '';
  signKey = '';
  signPayload = JSON.stringify(
    { sub: '1234567890', name: 'Jane Doe', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 },
    null,
    2,
  );
  readonly signed = signal('');
  readonly message = signal<{ ok: boolean; text: string } | null>(null);

  curve(alg: string): string {
    return { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' }[alg] ?? '';
  }

  async verify(): Promise<void> {
    const d = this.decoded();
    if (!d) return;
    const alg = String(d.header['alg']);
    try {
      if (alg === 'none') throw new Error('This token is unsigned (alg "none") — never accept it.');
      if (!(ALGS as readonly string[]).includes(alg)) throw new Error(`Unsupported algorithm "${alg}"`);
      const key = alg.startsWith('HS')
        ? this.verifySecretB64
          ? fromBase64(this.verifySecret)
          : utf8(this.verifySecret)
        : this.verifyKey;
      const ok = await verifyJwt(alg as JwtAlg, d.parts, key);
      this.verifyResult.set(ok ? { ok, text: '✓ Signature verified' } : { ok, text: '✗ Invalid signature' });
    } catch (e) {
      this.verifyResult.set({ ok: false, text: errorText(e) });
    }
  }

  setClaim(name: string, seconds?: number): void {
    try {
      const p = JSON.parse(this.signPayload || '{}');
      p[name] = seconds === undefined ? crypto.randomUUID() : Math.floor(Date.now() / 1000) + seconds;
      this.signPayload = JSON.stringify(p, null, 2);
      this.message.set(null);
    } catch {
      this.message.set({ ok: false, text: 'The payload is not valid JSON.' });
    }
  }

  randomSecret(): void {
    this.signSecret = toBase64Url(crypto.getRandomValues(new Uint8Array(+this.signAlg.slice(2) / 8)));
  }

  editDecoded(d: Decoded): void {
    this.signPayload = d.payloadJson;
    if ((ALGS as readonly string[]).includes(String(d.header['alg']))) this.signAlg = d.header['alg'] as JwtAlg;
  }

  async sign(): Promise<void> {
    try {
      let payload: unknown;
      try {
        payload = JSON.parse(this.signPayload);
      } catch (e) {
        throw new Error('Payload is not valid JSON: ' + errorText(e));
      }
      const header = { alg: this.signAlg, typ: 'JWT' };
      const input = b64uJson(header) + '.' + b64uJson(payload);
      const sig = await signJwt(this.signAlg, input, this.signAlg.startsWith('HS') ? utf8(this.signSecret) : this.signKey);
      this.signed.set(input + '.' + toBase64Url(sig));
      this.message.set({ ok: true, text: 'Token created.' });
    } catch (e) {
      this.message.set({ ok: false, text: errorText(e) });
    }
  }

  openSigned(): void {
    this.token.set(this.signed());
    if (this.signAlg.startsWith('HS')) {
      this.verifySecret = this.signSecret;
      this.verifySecretB64 = false;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async copy(text: string): Promise<void> {
    if (text) this.message.set((await copyText(text)) ? { ok: true, text: 'Copied.' } : { ok: false, text: 'Could not copy.' });
  }
}

function b64uJson(value: unknown): string {
  return toBase64Url(utf8(JSON.stringify(value)));
}

function decode(token: string): Decoded {
  const parts = token.replace(/^Bearer\s+/i, '').split('.');
  if (parts.length === 5) throw new Error('This is an encrypted token (JWE) — it cannot be read without the key.');
  if (parts.length !== 3) throw new Error('A JWT has three parts separated by dots.');
  const part = (s: string, name: string) => {
    try {
      return JSON.parse(fromUtf8(fromBase64(s)));
    } catch {
      throw new Error(`The ${name} is not Base64URL-encoded JSON.`);
    }
  };
  const header = part(parts[0], 'header');
  const payload = part(parts[1], 'payload');
  const now = Date.now() / 1000;
  const claims: Decoded['claims'] = [];
  for (const [key, v] of Object.entries(payload as Record<string, unknown>)) {
    const label = CLAIM_NAMES[key] ?? key;
    if (TIME_CLAIMS.includes(key) && typeof v === 'number') {
      const c: Decoded['claims'][number] = { key, label, value: `${v} — ${new Date(v * 1000).toLocaleString()}` };
      if (key === 'exp') {
        c.note = v < now ? `Expired ${relative(now - v)} ago` : `Valid for ${relative(v - now)}`;
        c.bad = v < now;
      } else if (key === 'nbf' && v > now) {
        c.note = `Not valid for another ${relative(v - now)}`;
        c.bad = true;
      } else {
        c.note = v > now ? `in ${relative(v - now)}` : `${relative(now - v)} ago`;
      }
      claims.push(c);
    } else {
      claims.push({ key, label, value: typeof v === 'string' ? v : JSON.stringify(v) });
    }
  }
  if (header.alg === 'none') claims.unshift({ key: 'alg', label: 'Algorithm', value: 'none', note: 'Unsigned token', bad: true });
  return {
    parts,
    header,
    payload,
    headerJson: JSON.stringify(header, null, 2),
    payloadJson: JSON.stringify(payload, null, 2),
    claims,
  };
}

function relative(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400 * 2) return `${(s / 3600).toFixed(1)} h`;
  return `${Math.round(s / 86400)} days`;
}

function hashOf(alg: JwtAlg): string {
  return 'SHA-' + alg.slice(2);
}

async function jwtKey(alg: JwtAlg, key: Uint8Array | string, use: 'sign' | 'verify'): Promise<{ key: CryptoKey; params: AlgorithmIdentifier | RsaPssParams | EcdsaParams }> {
  const hash = hashOf(alg);
  const kind = use === 'sign' ? 'private' : 'public';
  if (alg.startsWith('HS')) {
    const raw = key as Uint8Array;
    if (!raw.length) throw new Error('Enter the secret');
    const k = await crypto.subtle.importKey('raw', raw.slice().buffer as ArrayBuffer, { name: 'HMAC', hash }, false, [use]);
    return { key: k, params: 'HMAC' };
  }
  if (alg.startsWith('RS')) {
    return { key: await importPem(key as string, kind, { name: 'RSASSA-PKCS1-v1_5', hash }, [use]), params: 'RSASSA-PKCS1-v1_5' };
  }
  if (alg.startsWith('PS')) {
    return { key: await importPem(key as string, kind, { name: 'RSA-PSS', hash }, [use]), params: { name: 'RSA-PSS', saltLength: +alg.slice(2) / 8 } };
  }
  const namedCurve = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' }[alg as 'ES256']!;
  return { key: await importPem(key as string, kind, { name: 'ECDSA', namedCurve }, [use]), params: { name: 'ECDSA', hash } };
}

async function signJwt(alg: JwtAlg, input: string, key: Uint8Array | string): Promise<Uint8Array> {
  const k = await jwtKey(alg, key, 'sign');
  return new Uint8Array(await crypto.subtle.sign(k.params, k.key, utf8(input).slice().buffer as ArrayBuffer));
}

async function verifyJwt(alg: JwtAlg, parts: string[], key: Uint8Array | string): Promise<boolean> {
  const k = await jwtKey(alg, key, 'verify');
  const sig = fromBase64(parts[2]);
  const data = utf8(parts[0] + '.' + parts[1]);
  return crypto.subtle.verify(k.params, k.key, sig.slice().buffer as ArrayBuffer, data.slice().buffer as ArrayBuffer);
}
