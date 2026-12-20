import { Component, computed, signal } from '@angular/core';
import { CipherComponent } from './cipher.component';
import { EncodeComponent } from './encode.component';
import { GenerateComponent } from './generate.component';
import { HashComponent } from './hash.component';
import { JsonComponent } from './json.component';
import { JwtComponent } from './jwt.component';
import { KeysComponent } from './keys.component';
import { SecretsComponent } from './secrets.component';

type Section = 'cipher' | 'secrets' | 'keys' | 'hash' | 'jwt' | 'json' | 'encode' | 'generate';

/**
 * Developer and security tools: encryption, keys, hashing, JWT, JSON,
 * encoding and generators. Everything runs in the browser; nothing typed here
 * is uploaded.
 */
@Component({
  selector: 'app-dev-tools',
  standalone: true,
  imports: [CipherComponent, EncodeComponent, GenerateComponent, HashComponent, JsonComponent, JwtComponent, KeysComponent, SecretsComponent],
  template: `
    <!-- One dropdown picks the tool, on phones and computers alike. -->
    <div class="picker">
      <label for="dev-section">🧰 Choose a tool</label>
      <div class="select-wrap">
        <select id="dev-section" (change)="pick($event)">
          @for (s of sections; track s.id) {
            <option [value]="s.id" [selected]="section() === s.id">{{ s.label }}</option>
          }
        </select>
      </div>
      <p class="about">{{ current().about }}</p>
      <p class="private">🔒 Runs entirely in your browser. Nothing you type or open here is uploaded or stored.</p>
    </div>

    <!-- Every section stays mounted, so switching keeps what was typed. -->
    <app-dev-cipher [hidden]="section() !== 'cipher'" />
    <app-dev-secrets [hidden]="section() !== 'secrets'" />
    <app-dev-keys [hidden]="section() !== 'keys'" />
    <app-dev-hash [hidden]="section() !== 'hash'" />
    <app-dev-jwt [hidden]="section() !== 'jwt'" />
    <app-dev-json [hidden]="section() !== 'json'" />
    <app-dev-encode [hidden]="section() !== 'encode'" />
    <app-dev-generate [hidden]="section() !== 'generate'" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .picker {
      display: grid;
      grid-template-columns: auto minmax(0, 420px) minmax(0, 1fr);
      align-items: center;
      gap: 8px 14px;
      padding: 14px 16px;
      border: 1px solid #e3e6ea;
      border-radius: 12px;
      background: #fff;
    }
    .picker label {
      font-weight: 700;
      color: #374151;
      white-space: nowrap;
    }
    .select-wrap {
      position: relative;
    }
    /* Custom arrow, since the native one is hidden. */
    .select-wrap::after {
      content: '';
      position: absolute;
      top: 50%;
      right: 16px;
      width: 8px;
      height: 8px;
      border-right: 2px solid #fff;
      border-bottom: 2px solid #fff;
      transform: translateY(-70%) rotate(45deg);
      pointer-events: none;
    }
    .picker select {
      width: 100%;
      padding: 11px 44px 11px 14px;
      border: 0;
      border-radius: 10px;
      background: var(--brand-gradient);
      color: #fff;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
      appearance: none;
      box-shadow: 0 4px 14px rgb(124 58 237 / 25%);
      transition: filter 0.15s, box-shadow 0.15s;
    }
    .picker select:hover {
      filter: brightness(1.08);
      box-shadow: 0 6px 18px rgb(124 58 237 / 35%);
    }
    .picker select:focus-visible {
      outline: 3px solid #c4b5fd;
      outline-offset: 2px;
    }
    /* The open list uses the system colours, so keep the options readable. */
    .picker option {
      color: #1f2937;
      background: #fff;
    }
    .about {
      margin: 0;
      font-size: 0.85rem;
      color: #5b6470;
    }
    /* Narrower screens: label, dropdown and description stack, full width. */
    @media (max-width: 900px) {
      .picker {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .private {
      grid-column: 1 / -1;
      margin: 0;
      padding-top: 10px;
      border-top: 1px solid #eef0f2;
      font-size: 0.85rem;
      color: #067647;
    }
    [hidden] {
      display: none !important;
    }
  `,
})
export class DevToolsComponent {
  readonly sections: { id: Section; label: string; about: string }[] = [
    { id: 'cipher', label: '🔒 Encrypt / Decrypt', about: 'Encrypt and decrypt text with AES, DES, Triple DES or RSA.' },
    {
      id: 'secrets',
      label: '🗝️ Encrypted file — decrypt & re-key',
      about: 'Find the encrypted values in a config or source file, decrypt them, compare line by line, and encrypt them again with a new key.',
    },
    { id: 'keys', label: '🔑 Keys', about: 'Generate secret keys and key pairs, derive a key from a password, and inspect PEM keys.' },
    { id: 'hash', label: '#️⃣ Hash', about: 'MD5, SHA and HMAC hashes of text or files, and bcrypt.' },
    { id: 'jwt', label: '🪙 JWT', about: 'Decode, verify and create JSON Web Tokens.' },
    { id: 'json', label: '🧾 JSON', about: 'Format, check, minify and explore JSON, and convert it to and from CSV.' },
    { id: 'encode', label: '🔣 Encode / Decode', about: 'Base64, URL, HTML, hex, Unicode and binary encoding.' },
    { id: 'generate', label: '🎲 Password · UUID · Time', about: 'Generate passwords and UUIDs, and convert Unix timestamps.' },
  ];
  readonly section = signal<Section>('cipher');
  readonly current = computed(() => this.sections.find((s) => s.id === this.section())!);

  pick(event: Event): void {
    this.section.set((event.target as HTMLSelectElement).value as Section);
  }

  /** Opens a section from outside (e.g. a landing card). */
  open(section: Section): void {
    this.section.set(section);
  }
}
