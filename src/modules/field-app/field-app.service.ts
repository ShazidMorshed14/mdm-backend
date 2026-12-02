import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "@/prisma/prisma.service";
import { RedisService } from "@/redis/redis.service";
import { PlayIntegrityService } from "@modules/google/play-integrity.service";
import { SecurityEventsService } from "@modules/security-events/security-events.service";
import { AuthenticatedDevice } from "@common/interfaces/identity.interface";
import { CryptoService } from "@common/utils/crypto.util";
import { Environment } from "@common/utils/env.util";
import {
  appBadRequest,
  appServerError,
  appSuccess,
  errorToMessage,
} from "@common/utils/response";
import { REDIS_FIVE_MINUTES, REDIS_KEYS } from "@common/constants";
import { speedKmh, haversineMeters } from "./geo.util";
import { ReportSecurityEventDto, SubmitLocationsDto, VerifyIntegrityDto } from "./dto/field-app.dto";

/** Ignore jumps shorter than this — GPS jitter, not travel. */
const MIN_JUMP_METERS = 500;
/** Reject timestamps further than this in the future (clock tampering). */
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

const MSG = {
  error: { en: "Something went wrong, please try again", bn: "কিছু একটা সমস্যা হয়েছে, আবার চেষ্টা করুন" },
};

/**
 * Endpoints the FIELD FORCE APP calls (device-authenticated).
 * Layer 2 + 3 of anti-spoofing: the app reports what it sees, the server
 * double-checks plausibility and decides the action.
 */
@Injectable()
export class FieldAppService {
  private readonly logger = new Logger(FieldAppService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly integrity: PlayIntegrityService,
    private readonly security: SecurityEventsService,
    private readonly crypto: CryptoService,
    private readonly env: Environment,
  ) {}

  /** What the app needs at startup. */
  async getConfig(device: AuthenticatedDevice) {
    try {
      const fieldApp = await this.prisma.managedApps.findFirst({
        where: { orgId: device.orgId, isFieldApp: true },
        select: { packageName: true, minimumVersionCode: true },
      });
      return appSuccess(
        { en: "Configuration loaded", bn: "কনফিগারেশন লোড হয়েছে" },
        {
          deviceUid: device.uid,
          label: device.label,
          assignedTo: device.assignedTo,
          employeeCode: device.employeeCode,
          isQuarantined: device.isQuarantined,
          // App should block itself below this version (second safety net next to AMAPI)
          minimumVersionCode: fieldApp?.minimumVersionCode ?? null,
          integrityCheckRequired: this.env.PLAY_INTEGRITY_ENABLED,
          locationUploadIntervalSeconds: 60,
        },
      );
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  async submitLocations(device: AuthenticatedDevice, dto: SubmitLocationsDto) {
    try {
      const now = Date.now();
      const points = dto.points
        .map((p) => ({ ...p, recordedAt: new Date(p.recordedAt) }))
        .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());

      // Previous trusted point = baseline for the first point of this batch.
      const last = await this.prisma.deviceLocations.findFirst({
        where: { deviceId: device.id, isFlagged: false, isMocked: false },
        orderBy: { recordedAt: "desc" },
        select: { latitude: true, longitude: true, recordedAt: true },
      });

      let previous = last;
      let mockedCount = 0;
      const speedViolations: { kmh: number; meters: number; at: string }[] = [];
      const futurePoints: string[] = [];

      const rows = points.map((p) => {
        let flagged = false;
        if (p.recordedAt.getTime() - now > MAX_FUTURE_SKEW_MS) {
          flagged = true;
          futurePoints.push(p.recordedAt.toISOString());
        }
        if (p.isMocked) mockedCount++;

        if (previous && !p.isMocked && !flagged) {
          const kmh = speedKmh(previous, p);
          const meters = haversineMeters(previous, p);
          if (kmh !== null && kmh > this.env.SECURITY_MAX_SPEED_KMH && meters > MIN_JUMP_METERS) {
            flagged = true;
            speedViolations.push({
              kmh: Math.round(kmh),
              meters: Math.round(meters),
              at: p.recordedAt.toISOString(),
            });
          }
        }
        if (!p.isMocked && !flagged) previous = p;

        return {
          deviceId: device.id,
          latitude: p.latitude,
          longitude: p.longitude,
          accuracy: p.accuracy ?? null,
          speed: p.speed ?? null,
          isMocked: p.isMocked,
          isFlagged: flagged,
          recordedAt: p.recordedAt,
        };
      });

      await this.prisma.deviceLocations.createMany({ data: rows });

      const trusted = rows.filter((r) => !r.isMocked && !r.isFlagged).pop();
      if (trusted) {
        await this.prisma.devices.update({
          where: { id: device.id },
          data: {
            lastLatitude: trusted.latitude,
            lastLongitude: trusted.longitude,
            lastLocationAt: trusted.recordedAt,
          },
        });
      }

      // Raise at most one event per type per batch.
      const actions: string[] = [];
      if (mockedCount > 0) {
        const r = await this.security.record({
          deviceId: device.id,
          type: "MOCK_LOCATION",
          source: "FIELD_APP",
          details: { mockedPoints: mockedCount, batchSize: rows.length },
        });
        actions.push(r.action);
      }
      if (speedViolations.length || futurePoints.length) {
        const r = await this.security.record({
          deviceId: device.id,
          type: "IMPOSSIBLE_SPEED",
          source: "SERVER",
          details: {
            maxAllowedKmh: this.env.SECURITY_MAX_SPEED_KMH,
            violations: speedViolations.slice(0, 20),
            futureTimestamps: futurePoints.slice(0, 20),
          },
        });
        actions.push(r.action);
      }

      return appSuccess(
        { en: "Locations saved", bn: "লোকেশন সংরক্ষণ করা হয়েছে" },
        {
          accepted: rows.length,
          flagged: rows.filter((r) => r.isFlagged || r.isMocked).length,
          // The app should show a blocking screen when this is true.
          quarantined: actions.some((a) => a === "QUARANTINED" || a === "LOCKED") || device.isQuarantined,
        },
      );
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  async reportEvent(device: AuthenticatedDevice, dto: ReportSecurityEventDto) {
    try {
      const result = await this.security.record({
        deviceId: device.id,
        type: dto.type,
        source: "FIELD_APP",
        details: dto.details,
      });
      return appSuccess(
        { en: "Event recorded", bn: "ইভেন্ট রেকর্ড করা হয়েছে" },
        {
          eventUid: result.event.uid,
          action: result.action,
          quarantined: result.action === "QUARANTINED" || result.action === "LOCKED",
        },
      );
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  /** Step 1 — one-time nonce (5 min) the app passes to requestIntegrityToken(). */
  async createIntegrityNonce(device: AuthenticatedDevice) {
    try {
      const nonce = this.crypto.randomToken(32); // base64url, as Play Integrity expects
      await this.redis.set(REDIS_KEYS.integrityNonce(device.uid, nonce), "1", REDIS_FIVE_MINUTES);
      return appSuccess(
        { en: "Nonce created", bn: "নন্স তৈরি হয়েছে" },
        { nonce, expiresInSeconds: REDIS_FIVE_MINUTES },
      );
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  /** Step 2 — decode the token with Google and judge it. */
  async verifyIntegrity(device: AuthenticatedDevice, dto: VerifyIntegrityDto) {
    if (!this.env.PLAY_INTEGRITY_ENABLED) {
      return appSuccess(
        { en: "Integrity check skipped", bn: "ইন্টিগ্রিটি যাচাই বাদ দেওয়া হয়েছে" },
        { passed: true, skipped: true },
      );
    }
    try {
      const packageName = await this.fieldAppPackage(device.orgId);
      if (!packageName) {
        return appBadRequest({
          en: "Field app is not configured",
          bn: "ফিল্ড অ্যাপ কনফিগার করা হয়নি",
        });
      }

      const payload = await this.integrity.decode(packageName, dto.integrityToken);
      const reasons: string[] = [];

      const nonce = payload?.requestDetails?.nonce;
      const nonceOk =
        !!nonce && (await this.redis.getDel(REDIS_KEYS.integrityNonce(device.uid, nonce))) === "1";
      if (!nonceOk) reasons.push("NONCE_INVALID_OR_REUSED");

      if (payload?.requestDetails?.requestPackageName !== packageName) {
        reasons.push("WRONG_PACKAGE");
      }
      const ts = Number(payload?.requestDetails?.timestampMillis ?? 0);
      if (!ts || Date.now() - ts > this.env.PLAY_INTEGRITY_MAX_TOKEN_AGE_MS) {
        reasons.push("TOKEN_TOO_OLD");
      }
      if (payload?.appIntegrity?.appRecognitionVerdict !== "PLAY_RECOGNIZED") {
        reasons.push(`APP_${payload?.appIntegrity?.appRecognitionVerdict ?? "UNKNOWN"}`);
      }
      const deviceVerdicts = payload?.deviceIntegrity?.deviceRecognitionVerdict ?? [];
      if (!deviceVerdicts.includes("MEETS_DEVICE_INTEGRITY")) {
        reasons.push("DEVICE_INTEGRITY_FAILED");
      }

      const passed = reasons.length === 0;
      await this.prisma.devices.update({
        where: { id: device.id },
        data: { lastIntegrityAt: new Date(), lastIntegrityPassed: passed },
      });

      let action: string | null = null;
      // A bad nonce alone is usually a retry/replay bug, not a compromised device.
      const serious = reasons.filter((r) => r !== "NONCE_INVALID_OR_REUSED" && r !== "TOKEN_TOO_OLD");
      if (serious.length) {
        const result = await this.security.record({
          deviceId: device.id,
          type: reasons.some((r) => r.startsWith("APP_") || r === "WRONG_PACKAGE")
            ? "APP_TAMPERED"
            : "INTEGRITY_FAILED",
          source: "FIELD_APP",
          details: {
            reasons,
            appIntegrity: payload?.appIntegrity,
            deviceIntegrity: payload?.deviceIntegrity,
            accountDetails: payload?.accountDetails,
          },
        });
        action = result.action;
      }

      return appSuccess(
        passed
          ? { en: "Integrity check passed", bn: "ইন্টিগ্রিটি যাচাই সফল হয়েছে" }
          : { en: "Integrity check failed", bn: "ইন্টিগ্রিটি যাচাই ব্যর্থ হয়েছে" },
        {
          passed,
          reasons,
          action,
          quarantined: action === "QUARANTINED" || action === "LOCKED" || device.isQuarantined,
        },
      );
    } catch (error) {
      this.logger.error(`Integrity verify failed: ${errorToMessage(error)}`);
      return appServerError(MSG.error, error);
    }
  }

  private async fieldAppPackage(orgId: number): Promise<string | null> {
    const app = await this.prisma.managedApps.findFirst({
      where: { orgId, isFieldApp: true },
      select: { packageName: true },
    });
    return app?.packageName ?? (this.env.FIELD_APP_PACKAGE_NAME || null);
  }
}
