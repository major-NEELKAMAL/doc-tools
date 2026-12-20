import CryptoJS from 'crypto-js';

/*
 * Encoding, cipher, hash and key helpers for the developer tools. Web Crypto
 * does the modern algorithms (AES-GCM, RSA, ECDSA, SHA-2, PBKDF2); crypto-js
 * covers what browsers do not ship (AES-ECB/CTR at any key size, DES, Triple
 * DES, MD5, SHA-224, RIPEMD-160).
 */

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

// ---------- Byte encodings ----------

export type ByteFormat = 'base64' | 'hex';

export function utf8(text: string): Uint8Array {
  return enc.encode(text);
}

/** Decodes UTF-8, throwing when the bytes are not valid text (e.g. a wrong key). */
export function fromUtf8(bytes: Uint8Array): string {
  return dec.decode(bytes);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, '').replace(/[\s:]/g, '');
  if (clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error('Not valid hex');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Accepts standard and URL-safe Base64, with or without padding. */
export function fromBase64(b64: string): Uint8Array {
  let s = b64.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (/[^A-Za-z0-9+/=]/.test(s)) throw new Error('Not valid Base64');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function formatBytes(bytes: Uint8Array, format: ByteFormat): string {
  return format === 'hex' ? toHex(bytes) : toBase64(bytes);
}

export function parseBytes(text: string, format: ByteFormat): Uint8Array {
  return format === 'hex' ? fromHex(text) : fromBase64(text);
}

export function randomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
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

function toWords(bytes: Uint8Array): CryptoJS.lib.WordArray {
  return CryptoJS.lib.WordArray.create(bytes as unknown as number[]);
}

function fromWords(w: CryptoJS.lib.WordArray): Uint8Array {
  const out = new Uint8Array(w.sigBytes);
  for (let i = 0; i < w.sigBytes; i++) out[i] = (w.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  return out;
}

/** A Web Crypto buffer argument (copies so the bytes have a plain ArrayBuffer). */
function buf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

// ---------- Symmetric ciphers ----------

export type CipherAlg = 'aes-gcm' | 'aes-cbc' | 'aes-ctr' | 'aes-ecb' | 'des-cbc' | '3des-cbc';

export interface CipherInfo {
  id: CipherAlg;
  label: string;
  /** Key sizes in bits the user can pick. */
  keySizes: number[];
  /** IV / nonce length in bytes (0 = none). */
  ivBytes: number;
  /** The matching `openssl enc` cipher name, when OpenSSL can read the passphrase format. */
  openssl?: (bits: number) => string;
  legacy?: boolean;
  note: string;
}

export const CIPHERS: CipherInfo[] = [
  {
    id: 'aes-gcm',
    label: 'AES-GCM',
    keySizes: [128, 256],
    ivBytes: 12,
    note: 'Recommended. Encrypts and authenticates — a wrong key or a changed message is detected.',
  },
  {
    id: 'aes-cbc',
    label: 'AES-CBC',
    keySizes: [128, 192, 256],
    ivBytes: 16,
    openssl: (b) => `aes-${b}-cbc`,
    note: 'Widely supported, PKCS#7 padding. Not authenticated: add an HMAC if the data can be tampered with.',
  },
  {
    id: 'aes-ctr',
    label: 'AES-CTR',
    keySizes: [128, 192, 256],
    ivBytes: 16,
    openssl: (b) => `aes-${b}-ctr`,
    note: 'Stream mode, no padding. Never reuse the same key and IV twice.',
  },
  {
    id: 'aes-ecb',
    label: 'AES-ECB',
    keySizes: [128, 192, 256],
    ivBytes: 0,
    openssl: (b) => `aes-${b}-ecb`,
    legacy: true,
    note: 'Insecure: identical blocks give identical output. Use only to read old data.',
  },
  {
    id: 'des-cbc',
    label: 'DES',
    keySizes: [64],
    ivBytes: 8,
    openssl: () => 'des-cbc',
    legacy: true,
    note: 'Broken (56-bit key). For old systems only.',
  },
  {
    id: '3des-cbc',
    label: 'Triple DES',
    keySizes: [192],
    ivBytes: 8,
    openssl: () => 'des-ede3-cbc',
    legacy: true,
    note: 'Legacy (3DES-EDE, CBC). Slow and deprecated; prefer AES.',
  },
];

export function cipherInfo(id: CipherAlg): CipherInfo {
  return CIPHERS.find((c) => c.id === id)!;
}

export interface CipherKey {
  key: Uint8Array;
  iv: Uint8Array;
}

/** Raw encryption with a key and IV. AES-GCM output has the 16-byte tag appended. */
export async function encryptRaw(alg: CipherAlg, k: CipherKey, plain: Uint8Array): Promise<Uint8Array> {
  checkKey(alg, k);
  if (alg === 'aes-gcm') {
    const key = await subtle.importKey('raw', buf(k.key), 'AES-GCM', false, ['encrypt']);
    return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: buf(k.iv) }, key, buf(plain)));
  }
  const { cipher, cfg } = jsCipher(alg, k);
  return fromWords(cipher.encrypt(toWords(plain), toWords(k.key), cfg).ciphertext);
}

export async function decryptRaw(alg: CipherAlg, k: CipherKey, data: Uint8Array): Promise<Uint8Array> {
  checkKey(alg, k);
  if (alg === 'aes-gcm') {
    const key = await subtle.importKey('raw', buf(k.key), 'AES-GCM', false, ['decrypt']);
    try {
      return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: buf(k.iv) }, key, buf(data)));
    } catch {
      throw new Error('Decryption failed: wrong key / IV, or the data was changed');
    }
  }
  const { cipher, cfg } = jsCipher(alg, k);
  const padded = cfg.padding === CryptoJS.pad.Pkcs7;
  const block = alg === 'des-cbc' || alg === '3des-cbc' ? 8 : 16;
  if (padded && (!data.length || data.length % block)) {
    throw new Error(`Decryption failed: the data is not a whole number of ${block}-byte blocks`);
  }
  // Remove the padding here, so a wrong key (bad padding) is reported instead of giving garbage.
  if (padded) cfg.padding = CryptoJS.pad.NoPadding;
  const params = CryptoJS.lib.CipherParams.create({ ciphertext: toWords(data) });
  const out = fromWords(cipher.decrypt(params, toWords(k.key), cfg));
  if (!padded) return out;
  const n = out[out.length - 1];
  if (!n || n > block || out.length < n || out.subarray(out.length - n).some((b) => b !== n)) {
    throw new Error('Decryption failed: wrong key or IV');
  }
  return out.subarray(0, out.length - n);
}

function checkKey(alg: CipherAlg, k: CipherKey): void {
  const info = cipherInfo(alg);
  if (!info.keySizes.includes(k.key.length * 8)) {
    throw new Error(`${info.label} needs a ${info.keySizes.map((b) => b / 8).join(' / ')}-byte key (got ${k.key.length})`);
  }
  if (info.ivBytes && k.iv.length !== info.ivBytes) {
    throw new Error(`${info.label} needs a ${info.ivBytes}-byte IV (got ${k.iv.length})`);
  }
}

function jsCipher(alg: CipherAlg, k: CipherKey) {
  const cipher = alg === 'des-cbc' ? CryptoJS.DES : alg === '3des-cbc' ? CryptoJS.TripleDES : CryptoJS.AES;
  const mode = alg === 'aes-ecb' ? CryptoJS.mode.ECB : alg === 'aes-ctr' ? CryptoJS.mode.CTR : CryptoJS.mode.CBC;
  const padding = alg === 'aes-ctr' ? CryptoJS.pad.NoPadding : CryptoJS.pad.Pkcs7;
  const cfg: { mode: typeof mode; padding: typeof padding; iv?: CryptoJS.lib.WordArray } = { mode, padding };
  if (k.iv.length) cfg.iv = toWords(k.iv);
  return { cipher, cfg };
}

const SALTED = utf8('Salted__');

/**
 * Passphrase encryption in the `openssl enc -pbkdf2` format: "Salted__", an
 * 8-byte salt, then the ciphertext. Key and IV come from PBKDF2-SHA256 of the
 * passphrase. Readable with e.g. `openssl enc -d -aes-256-cbc -pbkdf2 -iter 10000 -a`.
 */
export async function encryptPassphrase(
  alg: CipherAlg,
  bits: number,
  passphrase: string,
  iterations: number,
  plain: Uint8Array,
): Promise<Uint8Array> {
  const salt = randomBytes(8);
  const k = await deriveKeyIv(alg, bits, passphrase, salt, iterations);
  return concat(SALTED, salt, await encryptRaw(alg, k, plain));
}

export async function decryptPassphrase(
  alg: CipherAlg,
  bits: number,
  passphrase: string,
  iterations: number,
  data: Uint8Array,
): Promise<Uint8Array> {
  if (data.length < 16 || toHex(data.subarray(0, 8)) !== toHex(SALTED)) {
    throw new Error('Not passphrase-encrypted data (it should start with "Salted__", U2FsdGVkX1 in Base64)');
  }
  const k = await deriveKeyIv(alg, bits, passphrase, data.subarray(8, 16), iterations);
  try {
    return await decryptRaw(alg, k, data.subarray(16));
  } catch {
    throw new Error('Decryption failed: wrong passphrase, algorithm, key size or iteration count');
  }
}

async function deriveKeyIv(alg: CipherAlg, bits: number, passphrase: string, salt: Uint8Array, iterations: number) {
  const ivBytes = cipherInfo(alg).ivBytes;
  const out = await pbkdf2(utf8(passphrase), salt, iterations, bits / 8 + ivBytes, 'SHA-256');
  return { key: out.subarray(0, bits / 8), iv: out.subarray(bits / 8) };
}

export async function pbkdf2(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  length: number,
  hash: 'SHA-1' | 'SHA-256' | 'SHA-512',
): Promise<Uint8Array> {
  const base = await subtle.importKey('raw', buf(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', salt: buf(salt), iterations, hash }, base, length * 8);
  return new Uint8Array(bits);
}

// ---------- RSA ----------

/** Wraps DER bytes in a PEM block. */
export function toPem(der: Uint8Array, label: string): string {
  const b64 = toBase64(der).replace(/(.{64})/g, '$1\n').trim();
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----`;
}

export function fromPem(pem: string): { label: string; der: Uint8Array } {
  const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/.exec(pem);
  if (!m) throw new Error('Not a PEM key (it should start with -----BEGIN …-----)');
  return { label: m[1], der: fromBase64(m[2]) };
}

export async function rsaEncrypt(publicPem: string, plain: Uint8Array): Promise<Uint8Array> {
  const key = await importPem(publicPem, 'public', { name: 'RSA-OAEP', hash: 'SHA-256' }, ['encrypt']);
  try {
    return new Uint8Array(await subtle.encrypt({ name: 'RSA-OAEP' }, key, buf(plain)));
  } catch {
    const max = ((key.algorithm as RsaHashedKeyAlgorithm).modulusLength >> 3) - 66;
    throw new Error(`RSA-OAEP can encrypt at most ${max} bytes with this key — encrypt an AES key instead`);
  }
}

export async function rsaDecrypt(privatePem: string, data: Uint8Array): Promise<Uint8Array> {
  const key = await importPem(privatePem, 'private', { name: 'RSA-OAEP', hash: 'SHA-256' }, ['decrypt']);
  try {
    return new Uint8Array(await subtle.decrypt({ name: 'RSA-OAEP' }, key, buf(data)));
  } catch {
    throw new Error('Decryption failed: wrong private key, or the data was not encrypted with RSA-OAEP SHA-256');
  }
}

/** Imports a PEM public (SPKI) or private (PKCS#8) key for Web Crypto. */
export async function importPem(
  pem: string,
  kind: 'public' | 'private',
  alg: RsaHashedImportParams | EcKeyImportParams,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const { label, der } = fromPem(pem);
  if (label.includes('RSA PUBLIC') || label.includes('RSA PRIVATE') || label.includes('EC PRIVATE')) {
    throw new Error(`"${label}" (PKCS#1/SEC1) keys are not supported — use a "PUBLIC KEY" or "PRIVATE KEY" PEM`);
  }
  if (kind === 'public' && label !== 'PUBLIC KEY') throw new Error('Paste a public key (-----BEGIN PUBLIC KEY-----)');
  if (kind === 'private' && label !== 'PRIVATE KEY') throw new Error('Paste a private key (-----BEGIN PRIVATE KEY-----)');
  try {
    return await subtle.importKey(kind === 'public' ? 'spki' : 'pkcs8', buf(der), alg, false, usages);
  } catch {
    throw new Error(`This ${kind} key does not fit ${alg.name}`);
  }
}

export type KeyPairType = 'RSA-2048' | 'RSA-3072' | 'RSA-4096' | 'EC-P256' | 'EC-P384' | 'EC-P521';

/** A new key pair as PEM (RSA keys work for RSA-OAEP and RS256; EC keys for ES256/384/512). */
export async function generateKeyPair(type: KeyPairType): Promise<{ publicPem: string; privatePem: string }> {
  const pair = type.startsWith('RSA')
    ? await subtle.generateKey(
        {
          name: 'RSA-OAEP',
          modulusLength: Number(type.slice(4)),
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: 'SHA-256',
        },
        true,
        ['encrypt', 'decrypt'],
      )
    : await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-' + type.slice(4) }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey));
  return { publicPem: toPem(spki, 'PUBLIC KEY'), privatePem: toPem(pkcs8, 'PRIVATE KEY') };
}

// ---------- Hashes ----------

export type HashAlg = 'MD5' | 'SHA-1' | 'SHA-224' | 'SHA-256' | 'SHA-384' | 'SHA-512' | 'SHA3-256' | 'SHA3-512' | 'RIPEMD-160';

export const HASHES: { id: HashAlg; weak?: boolean }[] = [
  { id: 'MD5', weak: true },
  { id: 'SHA-1', weak: true },
  { id: 'SHA-224' },
  { id: 'SHA-256' },
  { id: 'SHA-384' },
  { id: 'SHA-512' },
  { id: 'SHA3-256' },
  { id: 'SHA3-512' },
  { id: 'RIPEMD-160' },
];

const NATIVE: Partial<Record<HashAlg, string>> = {
  'SHA-1': 'SHA-1',
  'SHA-256': 'SHA-256',
  'SHA-384': 'SHA-384',
  'SHA-512': 'SHA-512',
};

export async function hash(alg: HashAlg, data: Uint8Array): Promise<Uint8Array> {
  const native = NATIVE[alg];
  if (native) return new Uint8Array(await subtle.digest(native, buf(data)));
  if (alg === 'SHA3-256' || alg === 'SHA3-512') return sha3(data, alg === 'SHA3-256' ? 256 : 512);
  const w = toWords(data);
  const fn = { MD5: CryptoJS.MD5, 'SHA-224': CryptoJS.SHA224, 'RIPEMD-160': CryptoJS.RIPEMD160 }[alg as string]!;
  return fromWords(fn(w));
}

export type HmacAlg = 'MD5' | 'SHA-1' | 'SHA-224' | 'SHA-256' | 'SHA-384' | 'SHA-512';

export function hmac(alg: HmacAlg, key: Uint8Array, data: Uint8Array): Uint8Array {
  const fn = {
    MD5: CryptoJS.HmacMD5,
    'SHA-1': CryptoJS.HmacSHA1,
    'SHA-224': CryptoJS.HmacSHA224,
    'SHA-256': CryptoJS.HmacSHA256,
    'SHA-384': CryptoJS.HmacSHA384,
    'SHA-512': CryptoJS.HmacSHA512,
  }[alg];
  return fromWords(fn(toWords(data), toWords(key)));
}

/**
 * FIPS 202 SHA3-256 / SHA3-512. (crypto-js's "SHA3" is the pre-standard
 * Keccak and gives different results, so this is implemented here.)
 */
function sha3(data: Uint8Array, bits: 256 | 512): Uint8Array {
  const rate = 200 - (bits / 8) * 2;
  const s = new BigUint64Array(25);
  const block = new Uint8Array(rate);
  const view = new DataView(block.buffer);
  const padded = new Uint8Array(Math.floor(data.length / rate) * rate + rate);
  padded.set(data);
  padded[data.length] ^= 0x06;
  padded[padded.length - 1] ^= 0x80;
  for (let off = 0; off < padded.length; off += rate) {
    block.set(padded.subarray(off, off + rate));
    for (let i = 0; i < rate / 8; i++) s[i] ^= view.getBigUint64(i * 8, true);
    keccakF(s);
  }
  const out = new Uint8Array(bits / 8);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < bits / 64; i++) ov.setBigUint64(i * 8, s[i], true);
  return out;
}

const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn,
  0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n,
  0x0000000080008009n, 0x000000008000000an, 0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const MASK = (1n << 64n) - 1n;

function rotl(x: bigint, n: number): bigint {
  return n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK;
}

function keccakF(s: BigUint64Array): void {
  const c = new Array<bigint>(5);
  const b = new Array<bigint>(25);
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) c[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) b[y + ((2 * x + 3 * y) % 5) * 5] = rotl(s[x + y * 5], ROT[x + y * 5]);
    }
    for (let i = 0; i < 25; i++) {
      const x = i % 5;
      const row = i - x;
      s[i] = b[i] ^ (~b[row + ((x + 1) % 5)] & MASK & b[row + ((x + 2) % 5)]);
    }
    s[0] ^= RC[round];
  }
}
