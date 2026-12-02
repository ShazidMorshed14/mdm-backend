import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { google, playintegrity_v1 } from "googleapis";
import * as fs from "fs";
import * as path from "path";

export type IntegrityPayload = playintegrity_v1.Schema$TokenPayloadExternal;

/**
 * Decodes Play Integrity tokens produced by the field app.
 * Requires the Play Integrity API enabled in the same GCP project and the
 * project linked to the field app in Play Console (App integrity page).
 */
@Injectable()
export class PlayIntegrityService {
  private client: playintegrity_v1.Playintegrity | null = null;

  private api(): playintegrity_v1.Playintegrity {
    if (this.client) return this.client;
    const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!keyFile || !fs.existsSync(path.resolve(keyFile))) {
      throw new ServiceUnavailableException(
        "Play Integrity is not configured — GOOGLE_APPLICATION_CREDENTIALS is missing",
      );
    }
    const auth = new google.auth.GoogleAuth({
      keyFile: path.resolve(keyFile),
      scopes: ["https://www.googleapis.com/auth/playintegrity"],
    });
    this.client = google.playintegrity({ version: "v1", auth });
    return this.client;
  }

  async decode(
    packageName: string,
    integrityToken: string,
  ): Promise<IntegrityPayload | undefined> {
    const { data } = await this.api().v1.decodeIntegrityToken({
      packageName,
      requestBody: { integrityToken },
    });
    return data.tokenPayloadExternal ?? undefined;
  }
}
