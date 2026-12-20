/**
 * Per-project AES-256-GCM encryption and share-key helpers using Web Crypto (SubtleCrypto).
 * Governing spec: BP §15, §15.1, §15.3; Fig 9.
 */

export interface EncryptedPayload {
  iv: string;
  ciphertext: string;
}

const AES_GCM_ALGO = 'AES-GCM';
const KEY_LENGTH_BITS = 256;
const IV_LENGTH_BYTES = 12; // 96-bit IV per BP §15.1

function getCrypto(): Crypto {
  if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.subtle === 'undefined') {
    throw new Error('Web Crypto API (crypto.subtle) is not available in this environment.');
  }
  return globalThis.crypto;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Generates a non-extractable AES-256-GCM key for a single project (BP §15.1, Fig 9).
 */
export async function generateProjectKey(): Promise<CryptoKey> {
  const cryptoApi = getCrypto();
  return cryptoApi.subtle.generateKey(
    { name: AES_GCM_ALGO, length: KEY_LENGTH_BITS },
    false, // extractable: false so script cannot export raw key bytes
    ['encrypt', 'decrypt'],
  );
}

/**
 * Encrypts UTF-8 plaintext with a fresh random 96-bit IV (BP §15.1).
 */
export async function encryptField(key: CryptoKey, plaintext: string): Promise<EncryptedPayload> {
  const cryptoApi = getCrypto();
  const iv = cryptoApi.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await cryptoApi.subtle.encrypt(
    { name: AES_GCM_ALGO, iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoded),
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

/**
 * Decrypts an EncryptedPayload back to UTF-8 plaintext in memory only (Fig 9).
 */
export async function decryptField(key: CryptoKey, payload: EncryptedPayload): Promise<string> {
  const cryptoApi = getCrypto();
  const iv = base64ToBytes(payload.iv);
  if (iv.byteLength !== IV_LENGTH_BYTES) {
    throw new Error(
      `Invalid IV length: expected ${String(IV_LENGTH_BYTES)} bytes, got ${String(iv.byteLength)}.`,
    );
  }
  const cipherBytes = base64ToBytes(payload.ciphertext);
  const plainBuffer = await cryptoApi.subtle.decrypt(
    { name: AES_GCM_ALGO, iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipherBytes),
  );
  return new TextDecoder().decode(plainBuffer);
}

/**
 * Encrypts a JSON-serializable value with the project key.
 */
export async function encryptJson(key: CryptoKey, value: unknown): Promise<EncryptedPayload> {
  return encryptField(key, JSON.stringify(value));
}

/**
 * Decrypts and parses a JSON payload using the project key.
 */
export async function decryptJson<T>(key: CryptoKey, payload: EncryptedPayload): Promise<T> {
  const raw = await decryptField(key, payload);
  return JSON.parse(raw) as T;
}

/**
 * Encrypts a share-export bundle with a fresh random exportable AES-256-GCM key K
 * and returns K encoded in URL-safe base64url for the `#` fragment (BP §15.3, Fig 9).
 */
export async function exportWithShareKey(
  bundleJson: string,
): Promise<{ payload: EncryptedPayload; shareKey: string }> {
  const cryptoApi = getCrypto();
  const shareCryptoKey = await cryptoApi.subtle.generateKey(
    { name: AES_GCM_ALGO, length: KEY_LENGTH_BITS },
    true, // share key K is exported into the URL # fragment
    ['encrypt', 'decrypt'],
  );
  const payload = await encryptField(shareCryptoKey, bundleJson);
  const rawKey = await cryptoApi.subtle.exportKey('raw', shareCryptoKey);
  return {
    payload,
    shareKey: bytesToBase64Url(new Uint8Array(rawKey)),
  };
}

/**
 * Imports a base64url share key K from a URL `#` fragment and decrypts the share bundle (BP §15.3).
 */
export async function importWithShareKey(
  payload: EncryptedPayload,
  shareKey: string,
): Promise<string> {
  const cryptoApi = getCrypto();
  if (!shareKey || shareKey.trim().length === 0) {
    throw new Error('Share key is missing.');
  }
  const keyBytes = base64UrlToBytes(shareKey.trim());
  if (keyBytes.byteLength !== KEY_LENGTH_BITS / 8) {
    throw new Error(
      `Invalid share key length: expected ${String(KEY_LENGTH_BITS / 8)} bytes, got ${String(keyBytes.byteLength)}.`,
    );
  }
  const cryptoKey = await cryptoApi.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: AES_GCM_ALGO, length: KEY_LENGTH_BITS },
    false,
    ['decrypt'],
  );
  return decryptField(cryptoKey, payload);
}
