import { Component, signal } from '@angular/core';
import { CipherComponent } from './cipher.component';
import { EncodeComponent } from './encode.component';
import { GenerateComponent } from './generate.component';
import { HashComponent } from './hash.component';
import { JsonComponent } from './json.component';
import { JwtComponent } from './jwt.component';
import { KeysComponent } from './keys.component';

type Section = 'cipher' | 'keys' | 'hash' | 'jwt' | 'json' | 'encode' | 'generate';

/**
 * Developer and security tools: encryption, keys, hashing, JWT, JSON,
 * encoding and generators. Everything runs in the browser; nothing typed here
 * is uploaded.
 */
@Component({
  selector: 'app-dev-tools',
  standalone: true,
  imports: [CipherComponent, EncodeComponent, GenerateComponent, HashComponent, JsonComponent, JwtComponent, KeysComponent],
  template: `
    <nav class="tabs sections">
      @for (s of sections; track s.id) {
        <button type="button" [class.active]="section() === s.id" (click)="section.set(s.id)">{{ s.label }}</button>
      }
    </nav>
    <p class="private">🔒 Runs entirely in your browser. Text, keys and files you use here are never uploaded or stored.</p>

    <!-- Every section stays mounted, so switching keeps what was typed. -->
    <app-dev-cipher [hidden]="section() !== 'cipher'" />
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
    .sections {
      flex-wrap: wrap;
    }
    .sections button {
      flex: 1 1 auto;
      white-space: nowrap;
    }
    .private {
      margin: 0;
      font-size: 0.85rem;
      color: #067647;
    }
    [hidden] {
      display: none !important;
    }
  `,
})
export class DevToolsComponent {
  readonly sections: { id: Section; label: string }[] = [
    { id: 'cipher', label: '🔒 Encrypt / Decrypt' },
    { id: 'keys', label: '🔑 Keys' },
    { id: 'hash', label: '#️⃣ Hash' },
    { id: 'jwt', label: '🪙 JWT' },
    { id: 'json', label: '🧾 JSON' },
    { id: 'encode', label: '🔣 Encode / Decode' },
    { id: 'generate', label: '🎲 Password · UUID · Time' },
  ];
  readonly section = signal<Section>('cipher');

  /** Opens a section from outside (e.g. a landing card). */
  open(section: Section): void {
    this.section.set(section);
  }
}
