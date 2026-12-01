const DEFAULT_ITERATIONS = 120_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const PREFIX = 'pbkdf2_sha256';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function deriveKey(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const saltBuffer = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer;
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBuffer,
      iterations,
    },
    keyMaterial,
    HASH_BITS,
  );
  return new Uint8Array(derivedBits);
}

/**
 * Hashes a staff PIN with per-user random salt using native WebCrypto PBKDF2-SHA256.
 * Works fully offline in browsers and Node 24 without WASM dependencies.
 */
export async function hashPin(pin: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(salt);
  const derived = await deriveKey(pin, salt, iterations);
  return `${PREFIX}$${iterations}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

/**
 * Verifies a candidate PIN against a stored PBKDF2-SHA256 hash in constant time.
 */
export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    return false;
  }
  const iterations = Number.parseInt(parts[1]!, 10);
  if (!Number.isFinite(iterations) || iterations < 10_000) {
    return false;
  }
  try {
    const salt = hexToBytes(parts[2]!);
    const expected = hexToBytes(parts[3]!);
    const candidate = await deriveKey(pin, salt, iterations);
    return timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}
