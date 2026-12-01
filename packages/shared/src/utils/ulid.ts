const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MEMO_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

let lastTime = 0;
const lastRandom = new Uint8Array(10);

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function encodeTime(now: number, len = 10): string {
  let time = now;
  let out = '';
  for (let i = len - 1; i >= 0; i -= 1) {
    const mod = time % 32;
    out = CROCKFORD[mod]! + out;
    time = Math.floor(time / 32);
  }
  return out;
}

function encodeRandom(bytes: Uint8Array): string {
  // 80 bits -> 16 Crockford Base32 chars (5 bits each)
  let out = '';
  let buffer = 0;
  let bitsLeft = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    buffer = (buffer << 8) | bytes[i]!;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      out += CROCKFORD[(buffer >>> bitsLeft) & 31]!;
    }
  }
  return out;
}

function incrementBytes(bytes: Uint8Array): void {
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    if (bytes[i]! < 255) {
      bytes[i] = bytes[i]! + 1;
      return;
    }
    bytes[i] = 0;
  }
}

/**
 * Generates a monotonic 26-character Crockford Base32 ULID.
 * Safe for offline multi-device generation without primary key clashes.
 */
export function generateUlid(seedTime?: number): string {
  const now = seedTime ?? Date.now();
  if (now === lastTime) {
    incrementBytes(lastRandom);
  } else {
    lastTime = now;
    const fresh = randomBytes(10);
    lastRandom.set(fresh);
  }
  return encodeTime(now, 10) + encodeRandom(lastRandom);
}

/**
 * Generates a short collision-resistant VietQR payment memo code (e.g. ORD7K4M9P)
 * avoiding ambiguous characters (0/O, 1/I) and hyphens that Vietnamese banks often strip.
 */
export function generateMemoCode(prefix = 'ORD', length = 6): string {
  const bytes = randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    suffix += MEMO_ALPHABET[bytes[i]! % MEMO_ALPHABET.length]!;
  }
  return `${prefix.toUpperCase()}${suffix}`;
}

/**
 * Normalizes bank transaction descriptions for reliable VietQR memo matching.
 * Strips whitespace, hyphens, and punctuation, and uppercases ASCII letters.
 */
export function normalizeBankMemo(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Returns true if the normalized memoCode appears inside a raw bank transfer note.
 */
export function matchesBankMemo(memoRaw: string, expectedMemoCode: string): boolean {
  const normalizedExpected = normalizeBankMemo(expectedMemoCode);
  if (!normalizedExpected) return false;
  return normalizeBankMemo(memoRaw).includes(normalizedExpected);
}
