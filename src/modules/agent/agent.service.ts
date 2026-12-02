import { Injectable, Logger } from "@nestjs/common";
import { DeviceStatus, Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { PolicySyncService } from "@modules/policies/policy-sync.service";
import { withDefaults } from "@modules/policies/policy-compiler";
import { PolicyConfigDto } from "@modules/policies/dto/policy-config.dto";
import { SecurityEventsService } from "@modules/security-events/security-events.service";
import { AuthenticatedDevice } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { CryptoService } from "@common/utils/crypto.util";
import { Environment } from "@common/utils/env.util";
import { normalizeEnrollmentCode } from "@common/utils/uid.util";
import {
  appBadRequest,
  appNotFound,
  appServerError,
  appSuccess,
  errorToMessage,
} from "@common/utils/response";
import {
  AgentCheckinDto,
  AgentCommandResultDto,
  AgentDeviceInfoDto,
  AgentSecurityEventDto,
  EnrollAgentDto,
} from "./dto/agent.dto";

const MSG = {
  error: { en: "Something went wrong, please try again", bn: "কিছু একটা সমস্যা হয়েছে, আবার চেষ্টা করুন" },
  badCode: {
    en: "Enrollment code is invalid, used or expired",
    bn: "এনরোলমেন্ট কোডটি সঠিক নয়, ব্যবহৃত বা মেয়াদোত্তীর্ণ",
  },
};

/** Max commands handed out per check-in. */
const COMMAND_BATCH = 20;

/**
 * Endpoints the MANUSH SHIELD AGENT calls (provider = AGENT).
 *
 *   enroll  → code → device credentials (x-device-id / x-device-secret)
 *   checkin → report state, receive { policyVersion, commands }
 *   policy  → compiled AgentPolicy, applied with DevicePolicyManager
 *   commands/:uid/result, security-events
 *
 * Locations go to the existing /mobile/device/locations endpoint (same credentials).
 */
@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly policySync: PolicySyncService,
    private readonly security: SecurityEventsService,
    private readonly crypto: CryptoService,
    private readonly env: Environment,
    private readonly actionLogger: ActionLogger,
  ) {}

  async enroll(dto: EnrollAgentDto) {
    try {
      const code = normalizeEnrollmentCode(dto.enrollmentCode);
      const token = await this.prisma.enrollmentTokens.findUnique({
        where: { value: code },
        include: { deviceInfo: true, orgInfo: { select: { name: true } } },
      });
      if (
        !token ||
        token.provider !== "AGENT" ||
        token.status !== "ACTIVE" ||
        token.expiresAt < new Date() ||
        token.deviceInfo.status === DeviceStatus.DELETED
      ) {
        return appBadRequest(MSG.badCode);
      }

      // Claim atomically — two phones racing with the same code: only one wins.
      const claimed = await this.prisma.enrollmentTokens.updateMany({
        where: { id: token.id, status: "ACTIVE" },
        data: { status: "USED", usedAt: new Date() },
      });
      if (claimed.count !== 1) return appBadRequest(MSG.badCode);

      const device = await this.prisma.devices.update({
        where: { id: token.deviceId },
        data: {
          status: DeviceStatus.ACTIVE,
          provider: "AGENT",
          managementMode: dto.managementMode,
          enrolledAt: new Date(),
          lastCheckinAt: new Date(),
          lastStatusReportAt: new Date(),
          desiredPolicyVersion: token.deviceInfo.desiredPolicyVersion ?? 1,
          ...deviceInfoData(dto.device),
        },
      });

      await this.actionLogger.logAction(
        {
          referenceId: device.id,
          referenceType: "DEVICE",
          action: "AGENT_ENROLLED",
          context: "AgentService.enroll",
          description: `${dto.device.brand ?? ""} ${dto.device.model ?? ""} enrolled as ${dto.managementMode}`.trim(),
          orgId: device.orgId,
        },
        null,
      );
      this.logger.log(`Agent enrolled device #${device.id} (${device.uid}) as ${dto.managementMode}`);

      return appSuccess(
        { en: "Device enrolled", bn: "ডিভাইস এনরোল হয়েছে" },
        {
          deviceUid: device.uid,
          deviceSecret: this.crypto.decrypt(device.deviceSecretEnc),
          organization: token.orgInfo.name,
          label: device.label,
          assignedTo: device.assignedTo,
          policyVersion: device.desiredPolicyVersion,
          checkinIntervalMinutes: this.env.AGENT_CHECKIN_MINUTES,
        },
      );
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  async checkin(identity: AuthenticatedDevice, dto: AgentCheckinDto) {
    try {
      const device = await this.prisma.devices.findUniqueOrThrow({
        where: { id: identity.id },
        include: { policyInfo: { select: { config: true } } },
      });

      const data: Prisma.DevicesUpdateInput = {
        lastCheckinAt: new Date(),
        lastStatusReportAt: new Date(),
        ...(dto.device && deviceInfoData(dto.device)),
        ...(dto.state && { agentState: dto.state as Prisma.InputJsonValue }),
        ...(dto.pushToken && { pushToken: dto.pushToken }),
      };
      if (dto.appliedPolicyVersion !== undefined) {
        const failures = dto.policyFailures ?? [];
        data.appliedPolicyVersion = dto.appliedPolicyVersion;
        data.lastPolicySyncAt = new Date();
        data.policyCompliant = failures.length === 0;
        data.nonComplianceDetails = failures.length ? (failures as any) : Prisma.JsonNull;
      }
      await this.prisma.devices.update({ where: { id: device.id }, data });

      if (dto.apps) await this.replaceInventory(device.id, dto.apps);

      // Server-side rule: developer options on while the policy forbids them.
      const config = withDefaults(device.policyInfo?.config as unknown as PolicyConfigDto);
      const debugAgent =
        device.isTestDevice || (dto.state?.debugBuild === true && this.env.AGENT_ALLOW_DEBUG_BUILDS);
      if (
        dto.state?.developerOptionsEnabled === true &&
        config.restrictions?.developerOptionsDisabled &&
        !debugAgent
      ) {
        await this.security
          .record({
            deviceId: device.id,
            type: "DEV_OPTIONS_ENABLED",
            source: "AGENT",
            details: { adbEnabled: dto.state.adbEnabled ?? null },
          })
          .catch((e) => this.logger.warn(`DEV_OPTIONS event failed: ${errorToMessage(e)}`));
      }

      const commands = await this.takePendingCommands(device.id);
      const fresh = await this.prisma.devices.findUniqueOrThrow({
        where: { id: device.id },
        select: { desiredPolicyVersion: true, isQuarantined: true, status: true },
      });

      return appSuccess(
        { en: "Checked in", bn: "চেক-ইন সম্পন্ন" },
        {
          policyVersion: fresh.desiredPolicyVersion ?? 1,
          isQuarantined: fresh.isQuarantined,
          commands,
          checkinIntervalMinutes: this.env.AGENT_CHECKIN_MINUTES,
          serverTime: new Date().toISOString(),
        },
      );
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  async policy(identity: AuthenticatedDevice) {
    try {
      if (!identity.policyId) {
        return appNotFound({ en: "No policy assigned", bn: "কোনো পলিসি নির্ধারণ করা নেই" });
      }
      const policy = await this.policySync.compileAgentForDevice(identity.id);
      return appSuccess({ en: "Policy", bn: "পলিসি" }, policy);
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  async commandResult(identity: AuthenticatedDevice, uid: string, dto: AgentCommandResultDto) {
    try {
      const command = await this.prisma.deviceCommands.findUnique({ where: { uid } });
      if (!command || command.deviceId !== identity.id) {
        return appNotFound({ en: "Command not found", bn: "কমান্ড পাওয়া যায়নি" });
      }
      await this.prisma.deviceCommands.update({
        where: { id: command.id },
        data: {
          status: dto.status,
          errorMessage: dto.status === "FAILED" ? (dto.error ?? "Failed on device") : null,
          completedAt: new Date(),
        },
      });
      return appSuccess({ en: "Result saved", bn: "ফলাফল সংরক্ষিত" });
    } catch (error) {
      return appServerError(MSG.error, error);
    }
  }

  async securityEvent(identity: AuthenticatedDevice, dto: AgentSecurityEventDto) {
    try {
      const result = await this.security.record({
        deviceId: identity.id,
        type: dto.type,
        source: "AGENT",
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

  /**
   * Pending commands for this check-in. WIPE is final: the phone can't report
   * after a factory reset, so it is marked done and the device retired now.
   */
  private async takePendingCommands(deviceId: number) {
    const pending = await this.prisma.deviceCommands.findMany({
      where: { deviceId, status: "PENDING" },
      orderBy: { id: "asc" },
      take: COMMAND_BATCH,
      select: { uid: true, type: true, payload: true, createdAt: true, id: true },
    });

    const wipe = pending.find((c) => c.type === "WIPE");
    if (wipe) {
      await this.prisma.$transaction([
        this.prisma.deviceCommands.update({
          where: { id: wipe.id },
          data: { status: "SUCCEEDED", completedAt: new Date() },
        }),
        this.prisma.devices.update({
          where: { id: deviceId },
          data: { status: DeviceStatus.DELETED, isQuarantined: false },
        }),
        this.prisma.enrollmentTokens.updateMany({
          where: { deviceId, status: "ACTIVE" },
          data: { status: "REVOKED" },
        }),
      ]);
      this.logger.warn(`Device #${deviceId} received WIPE — marked DELETED`);
      // Nothing else matters once the phone is wiping.
      return [{ uid: wipe.uid, type: wipe.type, payload: wipe.payload, createdAt: wipe.createdAt }];
    }
    return pending.map(({ id: _id, ...c }) => c);
  }

  private async replaceInventory(deviceId: number, apps: NonNullable<AgentCheckinDto["apps"]>) {
    const now = new Date();
    const unique = new Map(apps.map((a) => [a.packageName, a]));
    await this.prisma.$transaction([
      this.prisma.deviceApplications.deleteMany({ where: { deviceId } }),
      this.prisma.deviceApplications.createMany({
        data: [...unique.values()].map((a) => ({
          deviceId,
          packageName: a.packageName,
          displayName: a.displayName ?? null,
          versionName: a.versionName ?? null,
          versionCode: a.versionCode ?? null,
          state: a.hidden ? "HIDDEN" : "INSTALLED",
          source: a.system ? "SYSTEM_APP" : "USER_INSTALLED",
          reportedAt: now,
        })),
      }),
    ]);
  }
}

function deviceInfoData(info: AgentDeviceInfoDto): Prisma.DevicesUpdateInput {
  return {
    ...(info.manufacturer !== undefined && { manufacturer: info.manufacturer }),
    ...(info.brand !== undefined && { brand: info.brand }),
    ...(info.model !== undefined && { model: info.model }),
    ...(info.androidVersion !== undefined && { androidVersion: info.androidVersion }),
    ...(info.apiLevel !== undefined && { apiLevel: info.apiLevel }),
    ...(info.securityPatchLevel !== undefined && { securityPatchLevel: info.securityPatchLevel }),
    ...(info.serialNumber && { serialNumber: info.serialNumber }),
    ...(info.batteryLevel !== undefined && { batteryLevel: info.batteryLevel }),
    ...(info.agentVersionName !== undefined && { agentVersionName: info.agentVersionName }),
    ...(info.agentVersionCode !== undefined && { agentVersionCode: info.agentVersionCode }),
  };
}
