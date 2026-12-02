import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AmapiService } from "@modules/google/amapi.service";
import { PolicySyncService } from "@modules/policies/policy-sync.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { CryptoService } from "@common/utils/crypto.util";
import { Environment } from "@common/utils/env.util";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  created,
  errorToMessage,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { assertSameOrg, requireOrgId, resolveOrgFilter } from "@common/utils/tenant.util";
import { generateShortUid, generateUid } from "@common/utils/uid.util";
import { ONE_DAY } from "@common/constants";
import { generateEnrollmentCode } from "@common/utils/uid.util";
import { CreateEnrollmentTokenDto, GetEnrollmentTokensQueryDto } from "./dto/enrollment.dto";

/**
 * Enrollment = "make a QR code / code for one phone".
 *
 * Each token is pre-bound to a Devices row that is created right away
 * (status PENDING_ENROLLMENT). Two providers:
 *
 *  - AMAPI: the device gets its own Google policy; Google's ENROLLMENT
 *    notification activates the row (token additionalData { deviceUid }).
 *  - AGENT: no Google call. The token value is a short enrollment code; the
 *    Manush Shield agent exchanges it at POST /agent/enroll for the device's
 *    credentials. The QR (when AGENT_APK_URL is set) provisions the agent as
 *    device owner and carries the code in the admin extras bundle.
 */
@Injectable()
export class EnrollmentService {
  private readonly logger = new Logger(EnrollmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly amapi: AmapiService,
    private readonly policySync: PolicySyncService,
    private readonly crypto: CryptoService,
    private readonly env: Environment,
    private readonly actionLogger: ActionLogger,
  ) {}

  async create(dto: CreateEnrollmentTokenDto, issuer: AuthenticatedUser) {
    let deviceId: number | null = null;
    const provider = dto.provider ?? "AMAPI";
    try {
      const orgId = requireOrgId(issuer, dto.orgId);
      const org = await this.prisma.organizations.findUnique({ where: { id: orgId } });
      if (!org) return notFound("Organization not found");
      if (provider === "AMAPI" && !org.amapiEnterpriseName) {
        return badRequest(
          "Connect Android Enterprise first (Settings → Android Enterprise), or enroll with the Manush Shield agent",
        );
      }

      const policy = dto.policyId
        ? await this.prisma.policies.findUnique({ where: { id: dto.policyId } })
        : await this.prisma.policies.findFirst({ where: { orgId, isDefault: true } });
      if (!policy || policy.orgId !== orgId) {
        return badRequest(
          dto.policyId ? "Policy not found in this organization" : "No default policy — pass policyId",
        );
      }

      // 1. Device row + secret
      const device = await this.prisma.devices.create({
        data: {
          uid: generateShortUid(16),
          orgId,
          policyId: policy.id,
          status: "PENDING_ENROLLMENT",
          provider,
          isTestDevice: !!dto.isTestDevice,
          label: dto.label,
          assignedTo: dto.assignedTo,
          employeeCode: dto.employeeCode,
          deviceSecretEnc: this.crypto.encrypt(this.crypto.randomToken(32)),
        },
      });
      deviceId = device.id;

      const days = dto.durationDays ?? this.env.ENROLLMENT_TOKEN_DEFAULT_DAYS;
      if (provider === "AGENT") {
        return await this.createAgentToken({ orgId, policyId: policy.id, deviceId: device.id, days, issuer, dto });
      }

      // 2. Its own AMAPI policy
      const { policyName } = await this.policySync.syncDevice(device.id);
      if (!policyName) throw new Error("Organization is not bound to Android Enterprise");

      // 3. Enrollment token
      const token = await this.amapi.createEnrollmentToken(org.amapiEnterpriseName!, {
        policyName,
        durationSeconds: days * 24 * 60 * 60,
        additionalData: JSON.stringify({ deviceUid: device.uid, orgUid: org.uid }),
      });

      const saved = await this.prisma.enrollmentTokens.create({
        data: {
          uid: generateUid(),
          orgId,
          policyId: policy.id,
          deviceId: device.id,
          provider: "AMAPI",
          amapiName: token.name!,
          value: token.value!,
          qrCode: token.qrCode!,
          expiresAt: token.expirationTimestamp
            ? new Date(token.expirationTimestamp)
            : new Date(Date.now() + days * ONE_DAY),
          createdById: issuer.id,
        },
        include: {
          deviceInfo: { select: { id: true, uid: true, label: true, assignedTo: true, employeeCode: true } },
          policyInfo: { select: { id: true, name: true } },
        },
      });

      await this.actionLogger.logAction(
        {
          referenceId: saved.id,
          referenceType: "ENROLLMENT_TOKEN",
          action: "CREATE",
          context: "EnrollmentService.create",
          description: `Enrollment QR for device ${device.uid} (${dto.label ?? dto.assignedTo ?? "unlabelled"})`,
          orgId,
        },
        issuer,
      );

      return created("Enrollment QR created — factory-reset the phone, tap the welcome screen 6 times and scan", {
        ...saved,
        // `qrCode` is the JSON string to render as a QR image in the panel
      });
    } catch (error) {
      if (deviceId) {
        await this.prisma.devices
          .update({ where: { id: deviceId }, data: { status: "DELETED" } })
          .catch(() => undefined);
      }
      rethrowHttp(error);
      return serverError(`Failed to create enrollment token: ${errorToMessage(error)}`, error);
    }
  }

  /** AGENT: enrollment code + (optional) device-owner provisioning QR. No Google call. */
  private async createAgentToken(args: {
    orgId: number;
    policyId: number;
    deviceId: number;
    days: number;
    issuer: AuthenticatedUser;
    dto: CreateEnrollmentTokenDto;
  }) {
    const { orgId, policyId, deviceId, days, issuer, dto } = args;
    await this.prisma.devices.update({ where: { id: deviceId }, data: { desiredPolicyVersion: 1 } });

    const policy = await this.prisma.policies.findUniqueOrThrow({
      where: { id: policyId },
      select: { config: true },
    });
    const kiosk = !!(policy.config as { kiosk?: { enabled?: boolean } } | null)?.kiosk?.enabled;

    const code = generateEnrollmentCode();
    const saved = await this.prisma.enrollmentTokens.create({
      data: {
        uid: generateUid(),
        orgId,
        policyId,
        deviceId,
        provider: "AGENT",
        value: code,
        qrCode: this.agentProvisioningQr(code, kiosk),
        expiresAt: new Date(Date.now() + days * ONE_DAY),
        createdById: issuer.id,
      },
      include: {
        deviceInfo: { select: { id: true, uid: true, label: true, assignedTo: true, employeeCode: true } },
        policyInfo: { select: { id: true, name: true } },
      },
    });

    await this.actionLogger.logAction(
      {
        referenceId: saved.id,
        referenceType: "ENROLLMENT_TOKEN",
        action: "CREATE",
        context: "EnrollmentService.createAgentToken",
        description: `Agent enrollment code for device ${saved.deviceInfo.uid} (${dto.label ?? dto.assignedTo ?? "unlabelled"})`,
        orgId,
      },
      issuer,
    );

    return created(
      saved.qrCode
        ? "Agent enrollment created — scan the QR on a factory-reset phone, or enter the code in the agent app"
        : "Agent enrollment code created — enter it in the Manush Shield agent app",
      { ...saved, agentApiBaseUrl: this.env.AGENT_API_BASE_URL },
    );
  }

  /**
   * Android's standard device-owner provisioning payload (QR on the welcome
   * screen after 6 taps). Null when the agent APK is not configured.
   */
  private agentProvisioningQr(code: string, kiosk: boolean): string | null {
    if (!this.env.AGENT_APK_URL || !this.env.AGENT_APK_SIGNATURE_CHECKSUM) return null;
    return JSON.stringify({
      "android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME": this.env.AGENT_ADMIN_COMPONENT,
      "android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION": this.env.AGENT_APK_URL,
      "android.app.extra.PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM": this.env.AGENT_APK_SIGNATURE_CHECKSUM,
      "android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED": true,
      "android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE": {
        enrollment_code: code,
        api_base_url: this.env.AGENT_API_BASE_URL,
        // Lets the agent become the home screen before it has fetched its policy. Only a hint:
        // the first sync corrects it if the policy changed after this QR was made.
        ...(kiosk && { kiosk: "true" }),
      },
    });
  }

  async findAll(query: GetEnrollmentTokensQueryDto, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      await this.expireOld(orgId);

      const pagination = buildPagination(query);
      const where: Prisma.EnrollmentTokensWhereInput = {
        ...(orgId !== undefined && { orgId }),
        ...(query.status && { status: query.status }),
        ...(query.provider && { provider: query.provider }),
        ...(query.search && {
          deviceInfo: {
            OR: [
              { label: { contains: query.search, mode: "insensitive" } },
              { assignedTo: { contains: query.search, mode: "insensitive" } },
              { employeeCode: { contains: query.search, mode: "insensitive" } },
            ],
          },
        }),
      };
      const [items, total] = await Promise.all([
        this.prisma.enrollmentTokens.findMany({
          where,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: { id: "desc" },
          select: {
            id: true,
            uid: true,
            provider: true,
            status: true,
            expiresAt: true,
            usedAt: true,
            createdAt: true,
            deviceInfo: { select: { id: true, uid: true, label: true, assignedTo: true, employeeCode: true, status: true } },
            policyInfo: { select: { id: true, name: true } },
            createdByInfo: { select: { id: true, name: true } },
          },
        }),
        this.prisma.enrollmentTokens.count({ where }),
      ]);
      return success(
        "Enrollment tokens",
        new PaginatedResult(items, total, { page: pagination.page, limit: pagination.take }),
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch enrollment tokens", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const token = await this.prisma.enrollmentTokens.findUnique({
      where: { id },
      include: {
        deviceInfo: { select: { id: true, uid: true, label: true, assignedTo: true, employeeCode: true, status: true } },
        policyInfo: { select: { id: true, name: true } },
      },
    });
    if (!token) return notFound(`Enrollment token #${id} not found`);
    assertSameOrg(issuer, token.orgId);
    return success("Enrollment token", token);
  }

  /** Revoke an unused QR. The pre-created device row is retired with it. */
  async revoke(id: number, issuer: AuthenticatedUser) {
    try {
      const token = await this.prisma.enrollmentTokens.findUnique({
        where: { id },
        include: { deviceInfo: true },
      });
      if (!token) return notFound(`Enrollment token #${id} not found`);
      assertSameOrg(issuer, token.orgId);
      if (token.status !== "ACTIVE") return badRequest(`Token is already ${token.status}`);

      if (token.amapiName) {
        try {
          await this.amapi.deleteEnrollmentToken(token.amapiName);
        } catch (error) {
          this.logger.warn(`Could not delete ${token.amapiName}: ${errorToMessage(error)}`);
        }
      }

      await this.prisma.enrollmentTokens.update({ where: { id }, data: { status: "REVOKED" } });
      if (token.deviceInfo.status === "PENDING_ENROLLMENT") {
        await this.prisma.devices.update({
          where: { id: token.deviceId },
          data: { status: "DELETED" },
        });
        await this.policySync.deleteDevicePolicy(token.deviceInfo.amapiPolicyName);
      }

      await this.actionLogger.logAction(
        {
          referenceId: id,
          referenceType: "ENROLLMENT_TOKEN",
          action: "REVOKE",
          context: "EnrollmentService.revoke",
          orgId: token.orgId,
        },
        issuer,
      );
      return success("Enrollment token revoked");
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to revoke token", error);
    }
  }

  /** Called by the ENROLLMENT notification handler. */
  async markUsed(deviceId: number) {
    await this.prisma.enrollmentTokens.updateMany({
      where: { deviceId, status: "ACTIVE" },
      data: { status: "USED", usedAt: new Date() },
    });
  }

  private async expireOld(orgId?: number) {
    await this.prisma.enrollmentTokens.updateMany({
      where: {
        ...(orgId !== undefined && { orgId }),
        status: "ACTIVE",
        expiresAt: { lt: new Date() },
      },
      data: { status: "EXPIRED" },
    });
  }
}
