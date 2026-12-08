// Hashes and random values, with WebCrypto only (Workers, browsers and Node).

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return toHex(new Uint8Array(digest));
}

/** 256 random bits, URL-safe. Used for terminal tokens and admin sessions. */
export function randomToken(byteLength = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** Uniform random decimal digits (rejection sampling, no modulo bias). */
export function randomDigits(length: number): string {
  let digits = '';
  const buffer = new Uint8Array(1);
  while (digits.length < length) {
    crypto.getRandomValues(buffer);
    const value = buffer[0] as number;
    if (value < 250) digits += String(value % 10);
  }
  return digits;
}

/**
 * What fits the free plan (10 ms of CPU per request) with room to spare:
 * a whole login takes about 4 ms (scripts/measure-login.mjs), and Cloudflare's
 * processor may be half as fast. With 100,000 it took 13 ms, always over.
 * The limit of attempts (limits.ts) makes up for the cheaper hash.
 */
export const PBKDF2_ITERATIONS = 10_000;
/** Refuse stored hashes weaker than this (a tampered or mistyped setting). */
export const PBKDF2_MIN_ITERATIONS = 10_000;
const PBKDF2_PREFIX = 'pbkdf2-sha256';

async function pbkdf2(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array> {
  // "ó" can be typed as one character or as "o" plus an accent, depending on the device.
  const bytes = encoder.encode(password.normalize('NFC'));
  const key = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2-sha256$<iterations>$<salt>$<hash>` with a random 16-byte salt. */
export async function hashPassword(
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return `${PBKDF2_PREFIX}$${iterations}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= (a[i] as number) ^ (b[i] as number);
  return difference === 0;
}

export async function verifyPassword(
  password: string,
  stored: string,
  minIterations = PBKDF2_MIN_ITERATIONS,
): Promise<boolean> {
  const [prefix, iterationsText, saltText, hashText] = stored.split('$');
  const iterations = Number(iterationsText);
  if (prefix !== PBKDF2_PREFIX || !saltText || !hashText) return false;
  if (!Number.isInteger(iterations) || iterations < minIterations) return false;
  try {
    const expected = fromBase64Url(hashText);
    const actual = await pbkdf2(password, fromBase64Url(saltText), iterations);
    return constantTimeEqual(actual, expected);
  } catch {
    return false;
  }
}
