import { Injectable, Logger } from "@nestjs/common";
import { DeviceStatus, Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AmapiDevice } from "@modules/google/amapi.service";

export interface AppliedDeviceState {
  deviceId: number;
  orgId: number;
  wasPending: boolean;
  previousPosture: string | null;
  posture: string | null;
  postureDetails: unknown;
}

const STATE_MAP: Record<string, DeviceStatus> = {
  ACTIVE: DeviceStatus.ACTIVE,
  DISABLED: DeviceStatus.DISABLED,
  DELETED: DeviceStatus.DELETED,
  PROVISIONING: DeviceStatus.PROVISIONING,
  LOST: DeviceStatus.LOST,
};

/**
 * Copies a Google `Device` resource (from Pub/Sub or devices.get) onto our
 * Devices row. Shared by the notification handler and the manual refresh.
 */
@Injectable()
export class DeviceStateService {
  private readonly logger = new Logger(DeviceStateService.name);

  constructor(private readonly prisma: PrismaService) {}

  async apply(remote: AmapiDevice): Promise<AppliedDeviceState | null> {
    const device = await this.findLocal(remote);
    if (!device) {
      this.logger.warn(
        `No local device for ${remote.name} (tokenData=${remote.enrollmentTokenData})`,
      );
      return null;
    }

    const status = remote.state ? STATE_MAP[remote.state] : undefined;
    const battery = [...(remote.powerManagementEvents ?? [])]
      .filter(
        (e) =>
          e.eventType === "BATTERY_LEVEL_COLLECTED" && e.batteryLevel != null,
      )
      .sort((a, b) => String(a.createTime).localeCompare(String(b.createTime)))
      .pop()?.batteryLevel;

    const data: Prisma.DevicesUpdateInput = {
      amapiName: remote.name ?? device.amapiName,
      ...(status && { status }),
      managementMode: remote.managementMode ?? undefined,
      serialNumber: remote.hardwareInfo?.serialNumber ?? undefined,
      brand: remote.hardwareInfo?.brand ?? undefined,
      manufacturer: remote.hardwareInfo?.manufacturer ?? undefined,
      model: remote.hardwareInfo?.model ?? undefined,
      imei: remote.networkInfo?.imei ?? remote.networkInfo?.meid ?? undefined,
      androidVersion: remote.softwareInfo?.androidVersion ?? undefined,
      securityPatchLevel: remote.softwareInfo?.securityPatchLevel ?? undefined,
      apiLevel: remote.apiLevel ?? undefined,
      ...(battery != null && { batteryLevel: battery }),
      hardwareInfo: (remote.hardwareInfo ?? undefined) as
        Prisma.InputJsonValue | undefined,
      softwareInfo: (remote.softwareInfo ?? undefined) as
        Prisma.InputJsonValue | undefined,
      networkInfo: (remote.networkInfo ?? undefined) as
        Prisma.InputJsonValue | undefined,
      appliedPolicyVersion: remote.appliedPolicyVersion
        ? Number(remote.appliedPolicyVersion)
        : undefined,
      policyCompliant: remote.policyCompliant ?? undefined,
      nonComplianceDetails: (remote.nonComplianceDetails ??
        Prisma.JsonNull) as any,
      devicePosture: remote.securityPosture?.devicePosture ?? undefined,
      lastStatusReportAt: remote.lastStatusReportTime
        ? new Date(remote.lastStatusReportTime)
        : undefined,
      lastPolicySyncAt: remote.lastPolicySyncTime
        ? new Date(remote.lastPolicySyncTime)
        : undefined,
      ...(remote.enrollmentTime &&
        !device.enrolledAt && { enrolledAt: new Date(remote.enrollmentTime) }),
    };

    // Installed apps
    const reports = remote.applicationReports ?? [];
    let fieldAppVersion: { code: number | null; name: string | null } | null =
      null;
    if (reports.length) {
      const fieldApp = await this.prisma.managedApps.findFirst({
        where: { orgId: device.orgId, isFieldApp: true },
        select: { packageName: true },
      });
      const report = reports.find(
        (r) => r.packageName === fieldApp?.packageName,
      );
      if (report) {
        fieldAppVersion = {
          code: report.versionCode ?? null,
          name: report.versionName ?? null,
        };
      }
    }
    if (fieldAppVersion) {
      data.fieldAppVersionCode = fieldAppVersion.code;
      data.fieldAppVersionName = fieldAppVersion.name;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.devices.update({ where: { id: device.id }, data });
      if (reports.length) {
        await tx.deviceApplications.deleteMany({
          where: { deviceId: device.id },
        });
        await tx.deviceApplications.createMany({
          data: reports
            .filter((r) => r.packageName)
            .map((r) => ({
              deviceId: device.id,
              packageName: r.packageName!,
              displayName: r.displayName ?? null,
              versionName: r.versionName ?? null,
              versionCode: r.versionCode ?? null,
              state: r.state ?? null,
              source: r.applicationSource ?? null,
            })),
          skipDuplicates: true,
        });
      }
    });

    return {
      deviceId: device.id,
      orgId: device.orgId,
      wasPending: device.status === DeviceStatus.PENDING_ENROLLMENT,
      previousPosture: device.devicePosture,
      posture: remote.securityPosture?.devicePosture ?? null,
      postureDetails: remote.securityPosture?.postureDetails ?? null,
    };
  }

  private async findLocal(remote: AmapiDevice) {
    if (remote.name) {
      const byName = await this.prisma.devices.findUnique({
        where: { amapiName: remote.name },
      });
      if (byName) return byName;
    }
    const deviceUid = parseTokenData(remote.enrollmentTokenData)?.deviceUid;
    if (deviceUid) {
      return this.prisma.devices.findUnique({ where: { uid: deviceUid } });
    }
    return null;
  }
}

export function parseTokenData(
  raw?: string | null,
): { deviceUid?: string; orgUid?: string } | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
