import { Injectable, Logger } from "@nestjs/common";
import { DeviceStatus, Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AmapiService } from "@modules/google/amapi.service";
import { PushService } from "@modules/google/push.service";
import { AuthenticationService } from "@modules/authentication/authentication.service";
import { PolicySyncService } from "@modules/policies/policy-sync.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  errorToMessage,
  forbidden,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { assertSameOrg, resolveOrgFilter } from "@common/utils/tenant.util";
import { ONE_HOUR } from "@common/constants";
import {
  cannotHideReason,
  hiddenByPolicy,
} from "@modules/policies/app-visibility";
import { Environment } from "@common/utils/env.util";
import { PolicyConfigDto } from "@modules/policies/dto/policy-config.dto";
import { DeviceCommandsService, isEnrolled } from "./device-commands.service";
import { DeviceStateService } from "./device-state.service";
import {
  GetDevicesQueryDto,
  GetLocationsQueryDto,
  QuarantineDeviceDto,
  UpdateDeviceDto,
  WipeDeviceDto,
} from "./dto/devices.dto";

/** Never expose the encrypted secret. */
const DEVICE_LIST_SELECT = {
  id: true,
  uid: true,
  orgId: true,
  status: true,
  provider: true,
  label: true,
  assignedTo: true,
  employeeCode: true,
  brand: true,
  model: true,
  serialNumber: true,
  androidVersion: true,
  batteryLevel: true,
  policyCompliant: true,
  devicePosture: true,
  desiredPolicyVersion: true,
  appliedPolicyVersion: true,
  isQuarantined: true,
  isTestDevice: true,
  fieldAppVersionCode: true,
  fieldAppVersionName: true,
  lastStatusReportAt: true,
  lastLocationAt: true,
  lastLatitude: true,
  lastLongitude: true,
  enrolledAt: true,
  lastCheckinAt: true,
  agentVersionName: true,
  createdAt: true,
  policyInfo: { select: { id: true, name: true } },
} satisfies Prisma.DevicesSelect;

@Injectable()
export class DevicesService {
  private readonly logger = new Logger(DevicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly amapi: AmapiService,
    private readonly push: PushService,
    private readonly auth: AuthenticationService,
    private readonly policySync: PolicySyncService,
    private readonly commands: DeviceCommandsService,
    private readonly state: DeviceStateService,
    private readonly actionLogger: ActionLogger,
    private readonly env: Environment,
  ) {}

  async findAll(query: GetDevicesQueryDto, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      const pagination = buildPagination(query);
      const where: Prisma.DevicesWhereInput = {
        ...(orgId !== undefined && { orgId }),
        ...(query.status
          ? { status: query.status }
          : { status: { not: DeviceStatus.DELETED } }),
        ...(query.policyId && { policyId: query.policyId }),
        ...(query.isQuarantined !== undefined && {
          isQuarantined: query.isQuarantined,
        }),
        ...(query.compliant !== undefined && {
          policyCompliant: query.compliant,
        }),
        ...(query.offlineHours && {
          lastStatusReportAt: {
            lt: new Date(Date.now() - query.offlineHours * ONE_HOUR),
          },
        }),
        ...(query.search && {
          OR: [
            { label: { contains: query.search, mode: "insensitive" } },
            { assignedTo: { contains: query.search, mode: "insensitive" } },
            { employeeCode: { contains: query.search, mode: "insensitive" } },
            { serialNumber: { contains: query.search, mode: "insensitive" } },
            { imei: { contains: query.search } },
            { model: { contains: query.search, mode: "insensitive" } },
          ],
        }),
      };
      const [items, total] = await Promise.all([
        this.prisma.devices.findMany({
          where,
          select: DEVICE_LIST_SELECT,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: { id: "desc" },
        }),
        this.prisma.devices.count({ where }),
      ]);
      return success(
        "Devices",
        new PaginatedResult(
          items.map((d) => ({ ...d, policySynced: isPolicySynced(d) })),
          total,
          { page: pagination.page, limit: pagination.take },
        ),
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch devices", error);
    }
  }

  /** Dashboard counters. */
  async summary(query: { orgId?: number }, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      const base: Prisma.DevicesWhereInput = {
        ...(orgId !== undefined && { orgId }),
        status: { not: DeviceStatus.DELETED },
      };
      const offlineSince = new Date(Date.now() - 24 * ONE_HOUR);
      const [
        byStatus,
        nonCompliant,
        quarantined,
        offline,
        compromised,
        openEvents,
      ] = await Promise.all([
        this.prisma.devices.groupBy({
          by: ["status"],
          where: base,
          _count: { _all: true },
        }),
        this.prisma.devices.count({
          where: { ...base, policyCompliant: false },
        }),
        this.prisma.devices.count({ where: { ...base, isQuarantined: true } }),
        this.prisma.devices.count({
          where: {
            ...base,
            status: DeviceStatus.ACTIVE,
            lastStatusReportAt: { lt: offlineSince },
          },
        }),
        this.prisma.devices.count({
          where: {
            ...base,
            devicePosture: { in: ["AT_RISK", "POTENTIALLY_COMPROMISED"] },
          },
        }),
        this.prisma.securityEvents.count({
          where: { ...(orgId !== undefined && { orgId }), isResolved: false },
        }),
      ]);
      return success("Device summary", {
        byStatus: Object.fromEntries(
          byStatus.map((s) => [s.status, s._count._all]),
        ),
        nonCompliant,
        quarantined,
        offlineOver24h: offline,
        compromised,
        openSecurityEvents: openEvents,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to build summary", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const device = await this.prisma.devices.findUnique({
      where: { id },
      select: {
        ...DEVICE_LIST_SELECT,
        amapiName: true,
        amapiPolicyName: true,
        managementMode: true,
        agentVersionCode: true,
        agentState: true,
        pushToken: true,
        imei: true,
        manufacturer: true,
        apiLevel: true,
        securityPatchLevel: true,
        hardwareInfo: true,
        softwareInfo: true,
        networkInfo: true,
        nonComplianceDetails: true,
        lastPolicyPushAt: true,
        lastPolicySyncAt: true,
        lastIntegrityAt: true,
        lastIntegrityPassed: true,
        quarantinedAt: true,
        quarantineReason: true,
        _count: { select: { applications: true, securityEvents: true } },
        // Lets the panel reopen the code / QR of a device that hasn't enrolled yet
        enrollmentTokens: {
          where: { status: "ACTIVE" },
          orderBy: { id: "desc" },
          take: 1,
          select: { id: true, provider: true, expiresAt: true },
        },
        securityEvents: {
          orderBy: { id: "desc" },
          take: 10,
          select: {
            id: true,
            type: true,
            severity: true,
            actionTaken: true,
            isResolved: true,
            createdAt: true,
          },
        },
        commands: {
          orderBy: { id: "desc" },
          take: 10,
          select: {
            id: true,
            type: true,
            status: true,
            errorMessage: true,
            createdAt: true,
          },
        },
      },
    });
    if (!device) return notFound(`Device #${id} not found`);
    assertSameOrg(issuer, device.orgId);
    // The FCM token itself never leaves the backend — only whether push works.
    const { pushToken, ...rest } = device;
    return success("Device", {
      ...rest,
      pushConnected: !!pushToken,
      pushConfigured: this.push.isConfigured(),
      policySynced: isPolicySynced(device),
    });
  }

  async update(id: number, dto: UpdateDeviceDto, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);

      const policyChanged =
        dto.policyId !== undefined && dto.policyId !== device.policyId;
      if (policyChanged) {
        const policy = await this.prisma.policies.findUnique({
          where: { id: dto.policyId },
        });
        if (!policy || policy.orgId !== device.orgId) {
          return badRequest("Policy not found in this organization");
        }
      }

      await this.prisma.devices.update({ where: { id }, data: dto });

      let sync: unknown = null;
      if (policyChanged && device.status !== DeviceStatus.DELETED) {
        try {
          sync = await this.policySync.syncDevice(id);
        } catch (error) {
          sync = { error: errorToMessage(error) };
        }
      }
      await this.log(id, device.orgId, "UPDATE", issuer, { ...dto });
      const fresh = await this.findOne(id, issuer);
      return success("Device updated", {
        device: "data" in fresh ? fresh.data : null,
        sync,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to update device", error);
    }
  }

  async applications(id: number, issuer: AuthenticatedUser) {
    const device = await this.prisma.devices.findUnique({
      where: { id },
      select: {
        orgId: true,
        policyInfo: {
          select: {
            config: true,
            apps: {
              select: {
                installType: true,
                managedAppInfo: {
                  select: { packageName: true, isActive: true },
                },
              },
            },
          },
        },
      },
    });
    if (!device) return notFound(`Device #${id} not found`);
    assertSameOrg(issuer, device.orgId);
    const apps = await this.prisma.deviceApplications.findMany({
      where: { deviceId: id },
      orderBy: { packageName: "asc" },
    });
    const config = device.policyInfo
      ?.config as unknown as PolicyConfigDto | null;
    const policyApps = device.policyInfo?.apps ?? [];
    const agentPackage = this.env.AGENT_ADMIN_COMPONENT.split("/")[0];

    return success(
      "Installed applications",
      apps.map((a) => ({
        ...a,
        // What the policy wants; `state` is what the phone last reported (HIDDEN / INSTALLED)
        shouldBeHidden: hiddenByPolicy(
          a.packageName,
          (a.source ?? "").includes("SYSTEM"),
          config,
          policyApps,
        ),
        canHide: !cannotHideReason(a.packageName, agentPackage),
      })),
    );
  }

  async locations(
    id: number,
    query: GetLocationsQueryDto,
    issuer: AuthenticatedUser,
  ) {
    const device = await this.prisma.devices.findUnique({
      where: { id },
      select: { orgId: true },
    });
    if (!device) return notFound(`Device #${id} not found`);
    assertSameOrg(issuer, device.orgId);
    const points = await this.prisma.deviceLocations.findMany({
      where: {
        deviceId: id,
        ...(query.flaggedOnly && {
          OR: [{ isFlagged: true }, { isMocked: true }],
        }),
        ...((query.from || query.to) && {
          recordedAt: {
            ...(query.from && { gte: new Date(query.from) }),
            ...(query.to && { lte: new Date(query.to) }),
          },
        }),
      },
      orderBy: { recordedAt: "desc" },
      take: query.limit ?? 1000,
    });
    return success("Locations", points);
  }

  /** Manual re-push (e.g. after a failed sync). */
  async syncPolicy(id: number, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      if (device.status === DeviceStatus.DELETED)
        return badRequest("Device is deleted");
      const result = await this.policySync.syncDevice(id);
      return success("Policy pushed", result);
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Policy push failed: ${errorToMessage(error)}`, error);
    }
  }

  /** Agent: ask the phone to check in right now (FCM push). */
  async ping(id: number, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      if (device.provider !== "AGENT")
        return badRequest("Sync now is for Manush Shield agent devices");
      if (!this.push.isConfigured())
        return badRequest(
          "Push is not configured on the backend (AGENT_PUSH_ENABLED / Firebase)",
        );
      if (!device.pushToken) {
        return badRequest(
          "This phone hasn't registered for push yet — open the Manush Shield app once (needs an agent with push support)",
        );
      }
      const sent = await this.push.wakeDevice(id, "manual");
      return sent
        ? success(
            "Sync request sent — the phone checks in within a few seconds",
          )
        : badRequest("Firebase rejected the push — see the backend log");
    } catch (error) {
      rethrowHttp(error);
      return serverError(
        `Sync request failed: ${errorToMessage(error)}`,
        error,
      );
    }
  }

  /** Pull the latest state from Google (fallback when Pub/Sub is off). */
  async refresh(id: number, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      if (device.provider === "AGENT") {
        // Nothing to pull — the agent pushes its state on every check-in.
        return this.findOne(id, issuer);
      }
      if (!device.amapiName) return badRequest("Device has not enrolled yet");
      const remote = await this.amapi.getDevice(device.amapiName);
      await this.state.apply(remote);
      return this.findOne(id, issuer);
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Refresh failed: ${errorToMessage(error)}`, error);
    }
  }

  async quarantineFromAdmin(
    id: number,
    dto: QuarantineDeviceDto,
    issuer: AuthenticatedUser,
  ) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      const result = await this.quarantine(id, dto.reason, {
        lock: !!dto.lock,
        issuedById: issuer.id,
      });
      await this.log(id, device.orgId, "QUARANTINE", issuer, {
        reason: dto.reason,
      });
      return success("Device quarantined — locked to the field app", result);
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Quarantine failed: ${errorToMessage(error)}`, error);
    }
  }

  async releaseFromAdmin(id: number, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      if (!device.isQuarantined) return badRequest("Device is not quarantined");
      const sync = await this.release(id);
      await this.log(id, device.orgId, "RELEASE_QUARANTINE", issuer);
      return success("Device released from quarantine", sync);
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Release failed: ${errorToMessage(error)}`, error);
    }
  }

  /**
   * Core quarantine — also used by the security rules engine.
   * Sets the flag and re-pushes the device policy with the quarantine overlay
   * (field app → KIOSK, everything else BLOCKED). Idempotent.
   */
  async quarantine(
    deviceId: number,
    reason: string,
    options: { lock?: boolean; issuedById?: number | null } = {},
  ) {
    const device = await this.prisma.devices.findUniqueOrThrow({
      where: { id: deviceId },
    });
    if (!device.isQuarantined) {
      await this.prisma.devices.update({
        where: { id: deviceId },
        data: {
          isQuarantined: true,
          quarantinedAt: new Date(),
          quarantineReason: reason,
        },
      });
    }
    let sync: unknown = null;
    if (device.status !== DeviceStatus.DELETED && device.policyId) {
      sync = await this.policySync.syncDevice(deviceId);
    }
    if (options.lock && isEnrolled(device)) {
      try {
        await this.commands.issue(
          deviceId,
          { type: "LOCK" },
          options.issuedById ?? null,
        );
      } catch (error) {
        this.logger.warn(
          `Quarantine LOCK failed for #${deviceId}: ${errorToMessage(error)}`,
        );
      }
    }
    return { alreadyQuarantined: device.isQuarantined, sync };
  }

  async release(deviceId: number) {
    await this.prisma.devices.update({
      where: { id: deviceId },
      data: {
        isQuarantined: false,
        quarantinedAt: null,
        quarantineReason: null,
      },
    });
    return this.policySync.syncDevice(deviceId);
  }

  /**
   * FACTORY RESET. Requires the admin's own password. Irreversible:
   * Google deletes the device from the enterprise and wipes it.
   */
  async wipe(id: number, dto: WipeDeviceDto, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      if (device.status === DeviceStatus.DELETED)
        return badRequest("Device is already deleted");

      const ok = await this.auth.verifyPassword(issuer.id, dto.password);
      if (!ok) return forbidden("Password is incorrect");

      if (device.provider === "AGENT" && device.enrolledAt) {
        // Queued: the agent receives WIPE at its next check-in; the device is
        // marked DELETED at that moment (it can't report back after a factory reset).
        await this.commands.issue(
          id,
          { type: "WIPE", ...(dto.reason && { lostMessage: dto.reason }) },
          issuer.id,
        );
        await this.log(id, device.orgId, "WIPE", issuer, {
          reason: dto.reason ?? null,
          queued: true,
        });
        return success(
          "Wipe queued — the phone factory-resets at the agent's next check-in",
        );
      }

      if (device.amapiName) {
        await this.amapi.deleteDevice(device.amapiName, dto.reason);
      }
      await this.prisma.devices.update({
        where: { id },
        data: { status: DeviceStatus.DELETED, isQuarantined: false },
      });
      await this.prisma.enrollmentTokens.updateMany({
        where: { deviceId: id, status: "ACTIVE" },
        data: { status: "REVOKED" },
      });
      await this.policySync.deleteDevicePolicy(device.amapiPolicyName);
      await this.log(id, device.orgId, "WIPE", issuer, {
        reason: dto.reason ?? null,
      });
      return success(
        device.amapiName
          ? "Wipe command sent — the device will factory reset"
          : "Pending device removed",
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Wipe failed: ${errorToMessage(error)}`, error);
    }
  }

  /**
   * Retire the record without erasing the phone. For agent devices the phone's
   * credentials stop working immediately (it becomes unmanaged but keeps the
   * last restrictions until reset). AMAPI devices that Google knows about must
   * be wiped instead — Google has no "unenroll without wipe" for fully managed.
   */
  async remove(id: number, issuer: AuthenticatedUser) {
    try {
      const device = await this.prisma.devices.findUnique({ where: { id } });
      if (!device) return notFound(`Device #${id} not found`);
      assertSameOrg(issuer, device.orgId);
      if (device.status === DeviceStatus.DELETED)
        return badRequest("Device is already removed");
      if (device.provider === "AMAPI" && device.amapiName) {
        return badRequest(
          "Google-managed devices can only be removed by wiping them",
        );
      }

      await this.prisma.$transaction([
        this.prisma.devices.update({
          where: { id },
          data: { status: DeviceStatus.DELETED, isQuarantined: false },
        }),
        this.prisma.enrollmentTokens.updateMany({
          where: { deviceId: id, status: "ACTIVE" },
          data: { status: "REVOKED" },
        }),
        this.prisma.deviceCommands.updateMany({
          where: { deviceId: id, status: "PENDING" },
          data: {
            status: "FAILED",
            errorMessage: "Device removed from the panel",
            completedAt: new Date(),
          },
        }),
      ]);
      await this.policySync.deleteDevicePolicy(device.amapiPolicyName);
      await this.log(id, device.orgId, "REMOVE", issuer);
      return success("Device removed from the panel");
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Remove failed: ${errorToMessage(error)}`, error);
    }
  }

  private log(
    id: number,
    orgId: number,
    action: string,
    issuer: AuthenticatedUser,
    additionalInfo?: Record<string, unknown>,
  ) {
    return this.actionLogger.logAction(
      {
        referenceId: id,
        referenceType: "DEVICE",
        action,
        context: `DevicesService.${action}`,
        additionalInfo: (additionalInfo ?? null) as any,
        orgId,
      },
      issuer,
    );
  }
}

function isPolicySynced(d: {
  desiredPolicyVersion: number | null;
  appliedPolicyVersion: number | null;
}) {
  if (d.desiredPolicyVersion == null) return null;
  return (
    d.appliedPolicyVersion != null &&
    d.appliedPolicyVersion >= d.desiredPolicyVersion
  );
}
