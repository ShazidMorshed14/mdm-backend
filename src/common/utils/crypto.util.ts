import { Injectable } from "@nestjs/common";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "crypto";
import { Environment } from "./env.util";

/**
 * AES-256-GCM for small secrets stored at rest (device secrets).
 *
 * We need the plaintext again every time a device's AMAPI policy is
 * recompiled (the secret travels to the field app inside managed
 * configuration), so a one-way hash is not enough.
 *
 * Format: base64( iv[12] || authTag[16] || ciphertext )
 */
@Injectable()
export class CryptoService {
  constructor(private readonly env: Environment) {}

  private key(): Buffer {
    return createHash("sha256")
      .update(this.env.DEVICE_SECRET_ENCRYPTION_KEY)
      .digest();
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(), iv);
    const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString("base64");
  }

  decrypt(payload: string): string {
    const raw = Buffer.from(payload, "base64");
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const enc = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", this.key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString(
      "utf8",
    );
  }

  /** URL-safe random token. */
  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString("base64url");
  }

  /** Constant-time string comparison. */
  safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  }
}
