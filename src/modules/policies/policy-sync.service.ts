import { Injectable, Logger } from "@nestjs/common";
import { DeviceStatus, Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { RedisService } from "@/redis/redis.service";
import { AmapiPolicy, AmapiService } from "@modules/google/amapi.service";
import { PushService } from "@modules/google/push.service";
import { CryptoService } from "@common/utils/crypto.util";
import { Environment } from "@common/utils/env.util";
import { errorToMessage } from "@common/utils/response";
import { devicePolicyId, REDIS_KEYS } from "@common/constants";
import { compileAmapiPolicy, withDefaults } from "./policy-compiler";
import { AgentPolicy, compileAgentPolicy } from "./agent-policy-compiler";
import { PolicyConfigDto } from "./dto/policy-config.dto";

/** Device states whose AMAPI policy must be kept in sync. */
export const SYNCABLE_DEVICE_STATUSES: DeviceStatus[] = [
  DeviceStatus.PENDING_ENROLLMENT,
  DeviceStatus.PROVISIONING,
  DeviceStatus.ACTIVE,
  DeviceStatus.DISABLED,
  DeviceStatus.LOST,
];

const DEVICE_SYNC_INCLUDE = {
  orgInfo: { select: { id: true, amapiEnterpriseName: true } },
  policyInfo: {
    include: { apps: { include: { managedAppInfo: true } } },
  },
} satisfies Prisma.DevicesInclude;

export interface SyncSummary {
  total: number;
  succeeded: number;
  failed: { deviceId: number; error: string }[];
}

/**
 * Pushes compiled policies to devices, per provider:
 *
 *  - AMAPI: one Google policy per device (`enterprises/x/policies/d-<deviceUid>`), patched now.
 *  - AGENT: nothing is sent — we bump `desiredPolicyVersion`; the agent sees the
 *    new version at its next check-in and pulls GET /agent/policy.
 *
 * A template change fans out to every device using that template.
 */
@Injectable()
export class PolicySyncService {
  private readonly logger = new Logger(PolicySyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly amapi: AmapiService,
    private readonly push: PushService,
    private readonly crypto: CryptoService,
    private readonly env: Environment,
  ) {}

  amapiPolicyName(enterpriseName: string, deviceUid: string) {
    return `${enterpriseName}/policies/${devicePolicyId(deviceUid)}`;
  }

  /** Compile (no I/O to Google) — used by preview and by syncDevice. */
  async compileForDevice(deviceId: number): Promise<{
    policy: AmapiPolicy;
    policyName: string | null;
  }> {
    const device = await this.prisma.devices.findUniqueOrThrow({
      where: { id: deviceId },
      include: DEVICE_SYNC_INCLUDE,
    });
    if (!device.policyInfo) {
      throw new Error(`Device #${deviceId} has no policy assigned`);
    }
    const policy = compileAmapiPolicy({
      config: withDefaults(
        device.policyInfo.config as unknown as PolicyConfigDto,
      ),
      apps: device.policyInfo.apps,
      device: {
        uid: device.uid,
        secret: this.crypto.decrypt(device.deviceSecretEnc),
        isQuarantined: device.isQuarantined,
      },
      fieldAppApiBaseUrl: this.env.FIELD_APP_API_BASE_URL,
    });
    const enterprise = device.orgInfo.amapiEnterpriseName;
    return {
      policy,
      policyName: enterprise
        ? this.amapiPolicyName(enterprise, device.uid)
        : null,
    };
  }

  /** Agent policy for one device (GET /agent/policy and the preview). */
  async compileAgentForDevice(deviceId: number): Promise<AgentPolicy> {
    const device = await this.prisma.devices.findUniqueOrThrow({
      where: { id: deviceId },
      include: DEVICE_SYNC_INCLUDE,
    });
    if (!device.policyInfo) {
      throw new Error(`Device #${deviceId} has no policy assigned`);
    }
    return compileAgentPolicy({
      config: withDefaults(
        device.policyInfo.config as unknown as PolicyConfigDto,
      ),
      apps: device.policyInfo.apps,
      version: device.desiredPolicyVersion ?? 1,
      device: {
        uid: device.uid,
        secret: this.crypto.decrypt(device.deviceSecretEnc),
        isQuarantined: device.isQuarantined,
        quarantineReason: device.quarantineReason,
      },
      apiBaseUrl: this.env.AGENT_API_BASE_URL,
    });
  }

  /**
   * Compile + push one device's policy. Throws on failure.
   * `policyName` is null for AGENT devices (they have no Google policy).
   */
  async syncDevice(
    deviceId: number,
  ): Promise<{ policyName: string | null; version: number | null }> {
    const { provider } = await this.prisma.devices.findUniqueOrThrow({
      where: { id: deviceId },
      select: { provider: true },
    });
    if (provider === "AGENT") return this.markAgentPolicyChanged(deviceId);

    return this.redis.withLock(
      REDIS_KEYS.devicePolicyLock(deviceId),
      async () => {
        const { policy, policyName } = await this.compileForDevice(deviceId);
        if (!policyName) {
          throw new Error("Organization is not bound to Android Enterprise");
        }
        const saved = await this.amapi.patchPolicy(policyName, policy);
        const version = saved.version ? Number(saved.version) : null;

        await this.prisma.devices.update({
          where: { id: deviceId },
          data: {
            amapiPolicyName: policyName,
            desiredPolicyVersion: version,
            lastPolicyPushAt: new Date(),
          },
        });
        return { policyName, version };
      },
      { ttl: 30_000, retries: 20, retryDelay: 250 },
    );
  }

  /** AGENT: new desired version; the agent pulls it at its next check-in. */
  private async markAgentPolicyChanged(deviceId: number) {
    const device = await this.prisma.devices.update({
      where: { id: deviceId },
      data: {
        desiredPolicyVersion: { increment: 1 },
        lastPolicyPushAt: new Date(),
      },
      select: { desiredPolicyVersion: true },
    });
    // desiredPolicyVersion starts as null → increment leaves it null; initialise it.
    let version = device.desiredPolicyVersion;
    if (version == null) {
      await this.prisma.devices.update({
        where: { id: deviceId },
        data: { desiredPolicyVersion: 1 },
      });
      version = 1;
    }
    this.push.wakeDeviceLater(deviceId, "policy");
    return { policyName: null, version };
  }

  /** Push every device that uses a template. Never throws — returns a summary. */
  async syncPolicyDevices(policyId: number): Promise<SyncSummary> {
    const devices = await this.prisma.devices.findMany({
      where: { policyId, status: { in: SYNCABLE_DEVICE_STATUSES } },
      select: { id: true },
    });
    return this.syncMany(devices.map((d) => d.id));
  }

  /** Push every device whose policy contains this app (e.g. after a minimum-version change). */
  async syncAppDevices(managedAppId: number): Promise<SyncSummary> {
    const devices = await this.prisma.devices.findMany({
      where: {
        status: { in: SYNCABLE_DEVICE_STATUSES },
        policyInfo: { apps: { some: { managedAppId } } },
      },
      select: { id: true },
    });
    return this.syncMany(devices.map((d) => d.id));
  }

  async syncMany(deviceIds: number[], concurrency = 4): Promise<SyncSummary> {
    const summary: SyncSummary = {
      total: deviceIds.length,
      succeeded: 0,
      failed: [],
    };
    const queue = [...deviceIds];

    const worker = async () => {
      while (queue.length) {
        const id = queue.shift()!;
        try {
          await this.syncDevice(id);
          summary.succeeded++;
        } catch (error) {
          const message = errorToMessage(error) ?? "unknown error";
          this.logger.warn(`Policy sync failed for device #${id}: ${message}`);
          summary.failed.push({ deviceId: id, error: message });
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(concurrency, queue.length) }, worker),
    );
    return summary;
  }

  /** Best effort — removes the per-device AMAPI policy after wipe / revoke. */
  async deleteDevicePolicy(policyName: string | null | undefined) {
    if (!policyName) return;
    try {
      await this.amapi.deletePolicy(policyName);
    } catch (error) {
      this.logger.warn(
        `Could not delete ${policyName}: ${errorToMessage(error)}`,
      );
    }
  }
}
