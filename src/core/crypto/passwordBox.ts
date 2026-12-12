/**
 * Text locked with a password, for settings files.
 *
 * The password is the only secret. A key built into the extension would protect
 * nothing: the source is public, and anyone could import the file and look. It
 * is always a random one from `randomPassword`, never chosen by hand, so there
 * is no weak password to guess. PBKDF2 turns it into an AES key, slowly on
 * purpose, with a salt that makes every file its own puzzle. AES-GCM encrypts
 * and also notices a wrong password or altered data. Everything here is the
 * browser's own Web Crypto.
 */
export interface PasswordBox {
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  /** Base64, as are `iv` and `data`. Not secret: needed to open the box. */
  salt: string;
  iv: string;
  data: string;
}

const ITERATIONS = 600_000;
/** A file may not ask for more work than this; it would only freeze the page. */
const MAX_ITERATIONS = 5_000_000;

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  // One password, however it was typed in: capitals, spaces and the hyphens
  // between its groups make no difference.
  const bytes = new TextEncoder().encode(password.toLowerCase().replace(/[^a-z0-9]/gu, ''));
  const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function lockText(text: string, password: string): Promise<PasswordBox> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return {
    kdf: 'PBKDF2-SHA256', iterations: ITERATIONS,
    salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(data)),
  };
}

/** The text, or null when the password is wrong or the box was altered. */
export async function unlockText(box: PasswordBox, password: string): Promise<string | null> {
  try {
    const key = await deriveKey(password, fromBase64(box.salt), box.iterations);
    const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(box.iv) }, key, fromBase64(box.data));
    return new TextDecoder().decode(text);
  } catch {
    return null;
  }
}

export function isPasswordBox(value: unknown): value is PasswordBox {
  if (!value || typeof value !== 'object') return false;
  const box = value as Record<string, unknown>;
  return box.kdf === 'PBKDF2-SHA256' &&
    Number.isInteger(box.iterations) && (box.iterations as number) > 0 && (box.iterations as number) <= MAX_ITERATIONS &&
    [box.salt, box.iv, box.data].every((part) => typeof part === 'string');
}

/** 32 characters, none easily mistaken for another, so each carries five bits. */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** A random password of 100 bits, in groups: `k7wm2-…`. Out of reach of guessing. */
export function randomPassword(): string {
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => ALPHABET[b % 32]).join('');
  return chars.match(/.{5}/gu)!.join('-');
}
