import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AmapiDevice, AmapiOperation } from "@modules/google/amapi.service";
import { DeviceStateService } from "@modules/devices/device-state.service";
import { DeviceCommandsService } from "@modules/devices/device-commands.service";
import { EnrollmentService } from "@modules/enrollment/enrollment.service";
import { SecurityEventsService } from "@modules/security-events/security-events.service";
import { errorToMessage, success } from "@common/utils/response";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult, PaginationQueryDto } from "@common/dto/pagination.dto";

const RISKY_POSTURES = ["AT_RISK", "POTENTIALLY_COMPROMISED"];

/**
 * Processes Google notifications (delivered over Pub/Sub):
 *   ENROLLMENT    → activate the pre-created device
 *   STATUS_REPORT → refresh device state, apps, compliance, posture
 *   COMMAND       → update DeviceCommands status
 * Idempotent: every Pub/Sub messageId is processed at most once.
 */
@Injectable()
export class AmapiNotificationsService {
  private readonly logger = new Logger(AmapiNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly deviceState: DeviceStateService,
    private readonly commands: DeviceCommandsService,
    private readonly enrollment: EnrollmentService,
    private readonly security: SecurityEventsService,
  ) {}

  async handle(messageId: string, notificationType: string, rawData: string) {
    let payload: any = null;
    try {
      payload = rawData ? JSON.parse(rawData) : null;
    } catch {
      payload = { raw: rawData };
    }

    let record: { id: number };
    try {
      record = await this.prisma.amapiNotifications.create({
        data: {
          messageId,
          notificationType,
          resourceName: payload?.name ?? null,
          payload: (payload ?? Prisma.JsonNull) as any,
        },
        select: { id: true },
      });
    } catch (error) {
      if ((error as any)?.code === "P2002") {
        this.logger.debug(`Duplicate Pub/Sub message ${messageId} — skipped`);
        return;
      }
      throw error;
    }

    try {
      switch (notificationType) {
        case "ENROLLMENT":
        case "STATUS_REPORT":
          await this.onDevice(payload as AmapiDevice, notificationType);
          break;
        case "COMMAND":
          await this.commands.applyOperation(payload as AmapiOperation);
          break;
        case "test":
          this.logger.log("Pub/Sub test notification received — wiring works");
          break;
        default:
          this.logger.debug(`Ignoring notification type ${notificationType}`);
      }
      await this.prisma.amapiNotifications.update({
        where: { id: record.id },
        data: { processedAt: new Date() },
      });
    } catch (error) {
      const message = errorToMessage(error) ?? "unknown";
      this.logger.error(`Failed to process ${notificationType} ${messageId}: ${message}`);
      await this.prisma.amapiNotifications.update({
        where: { id: record.id },
        data: { errorMessage: message },
      });
    }
  }

  private async onDevice(device: AmapiDevice, type: string) {
    const applied = await this.deviceState.apply(device);
    if (!applied) return;

    if (type === "ENROLLMENT" || applied.wasPending) {
      await this.enrollment.markUsed(applied.deviceId);
      this.logger.log(`Device #${applied.deviceId} enrolled (${device.name})`);
    }

    if (
      applied.posture &&
      RISKY_POSTURES.includes(applied.posture) &&
      applied.previousPosture !== applied.posture
    ) {
      await this.security.record({
        deviceId: applied.deviceId,
        type: "DEVICE_COMPROMISED",
        source: "AMAPI",
        details: { posture: applied.posture, postureDetails: applied.postureDetails as any },
      });
    }
  }

  /** Debug feed for SUPER_ADMIN. */
  async list(query: PaginationQueryDto & { type?: string }) {
    const pagination = buildPagination(query);
    const where: Prisma.AmapiNotificationsWhereInput = {
      ...(query.type && { notificationType: query.type }),
    };
    const [items, total] = await Promise.all([
      this.prisma.amapiNotifications.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: { id: "desc" },
      }),
      this.prisma.amapiNotifications.count({ where }),
    ]);
    return success(
      "AMAPI notifications",
      new PaginatedResult(items, total, { page: pagination.page, limit: pagination.take }),
    );
  }
}
