import { Injectable, Logger } from "@nestjs/common";
import { DeviceCommandStatus, DeviceCommandType, Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import {
  AmapiCommand,
  AmapiOperation,
  AmapiService,
} from "@modules/google/amapi.service";
import { PushService } from "@modules/google/push.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import {
  badRequest,
  errorToMessage,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { assertSameOrg } from "@common/utils/tenant.util";
import { generateUid } from "@common/utils/uid.util";
import { IssueCommandDto } from "./dto/devices.dto";

/** Agent devices can't run these yet (they need an escrowed reset-password token). */
const AGENT_UNSUPPORTED: DeviceCommandType[] = [
  DeviceCommandType.RESET_PASSWORD,
];

/**
 * Remote actions (lock, reboot, reset password, lost mode, clear app data).
 *
 *  - AMAPI devices: sent to Google now; status from the COMMAND notification.
 *  - AGENT devices: queued as PENDING; the agent receives them in its next
 *    check-in response and reports the result (POST /agent/commands/:uid/result).
 */
@Injectable()
export class DeviceCommandsService {
  private readonly logger = new Logger(DeviceCommandsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly amapi: AmapiService,
    private readonly push: PushService,
    private readonly actionLogger: ActionLogger,
  ) {}

  async issueFromAdmin(
    deviceId: number,
    dto: IssueCommandDto,
    issuer: AuthenticatedUser,
  ) {
    try {
      const device = await this.prisma.devices.findUnique({
        where: { id: deviceId },
        include: { orgInfo: { select: { name: true } } },
      });
      if (!device) return notFound(`Device #${deviceId} not found`);
      assertSameOrg(issuer, device.orgId);
      if (!isEnrolled(device) || device.status === "DELETED") {
        return badRequest("Device is not enrolled");
      }
      if (dto.type === DeviceCommandType.WIPE) {
        return badRequest("Use the Wipe action (it asks for your password)");
      }
      if (device.provider === "AGENT" && AGENT_UNSUPPORTED.includes(dto.type)) {
        return badRequest(
          `${dto.type} is not supported by the Manush Shield agent yet`,
        );
      }
      const command = await this.issue(
        deviceId,
        dto,
        issuer.id,
        device.orgInfo.name,
      );
      await this.actionLogger.logAction(
        {
          referenceId: deviceId,
          referenceType: "DEVICE",
          action: `COMMAND_${dto.type}`,
          context: "DeviceCommandsService.issueFromAdmin",
          orgId: device.orgId,
        },
        issuer,
      );
      return success(
        device.provider === "AGENT"
          ? `${dto.type} queued — runs at the agent's next check-in`
          : `${dto.type} sent`,
        command,
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError(
        `Failed to send command: ${errorToMessage(error)}`,
        error,
      );
    }
  }

  /** Core — also used by the security rules engine (issuedById = null). Throws on failure. */
  async issue(
    deviceId: number,
    dto: IssueCommandDto,
    issuedById: number | null,
    orgName?: string,
  ) {
    const device = await this.prisma.devices.findUniqueOrThrow({
      where: { id: deviceId },
    });
    if (!isEnrolled(device)) throw new Error("Device is not enrolled");

    if (device.provider === "AGENT") {
      // The agent needs the real payload (lost-mode message, packages) — nothing secret is accepted for agents.
      const queued = await this.prisma.deviceCommands.create({
        data: {
          uid: generateUid(),
          deviceId,
          type: dto.type,
          payload: {
            ...dto,
            ...(orgName && { organization: orgName }),
          } as Prisma.InputJsonValue,
          issuedById,
        },
      });
      this.push.wakeDeviceLater(deviceId, `command:${dto.type}`);
      return queued;
    }

    const record = await this.prisma.deviceCommands.create({
      data: {
        uid: generateUid(),
        deviceId,
        type: dto.type,
        payload: redactPayload(dto) as Prisma.InputJsonValue,
        issuedById,
      },
    });

    try {
      const operation = await this.amapi.issueCommand(
        device.amapiName!,
        this.toAmapiCommand(dto, orgName),
      );
      return this.prisma.deviceCommands.update({
        where: { id: record.id },
        data: {
          operationName: operation.name ?? null,
          ...this.statusFrom(operation),
        },
      });
    } catch (error) {
      await this.prisma.deviceCommands.update({
        where: { id: record.id },
        data: {
          status: DeviceCommandStatus.FAILED,
          errorMessage: errorToMessage(error),
          completedAt: new Date(),
        },
      });
      throw error;
    }
  }

  async list(deviceId: number, issuer: AuthenticatedUser) {
    const device = await this.prisma.devices.findUnique({
      where: { id: deviceId },
    });
    if (!device) return notFound(`Device #${deviceId} not found`);
    assertSameOrg(issuer, device.orgId);
    const commands = await this.prisma.deviceCommands.findMany({
      where: { deviceId },
      orderBy: { id: "desc" },
      take: 100,
      include: { issuedByInfo: { select: { id: true, name: true } } },
    });
    return success("Device commands", commands);
  }

  /** Poll Google for the operation's status (fallback when Pub/Sub is off). */
  async refresh(commandId: number, issuer: AuthenticatedUser) {
    try {
      const command = await this.prisma.deviceCommands.findUnique({
        where: { id: commandId },
        include: { deviceInfo: { select: { orgId: true } } },
      });
      if (!command) return notFound(`Command #${commandId} not found`);
      assertSameOrg(issuer, command.deviceInfo.orgId);
      if (!command.operationName) {
        return badRequest(
          "Agent commands update themselves when the agent reports back",
        );
      }

      const operation = await this.amapi.getOperation(command.operationName);
      const updated = await this.applyOperation(operation);
      return success("Command status refreshed", updated ?? command);
    } catch (error) {
      rethrowHttp(error);
      return serverError(
        `Failed to refresh command: ${errorToMessage(error)}`,
        error,
      );
    }
  }

  /** COMMAND notification (or refresh) → update our row. */
  async applyOperation(operation: AmapiOperation) {
    if (!operation?.name) return null;
    const command = await this.prisma.deviceCommands.findUnique({
      where: { operationName: operation.name },
    });
    if (!command) return null;
    return this.prisma.deviceCommands.update({
      where: { id: command.id },
      data: this.statusFrom(operation),
    });
  }

  private statusFrom(
    operation: AmapiOperation,
  ): Prisma.DeviceCommandsUpdateInput {
    if (operation.error) {
      return {
        status: DeviceCommandStatus.FAILED,
        errorMessage:
          operation.error.message ?? `error code ${operation.error.code}`,
        completedAt: new Date(),
      };
    }
    if (operation.done) {
      return { status: DeviceCommandStatus.SUCCEEDED, completedAt: new Date() };
    }
    return { status: DeviceCommandStatus.PENDING };
  }

  private toAmapiCommand(dto: IssueCommandDto, orgName?: string): AmapiCommand {
    switch (dto.type) {
      case DeviceCommandType.LOCK:
        return { type: "LOCK" };
      case DeviceCommandType.REBOOT:
        return { type: "REBOOT" };
      case DeviceCommandType.RESET_PASSWORD:
        return {
          type: "RESET_PASSWORD",
          newPassword: dto.newPassword ?? "",
          resetPasswordFlags: ["LOCK_NOW"],
        };
      case DeviceCommandType.START_LOST_MODE:
        return {
          type: "START_LOST_MODE",
          startLostModeParams: {
            lostMessage: { defaultMessage: dto.lostMessage },
            ...(dto.lostPhoneNumber && {
              lostPhoneNumber: { defaultMessage: dto.lostPhoneNumber },
            }),
            ...(dto.lostEmailAddress && {
              lostEmailAddress: dto.lostEmailAddress,
            }),
            ...(orgName && { lostOrganization: { defaultMessage: orgName } }),
          },
        };
      case DeviceCommandType.STOP_LOST_MODE:
        return { type: "STOP_LOST_MODE", stopLostModeParams: {} };
      case DeviceCommandType.CLEAR_APP_DATA:
        return {
          type: "CLEAR_APP_DATA",
          clearAppsDataParams: { packageNames: dto.packageNames ?? [] },
        };
      case DeviceCommandType.WIPE:
        throw new Error(
          "AMAPI devices are wiped through devices.delete, not a command",
        );
    }
  }
}

/** AMAPI: Google knows the device · AGENT: the agent has enrolled. */
export function isEnrolled(device: {
  provider: string;
  amapiName: string | null;
  enrolledAt: Date | null;
}) {
  return device.provider === "AGENT" ? !!device.enrolledAt : !!device.amapiName;
}

function redactPayload(dto: IssueCommandDto) {
  return {
    ...dto,
    ...(dto.newPassword !== undefined && { newPassword: "***" }),
  };
}
