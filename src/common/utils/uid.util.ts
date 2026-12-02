import { randomInt, randomUUID } from "crypto";

/** Public, non-sequential identifier stored in every model's `uid` column. */
export function generateUid(): string {
  return randomUUID();
}

/** Short lowercase id — used where Google resource ids need to stay compact. */
export function generateShortUid(length = 12): string {
  return randomUUID().replace(/-/g, "").slice(0, length);
}

/** No 0/O, 1/I/L — the code is typed by hand on a phone. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/**
 * Agent enrollment code, e.g. `K7QM-4XHT-9PZB` (12 chars ≈ 59 bits).
 * Single use, expires, and POST /agent/enroll is rate limited.
 */
export function generateEnrollmentCode(): string {
  const chars = Array.from({ length: 12 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]);
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

/** Accepts codes typed with spaces / lowercase / missing dashes. */
export function normalizeEnrollmentCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return clean.length === 12 ? [0, 4, 8].map((i) => clean.slice(i, i + 4)).join("-") : raw.trim().toUpperCase();
}
