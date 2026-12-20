import {
  CipherAlg,
  cipherInfo,
  decryptRaw,
  encryptRaw,
  fromBase64,
  fromHex,
  fromUtf8,
  hash,
  hmac,
  pbkdf2,
  randomBytes,
  toBase64,
  toBase64Url,
  toHex,
  utf8,
} from './crypto-lib';

/*
 * Finds encrypted values in a text file (ENC(…), {cipher}…, custom markers or
 * bare Base64), and encrypts / decrypts single values with settings that
 * describe how some other program (Java, Python, OpenSSL, …) did it:
 * algorithm, key, key hashing / derivation, salt, IV and text encoding.
 */

// ---------- Settings ----------

export type KeyFormat = 'text' | 'hex' | 'base64';
/** How the key bytes are turned into the cipher key ("hashing"). */
export type Kdf = 'none' | 'sha256' | 'sha1' | 'md5' | 'sha512' | 'pbkdf2' | 'pbkdf1-md5' | 'evp-md5';
export type PbkdfHash = 'SHA-1' | 'SHA-256' | 'SHA-512';
/** Where the salt comes from: none, random bytes at the start, OpenSSL "Salted__" header, or a fixed value. */
export type SaltMode = 'none' | 'prefix' | 'openssl' | 'fixed';
/** Where the IV comes from: stored before the ciphertext, derived with the key, fixed, or all zero bytes. */
export type IvMode = 'prefix' | 'derived' | 'fixed' | 'zero';
export type TextEncoding = 'base64' | 'base64url' | 'hex';

export interface SchemeConfig {
  preset: string;
  /** 'fernet' is Python's cryptography.fernet; everything else uses the fields below. */
  kind: 'cipher' | 'fernet';
  alg: CipherAlg;
  bits: number;
  key: string;
  keyFormat: KeyFormat;
  kdf: Kdf;
  pbkdfHash: PbkdfHash;
  iterations: number;
  salt: SaltMode;
  saltBytes: number;
  saltValue: string;
  saltFormat: KeyFormat;
  iv: IvMode;
  ivValue: string;
  ivFormat: KeyFormat;
  encoding: TextEncoding;
}

const BASE: Omit<SchemeConfig, 'preset'> = {
  kind: 'cipher',
  alg: 'aes-cbc',
  bits: 256,
  key: '',
  keyFormat: 'text',
  kdf: 'none',
  pbkdfHash: 'SHA-256',
  iterations: 1000,
  salt: 'none',
  saltBytes: 16,
  saltValue: '',
  saltFormat: 'hex',
  iv: 'prefix',
  ivValue: '',
  ivFormat: 'hex',
  encoding: 'base64',
};

export interface Preset {
  id: string;
  label: string;
  /** Marker the values usually carry in files. */
  marker?: string;
  note: string;
  config: Partial<SchemeConfig>;
}

export const PRESETS: Preset[] = [
  {
    id: 'jasypt-des',
    label: 'Jasypt PBEWithMD5AndDES (jasypt 1.x / jasypt-spring-boot 2.x default)',
    marker: 'ENC(…)',
    note: 'DES-CBC; key and IV from MD5 of password + salt, 1000 times; 8-byte random salt stored first; Base64.',
    config: { alg: 'des-cbc', bits: 64, kdf: 'pbkdf1-md5', iterations: 1000, salt: 'prefix', saltBytes: 8, iv: 'derived' },
  },
  {
    id: 'jasypt-aes',
    label: 'Jasypt PBEWITHHMACSHA512ANDAES_256 (jasypt-spring-boot 3.x default)',
    marker: 'ENC(…)',
    note: 'AES-256-CBC; key from PBKDF2-HMAC-SHA512, 1000 iterations; Base64 of 16-byte salt + 16-byte IV + ciphertext.',
    config: { alg: 'aes-cbc', bits: 256, kdf: 'pbkdf2', pbkdfHash: 'SHA-512', iterations: 1000, salt: 'prefix', saltBytes: 16, iv: 'prefix' },
  },
  {
    id: 'spring-cloud',
    label: 'Spring Cloud Config {cipher} (symmetric key)',
    marker: '{cipher}…',
    note: 'AES-256-CBC; key from PBKDF2-HMAC-SHA1, 1024 iterations, salt "deadbeef" (hex) unless encrypt.salt is set; hex of IV + ciphertext.',
    config: {
      alg: 'aes-cbc',
      bits: 256,
      kdf: 'pbkdf2',
      pbkdfHash: 'SHA-1',
      iterations: 1024,
      salt: 'fixed',
      saltValue: 'deadbeef',
      saltFormat: 'hex',
      iv: 'prefix',
      encoding: 'hex',
    },
  },
  {
    id: 'openssl-pbkdf2',
    label: 'OpenSSL enc -aes-256-cbc -pbkdf2 -a',
    note: 'Base64 of "Salted__" + 8-byte salt + ciphertext; key and IV from PBKDF2-HMAC-SHA256 (default 10000 iterations).',
    config: { alg: 'aes-cbc', bits: 256, kdf: 'pbkdf2', pbkdfHash: 'SHA-256', iterations: 10000, salt: 'openssl', saltBytes: 8, iv: 'derived' },
  },
  {
    id: 'openssl-md5',
    label: 'OpenSSL enc without -pbkdf2 / CryptoJS.AES.encrypt(text, passphrase)',
    note: 'Base64 of "Salted__" + 8-byte salt + ciphertext; key and IV from EVP_BytesToKey with MD5 (1 iteration). Starts with U2FsdGVkX1.',
    config: { alg: 'aes-cbc', bits: 256, kdf: 'evp-md5', iterations: 1, salt: 'openssl', saltBytes: 8, iv: 'derived' },
  },
  {
    id: 'aes-ecb-text',
    label: 'AES/ECB/PKCS5Padding with a text key (common Java code)',
    note: 'The key text\'s bytes are the AES key (16, 24 or 32 characters). No IV. Base64.',
    config: { alg: 'aes-ecb', bits: 128, kdf: 'none', keyFormat: 'text' },
  },
  {
    id: 'aes-cbc-iv',
    label: 'AES/CBC/PKCS5Padding, random IV stored before the ciphertext',
    note: 'Raw key; 16-byte IV at the start of the decoded value. Base64.',
    config: { alg: 'aes-cbc', bits: 256, kdf: 'none', keyFormat: 'base64', iv: 'prefix' },
  },
  {
    id: 'aes-gcm-iv',
    label: 'AES/GCM/NoPadding, 12-byte IV stored first, 16-byte tag at the end',
    note: 'Raw key; Base64 of IV + ciphertext + tag (Java Cipher "AES/GCM/NoPadding", Python AESGCM).',
    config: { alg: 'aes-gcm', bits: 256, kdf: 'none', keyFormat: 'base64', iv: 'prefix' },
  },
  {
    id: 'fernet',
    label: 'Python cryptography Fernet',
    note: 'The key is the 44-character URL-safe Base64 Fernet key. Tokens start with gAAAAA.',
    config: { kind: 'fernet' },
  },
  { id: 'custom', label: 'Custom — set every field yourself', note: 'Fill in what the program that encrypted the values did.', config: {} },
];

export function presetConfig(id: string, key = ''): SchemeConfig {
  const p = PRESETS.find((x) => x.id === id) ?? PRESETS[PRESETS.length - 1];
  return { ...BASE, ...p.config, preset: p.id, key };
}

// ---------- Encrypt / decrypt one value ----------

function parseKeyBytes(value: string, format: KeyFormat, what: string): Uint8Array {
  if (format === 'text') return utf8(value);
  try {
    return format === 'hex' ? fromHex(value.trim()) : fromBase64(value.trim());
  } catch {
    throw new Error(`The ${what} is not valid ${format === 'hex' ? 'hex' : 'Base64'}`);
  }
}

function encodeText(bytes: Uint8Array, e: TextEncoding): string {
  return e === 'hex' ? toHex(bytes) : e === 'base64url' ? toBase64Url(bytes) : toBase64(bytes);
}

function decodeText(text: string, e: TextEncoding): Uint8Array {
  try {
    return e === 'hex' ? fromHex(text) : fromBase64(text);
  } catch {
    throw new Error(`Not valid ${e === 'hex' ? 'hex' : 'Base64'}`);
  }
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const SALTED = utf8('Salted__');
const md5 = (b: Uint8Array) => hash('MD5', b);

/** The key bytes and IV length the cipher needs. */
function sizes(c: SchemeConfig) {
  const info = cipherInfo(c.alg);
  const bits = info.keySizes.includes(c.bits) ? c.bits : info.keySizes[info.keySizes.length - 1];
  return { keyLen: bits / 8, ivLen: info.ivBytes };
}

/** Turns the password / key and salt into the cipher key (and the IV when it is derived). */
async function deriveKey(c: SchemeConfig, salt: Uint8Array): Promise<{ key: Uint8Array; iv?: Uint8Array }> {
  const { keyLen, ivLen } = sizes(c);
  const pw = parseKeyBytes(c.key, c.keyFormat, 'key');
  if (!pw.length) throw new Error('Enter the key / password');
  const wantIv = c.iv === 'derived' ? ivLen : 0;
  const split = (b: Uint8Array) => ({ key: b.slice(0, keyLen), iv: wantIv ? b.slice(keyLen, keyLen + wantIv) : undefined });

  switch (c.kdf) {
    case 'none':
      if (wantIv) throw new Error('"IV derived with the key" needs PBKDF2, PBKDF1 or EVP_BytesToKey');
      return { key: pw };
    case 'sha256':
    case 'sha1':
    case 'md5':
    case 'sha512': {
      const alg = ({ sha256: 'SHA-256', sha1: 'SHA-1', md5: 'MD5', sha512: 'SHA-512' } as const)[c.kdf];
      const h = await hash(alg, salt.length ? concat(pw, salt) : pw);
      if (h.length < keyLen + wantIv) throw new Error(`${alg} gives only ${h.length} bytes; pick a smaller key size`);
      return split(h);
    }
    case 'pbkdf2': {
      const it = Math.max(1, Math.floor(c.iterations || 1));
      return split(await pbkdf2(pw, salt, it, keyLen + wantIv, c.pbkdfHash));
    }
    case 'pbkdf1-md5': {
      // PKCS#5 v1.5 PBKDF1 with MD5 (Java "PBEWithMD5AndDES"): MD5 applied `iterations` times to password + salt.
      if (keyLen + wantIv > 16) throw new Error('PBKDF1-MD5 gives only 16 bytes: use it with DES (8-byte key + 8-byte IV)');
      let d = await md5(concat(pw, salt));
      for (let i = 1; i < (c.iterations || 1); i++) d = await md5(d);
      return split(d);
    }
    case 'evp-md5': {
      // OpenSSL EVP_BytesToKey with MD5.
      const it = Math.max(1, Math.floor(c.iterations || 1));
      let out = new Uint8Array();
      let prev = new Uint8Array();
      while (out.length < keyLen + wantIv) {
        let d = await md5(concat(prev, pw, salt));
        for (let i = 1; i < it; i++) d = await md5(d);
        out = concat(out, d);
        prev = d;
      }
      return split(out);
    }
  }
}

function fixedOrZeroIv(c: SchemeConfig): Uint8Array {
  const { ivLen } = sizes(c);
  if (c.iv === 'zero') return new Uint8Array(ivLen);
  const iv = parseKeyBytes(c.ivValue, c.ivFormat, 'IV');
  if (iv.length !== ivLen) throw new Error(`The fixed IV must be ${ivLen} bytes (got ${iv.length})`);
  return iv;
}

function fixedSalt(c: SchemeConfig): Uint8Array {
  return parseKeyBytes(c.saltValue, c.saltFormat, 'salt');
}

export async function encryptValue(c: SchemeConfig, plain: string): Promise<string> {
  if (c.kind === 'fernet') return fernetEncrypt(c.key, plain);
  const { ivLen } = sizes(c);
  let saltHead = new Uint8Array();
  let salt = new Uint8Array();
  if (c.salt === 'prefix') saltHead = salt = randomBytes(Math.max(1, c.saltBytes));
  else if (c.salt === 'openssl') {
    salt = randomBytes(8);
    saltHead = concat(SALTED, salt);
  } else if (c.salt === 'fixed') salt = fixedSalt(c);

  const d = await deriveKey(c, salt);
  let iv = new Uint8Array();
  let ivHead = new Uint8Array();
  if (ivLen) {
    if (c.iv === 'prefix') iv = ivHead = randomBytes(ivLen);
    else if (c.iv === 'derived') iv = d.iv!;
    else iv = fixedOrZeroIv(c);
  }
  const body = await encryptRaw(c.alg, { key: d.key, iv }, utf8(plain));
  return encodeText(concat(saltHead, ivHead, body), c.encoding);
}

export async function decryptValue(c: SchemeConfig, text: string): Promise<string> {
  if (c.kind === 'fernet') return fernetDecrypt(c.key, text);
  const { ivLen } = sizes(c);
  let data = decodeText(text.trim(), c.encoding);
  let salt = new Uint8Array();
  if (c.salt === 'prefix') {
    const n = Math.max(1, c.saltBytes);
    salt = data.slice(0, n);
    data = data.slice(n);
  } else if (c.salt === 'openssl') {
    if (data.length < 16 || toHex(data.subarray(0, 8)) !== toHex(SALTED)) {
      throw new Error('No OpenSSL "Salted__" header (Base64 would start with U2FsdGVkX1)');
    }
    salt = data.slice(8, 16);
    data = data.slice(16);
  } else if (c.salt === 'fixed') salt = fixedSalt(c);

  const d = await deriveKey(c, salt);
  let iv = new Uint8Array();
  if (ivLen) {
    if (c.iv === 'prefix') {
      iv = data.slice(0, ivLen);
      data = data.slice(ivLen);
    } else if (c.iv === 'derived') iv = d.iv!;
    else iv = fixedOrZeroIv(c);
  }
  if (!data.length) throw new Error('Too short: nothing left after the salt / IV');
  const out = await decryptRaw(c.alg, { key: d.key, iv }, data);
  try {
    return fromUtf8(out);
  } catch {
    throw new Error('Wrong key or settings (the result is not text)');
  }
}

// ---------- Fernet ----------

function fernetKey(key: string): { sign: Uint8Array; enc: Uint8Array } {
  let k: Uint8Array;
  try {
    k = fromBase64(key.trim());
  } catch {
    throw new Error('A Fernet key is 44 characters of URL-safe Base64');
  }
  if (k.length !== 32) throw new Error(`A Fernet key is 32 bytes (got ${k.length})`);
  return { sign: k.slice(0, 16), enc: k.slice(16) };
}

async function fernetEncrypt(key: string, plain: string): Promise<string> {
  const k = fernetKey(key);
  const head = new Uint8Array(25);
  head[0] = 0x80;
  new DataView(head.buffer).setBigUint64(1, BigInt(Math.floor(Date.now() / 1000)));
  const iv = randomBytes(16);
  head.set(iv, 9);
  const body = concat(head, await encryptRaw('aes-cbc', { key: k.enc, iv }, utf8(plain)));
  return toBase64(concat(body, hmac('SHA-256', k.sign, body))).replace(/\+/g, '-').replace(/\//g, '_');
}

async function fernetDecrypt(key: string, token: string): Promise<string> {
  const k = fernetKey(key);
  const data = decodeText(token.trim(), 'base64url');
  if (data.length < 57 || data[0] !== 0x80) throw new Error('Not a Fernet token');
  const body = data.subarray(0, data.length - 32);
  if (toHex(hmac('SHA-256', k.sign, body)) !== toHex(data.subarray(data.length - 32))) {
    throw new Error('Wrong Fernet key (signature does not match)');
  }
  const out = await decryptRaw('aes-cbc', { key: k.enc, iv: body.slice(9, 25) }, body.slice(25));
  return fromUtf8(out);
}

// ---------- Finding encrypted values ----------

export interface MarkerOptions {
  enc: boolean;
  cipher: boolean;
  /** A custom marker, e.g. prefix "SECRET[" and suffix "]". */
  customPrefix: string;
  customSuffix: string;
  /** Also flag bare values that look like Base64 / hex ciphertext (a guess). */
  bare: boolean;
}

export interface Found {
  id: number;
  /** 0-based line; -1 when the whole file is one encrypted value. */
  line: number;
  /** Span of the whole match (marker included) in the line. */
  start: number;
  end: number;
  prefix: string;
  suffix: string;
  cipher: string;
  /** Whether "how" it was found was a guess. */
  guess: boolean;
}

const VALUE = '[A-Za-z0-9+/=_-]+';

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True for a run of characters that is probably ciphertext rather than a word, name or UUID. */
function looksEncrypted(s: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return false;
  if (!/[0-9]/.test(s) || !/[A-Za-z]/.test(s)) return false;
  if (/^[0-9a-f]+$/i.test(s)) return s.length >= 32 && s.length % 2 === 0;
  if (s.startsWith('U2FsdGVkX1') || s.startsWith('gAAAAA')) return true;
  // Mixed case is typical of Base64; all-lowercase-with-dashes is a slug.
  if (!/[A-Z]/.test(s) || !/[a-z]/.test(s)) return false;
  try {
    return fromBase64(s).length >= 16;
  } catch {
    return false;
  }
}

/** Finds encrypted values line by line. */
export function findEncrypted(text: string, o: MarkerOptions): Found[] {
  const rules: { re: RegExp; guess: boolean }[] = [];
  if (o.enc) rules.push({ re: new RegExp(`(ENC\\(\\s*)(${VALUE})(\\s*\\))`, 'g'), guess: false });
  if (o.cipher) rules.push({ re: new RegExp(`(\\{cipher\\})(${VALUE})()`, 'g'), guess: false });
  if (o.customPrefix || o.customSuffix) {
    rules.push({ re: new RegExp(`(${escapeRe(o.customPrefix)})(${VALUE})(${escapeRe(o.customSuffix)})`, 'g'), guess: false });
  }
  if (o.bare) rules.push({ re: /()(?<![A-Za-z0-9+/_-])([A-Za-z0-9+/_-]{20,}={0,2})(?![A-Za-z0-9+/=_-])()/g, guess: true });

  const found: Found[] = [];
  text.split('\n').forEach((line, i) => {
    const hits: Found[] = [];
    for (const r of rules) {
      for (const m of line.matchAll(r.re)) {
        if (r.guess && !looksEncrypted(m[2])) continue;
        const start = m.index!;
        const end = start + m[0].length;
        if (hits.some((h) => start < h.end && end > h.start)) continue;
        hits.push({ id: 0, line: i, start, end, prefix: m[1], suffix: m[3], cipher: m[2], guess: r.guess });
      }
    }
    hits.sort((a, b) => a.start - b.start);
    found.push(...hits);
  });
  found.forEach((f, i) => (f.id = i));
  return found;
}

/** The whole file as one encrypted value (e.g. a file made with `openssl enc -a`). */
export function wholeFile(text: string): Found {
  return { id: 0, line: -1, start: 0, end: text.length, prefix: '', suffix: '', cipher: text.replace(/\s+/g, ''), guess: false };
}

// ---------- Choosing what to encrypt in a line ----------

export interface LineParts {
  /** Text kept before the value, e.g. "password=" or `String pwd = "`. */
  head: string;
  value: string;
  /** Text kept after the value, e.g. `";`. */
  tail: string;
}

/**
 * Splits a line into what stays and the value to encrypt: the part after the
 * first "=" or ":" (inside quotes when it is quoted), or the whole line when
 * there is no key. Null for empty lines and comments.
 */
export function splitLine(line: string): LineParts | null {
  const trimmed = line.trim();
  if (!trimmed || /^(#|\/\/|\/\*|\*|;|--|<!--)/.test(trimmed)) return null;
  const sep = /^(\s*[^=:\s"'][^=:]*?\s*(?:=|:(?!\/\/))\s*)(.*)$/.exec(line);
  if (!sep) {
    const lead = line.length - line.trimStart().length;
    return { head: line.slice(0, lead), value: trimmed, tail: line.slice(lead + trimmed.length) };
  }
  const [, head, rest] = sep;
  const quoted = /^(.*?)(["'])(.*?)\2(\s*[;,)]*\s*(?:(?:#|\/\/).*)?)$/.exec(rest);
  if (quoted && !quoted[1].includes(quoted[2])) {
    const value = quoted[3];
    return value ? { head: head + quoted[1] + quoted[2], value, tail: quoted[2] + quoted[4] } : null;
  }
  const value = rest.replace(/\s*[;,]?\s*$/, '');
  return value ? { head, value, tail: rest.slice(value.length) } : null;
}
