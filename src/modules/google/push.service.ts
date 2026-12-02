import { Injectable, Logger } from "@nestjs/common";
import { fcm_v1, google } from "googleapis";
import * as fs from "fs";
import * as path from "path";
import { PrismaService } from "@/prisma/prisma.service";
import { Environment } from "@common/utils/env.util";
import { errorToMessage } from "@common/utils/response";

/**
 * Wakes Manush Shield agents through Firebase Cloud Messaging (FCM HTTP v1).
 *
 * The push carries no policy or command — only "check in now". The agent then
 * calls POST /agent/checkin as usual, so a lost or delayed push never loses
 * anything: the 15-minute background check-in still picks the change up.
 *
 * Auth: the same service account as AMAPI (GOOGLE_APPLICATION_CREDENTIALS),
 * which needs the "Firebase Cloud Messaging API Admin" role.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private client: fcm_v1.Fcm | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly env: Environment,
  ) {}

  isConfigured(): boolean {
    const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    return this.env.AGENT_PUSH_ENABLED && !!keyFile && fs.existsSync(path.resolve(keyFile));
  }

  private api(): fcm_v1.Fcm {
    if (this.client) return this.client;
    const auth = new google.auth.GoogleAuth({
      keyFile: path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS!),
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
    });
    this.client = google.fcm({ version: "v1", auth });
    return this.client;
  }

  /**
   * Fire-and-forget: never throws, never blocks the admin's request for long.
   * Returns true when Google accepted the message.
   */
  async wakeDevice(deviceId: number, reason: string): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const device = await this.prisma.devices.findUnique({
      where: { id: deviceId },
      select: { provider: true, status: true, pushToken: true },
    });
    if (!device || device.provider !== "AGENT" || device.status === "DELETED" || !device.pushToken) return false;

    try {
      await this.api().projects.messages.send({
        parent: `projects/${this.env.FCM_PROJECT_ID}`,
        requestBody: {
          message: {
            token: device.pushToken,
            // Data-only + HIGH priority: delivered in Doze, handled silently by the agent.
            data: { type: "SYNC", reason },
            android: { priority: "HIGH", ttl: "600s", collapseKey: "manush-shield-sync" },
          },
        },
      });
      return true;
    } catch (error) {
      const message = errorToMessage(error) ?? "unknown";
      const code = (error as any)?.response?.data?.error?.details?.[0]?.errorCode;
      if (code === "UNREGISTERED" || /not a valid FCM registration token|Requested entity was not found/i.test(message)) {
        // App reinstalled / data cleared — the agent sends a fresh token at its next check-in.
        await this.prisma.devices.update({ where: { id: deviceId }, data: { pushToken: null } }).catch(() => undefined);
        this.logger.warn(`Push token of device #${deviceId} is no longer valid — cleared`);
      } else {
        this.logger.warn(`Push to device #${deviceId} failed: ${message}`);
      }
      return false;
    }
  }

  /** Background fan-out; doesn't delay the caller. */
  wakeDeviceLater(deviceId: number, reason: string) {
    void this.wakeDevice(deviceId, reason);
  }
}
