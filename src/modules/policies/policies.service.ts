import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { Environment } from "@common/utils/env.util";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  conflict,
  created,
  errorToMessage,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import {
  assertSameOrg,
  requireOrgId,
  resolveOrgFilter,
} from "@common/utils/tenant.util";
import { generateUid } from "@common/utils/uid.util";
import { compileAmapiPolicy, withDefaults } from "./policy-compiler";
import { compileAgentPolicy } from "./agent-policy-compiler";
import { cannotHideReason, hiddenByPolicy } from "./app-visibility";
import {
  PolicySyncService,
  SYNCABLE_DEVICE_STATUSES,
} from "./policy-sync.service";
import {
  DEFAULT_FIELD_FORCE_POLICY_CONFIG,
  PolicyConfigDto,
} from "./dto/policy-config.dto";
import {
  AppVisibilityDto,
  CreatePolicyDto,
  GetPoliciesQueryDto,
  PreviewPolicyQueryDto,
  SetPolicyAppsDto,
  UpdatePolicyDto,
} from "./dto/policies.dto";

const POLICY_DETAIL_INCLUDE = {
  apps: {
    include: { managedAppInfo: true },
    orderBy: { id: "asc" },
  },
  _count: { select: { devices: true } },
} satisfies Prisma.PoliciesInclude;

@Injectable()
export class PoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: PolicySyncService,
    private readonly env: Environment,
    private readonly actionLogger: ActionLogger,
  ) {}

  getDefaults() {
    return success(
      "Default field-force policy config",
      DEFAULT_FIELD_FORCE_POLICY_CONFIG,
    );
  }

  async create(dto: CreatePolicyDto, issuer: AuthenticatedUser) {
    try {
      const orgId = requireOrgId(issuer, dto.orgId);
      const config = withDefaults(
        dto.config ?? DEFAULT_FIELD_FORCE_POLICY_CONFIG,
      );

      const policy = await this.prisma.$transaction(async (tx) => {
        if (dto.isDefault) {
          await tx.policies.updateMany({
            where: { orgId },
            data: { isDefault: false },
          });
        }
        return tx.policies.create({
          data: {
            uid: generateUid(),
            orgId,
            name: dto.name,
            description: dto.description,
            isDefault: !!dto.isDefault,
            config: config as unknown as Prisma.InputJsonValue,
          },
          include: POLICY_DETAIL_INCLUDE,
        });
      });

      await this.log(
        "CREATE",
        policy.id,
        orgId,
        issuer,
        `Created policy ${policy.name}`,
      );
      return created(
        "Policy created — add apps with PUT policies/:id/apps",
        policy,
      );
    } catch (error) {
      rethrowHttp(error);
      if ((error as any)?.code === "P2002")
        return conflict("A policy with this name already exists");
      return serverError("Failed to create policy", error);
    }
  }

  async findAll(query: GetPoliciesQueryDto, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      const pagination = buildPagination(query);
      const where: Prisma.PoliciesWhereInput = {
        ...(orgId !== undefined && { orgId }),
        ...(query.search && {
          name: { contains: query.search, mode: "insensitive" },
        }),
      };
      const [items, total] = await Promise.all([
        this.prisma.policies.findMany({
          where,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: [{ isDefault: "desc" }, { id: "desc" }],
          include: { _count: { select: { devices: true, apps: true } } },
        }),
        this.prisma.policies.count({ where }),
      ]);
      return success(
        "Policies",
        new PaginatedResult(items, total, {
          page: pagination.page,
          limit: pagination.take,
        }),
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch policies", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const policy = await this.prisma.policies.findUnique({
      where: { id },
      include: POLICY_DETAIL_INCLUDE,
    });
    if (!policy) return notFound(`Policy #${id} not found`);
    assertSameOrg(issuer, policy.orgId);
    return success("Policy", {
      ...policy,
      config: withDefaults(policy.config as any),
    });
  }

  async update(id: number, dto: UpdatePolicyDto, issuer: AuthenticatedUser) {
    try {
      const existing = await this.prisma.policies.findUnique({ where: { id } });
      if (!existing) return notFound(`Policy #${id} not found`);
      assertSameOrg(issuer, existing.orgId);

      const configChanged = dto.config !== undefined;
      const policy = await this.prisma.$transaction(async (tx) => {
        if (dto.isDefault) {
          await tx.policies.updateMany({
            where: { orgId: existing.orgId, id: { not: id } },
            data: { isDefault: false },
          });
        }
        return tx.policies.update({
          where: { id },
          data: {
            ...(dto.name && { name: dto.name }),
            ...(dto.description !== undefined && {
              description: dto.description,
            }),
            ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
            ...(configChanged && {
              config: withDefaults(
                dto.config,
              ) as unknown as Prisma.InputJsonValue,
              version: { increment: 1 },
            }),
          },
          include: POLICY_DETAIL_INCLUDE,
        });
      });

      const syncResult = configChanged
        ? await this.sync.syncPolicyDevices(id)
        : null;
      await this.log(
        "UPDATE",
        id,
        existing.orgId,
        issuer,
        `Updated policy ${policy.name}`,
        {
          configChanged,
          syncResult,
        },
      );
      return success("Policy updated", { policy, sync: syncResult });
    } catch (error) {
      rethrowHttp(error);
      if ((error as any)?.code === "P2002")
        return conflict("A policy with this name already exists");
      return serverError("Failed to update policy", error);
    }
  }

  /** Replaces the policy's full app list, then pushes to every device using it. */
  async setApps(id: number, dto: SetPolicyAppsDto, issuer: AuthenticatedUser) {
    try {
      const existing = await this.prisma.policies.findUnique({ where: { id } });
      if (!existing) return notFound(`Policy #${id} not found`);
      assertSameOrg(issuer, existing.orgId);

      const ids = [...new Set(dto.apps.map((a) => a.managedAppId))];
      if (ids.length !== dto.apps.length)
        return badRequest("Each app may appear only once");

      const catalog = await this.prisma.managedApps.findMany({
        where: { id: { in: ids }, orgId: existing.orgId },
      });
      if (catalog.length !== ids.length) {
        return badRequest(
          "Some managedAppIds do not exist in this organization's app catalog",
        );
      }
      const fieldApps = catalog.filter((a) => a.isFieldApp);
      if (fieldApps.length > 1)
        return badRequest("A policy can contain only one field app");
      const fieldItem = dto.apps.find(
        (a) => a.managedAppId === fieldApps[0]?.id,
      );
      if (fieldItem && fieldItem.installType === "BLOCKED") {
        return badRequest("The field app cannot be BLOCKED");
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.policyApps.deleteMany({ where: { policyId: id } });
        await tx.policyApps.createMany({
          data: dto.apps.map((a) => ({
            policyId: id,
            managedAppId: a.managedAppId,
            installType: a.installType,
            autoUpdateMode: a.autoUpdateMode ?? "AUTO_UPDATE_DEFAULT",
            defaultPermissionPolicy: a.defaultPermissionPolicy ?? null,
            permissionGrants: (a.permissionGrants ??
              []) as unknown as Prisma.InputJsonValue,
            managedConfiguration: (a.managedConfiguration ??
              Prisma.JsonNull) as any,
            userControlDisallowed: !!a.userControlDisallowed,
          })),
        });
        await tx.policies.update({
          where: { id },
          data: { version: { increment: 1 } },
        });
      });

      const syncResult = await this.sync.syncPolicyDevices(id);
      await this.log(
        "SET_APPS",
        id,
        existing.orgId,
        issuer,
        `Set ${dto.apps.length} apps`,
        {
          apps: dto.apps as any,
          syncResult: syncResult as any,
        },
      );
      const policy = await this.prisma.policies.findUnique({
        where: { id },
        include: POLICY_DETAIL_INCLUDE,
      });
      return success("Policy apps updated", { policy, sync: syncResult });
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to update policy apps", error);
    }
  }

  /** Re-push the policy to every device using it (e.g. after a failed sync). */
  async syncNow(id: number, issuer: AuthenticatedUser) {
    const existing = await this.prisma.policies.findUnique({ where: { id } });
    if (!existing) return notFound(`Policy #${id} not found`);
    assertSameOrg(issuer, existing.orgId);
    const result = await this.sync.syncPolicyDevices(id);
    return success(
      result.failed.length
        ? "Sync finished with errors"
        : "Policy pushed to all devices",
      result,
    );
  }

  /** Shows the exact JSON Google will receive. */
  async preview(
    id: number,
    query: PreviewPolicyQueryDto,
    issuer: AuthenticatedUser,
  ) {
    try {
      const policy = await this.prisma.policies.findUnique({
        where: { id },
        include: POLICY_DETAIL_INCLUDE,
      });
      if (!policy) return notFound(`Policy #${id} not found`);
      assertSameOrg(issuer, policy.orgId);

      if (query.deviceId) {
        const device = await this.prisma.devices.findUnique({
          where: { id: query.deviceId },
        });
        if (!device || device.policyId !== id) {
          return badRequest("Device does not use this policy");
        }
        if (device.provider === "AGENT") {
          const agentPolicy = await this.sync.compileAgentForDevice(device.id);
          return success("Compiled agent policy (device)", {
            provider: "AGENT",
            policy: redactSecrets(agentPolicy),
          });
        }
        const compiled = await this.sync.compileForDevice(device.id);
        return success("Compiled AMAPI policy (device)", {
          provider: "AMAPI",
          policyName: compiled.policyName,
          policy: redactSecrets(compiled.policy),
        });
      }

      const sampleDevice =
        query.quarantined === "true"
          ? {
              uid: "<device-uid>",
              secret: "<device-secret>",
              isQuarantined: true,
            }
          : undefined;
      if (query.provider === "AGENT") {
        const agentPolicy = compileAgentPolicy({
          config: withDefaults(policy.config as unknown as PolicyConfigDto),
          apps: policy.apps,
          version: policy.version,
          device: sampleDevice && {
            ...sampleDevice,
            quarantineReason: "<reason>",
          },
          apiBaseUrl: this.env.AGENT_API_BASE_URL,
        });
        return success("Compiled agent policy (template)", {
          provider: "AGENT",
          policy: agentPolicy,
        });
      }

      const compiled = compileAmapiPolicy({
        config: withDefaults(policy.config as unknown as PolicyConfigDto),
        apps: policy.apps,
        device: sampleDevice,
        fieldAppApiBaseUrl: this.env.FIELD_APP_API_BASE_URL,
      });
      return success("Compiled AMAPI policy (template)", {
        provider: "AMAPI",
        policy: compiled,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError(
        `Failed to compile policy: ${errorToMessage(error)}`,
        error,
      );
    }
  }

  async remove(id: number, issuer: AuthenticatedUser) {
    try {
      const existing = await this.prisma.policies.findUnique({
        where: { id },
        include: { _count: { select: { devices: true } } },
      });
      if (!existing) return notFound(`Policy #${id} not found`);
      assertSameOrg(issuer, existing.orgId);

      const activeDevices = await this.prisma.devices.count({
        where: { policyId: id, status: { in: SYNCABLE_DEVICE_STATUSES } },
      });
      if (activeDevices > 0) {
        return conflict(
          `Policy is used by ${activeDevices} device(s) — move them first`,
        );
      }
      const tokens = await this.prisma.enrollmentTokens.count({
        where: { policyId: id },
      });
      if (tokens > 0 || existing._count.devices > 0) {
        return conflict(
          "Policy has history (devices / enrollment tokens) — rename it instead",
        );
      }

      await this.prisma.policies.delete({ where: { id } });
      await this.log(
        "DELETE",
        id,
        existing.orgId,
        issuer,
        `Deleted policy ${existing.name}`,
      );
      return success("Policy deleted");
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to delete policy", error);
    }
  }

  /**
   * Panel → Device → Apps → Hide / Show. Always policy-wide: every device on
   * this policy gets the change (pushed right away).
   *
   *  Hide → add to "Always-blocked packages" (wins over the Apps tab).
   *  Show → remove from that list; if the policy would still hide it (it's on
   *         the Apps tab as Blocked, or Allowlist mode doesn't list it), it is
   *         put on the Apps tab as Available.
   */
  async setAppVisibility(
    id: number,
    dto: AppVisibilityDto,
    hide: boolean,
    issuer: AuthenticatedUser,
  ) {
    try {
      const policy = await this.prisma.policies.findUnique({
        where: { id },
        include: { apps: { include: { managedAppInfo: true } } },
      });
      if (!policy) return notFound(`Policy #${id} not found`);
      assertSameOrg(issuer, policy.orgId);

      const pkg = dto.packageName;
      const entry = policy.apps.find(
        (a) => a.managedAppInfo.packageName === pkg,
      );
      if (hide) {
        const reason = cannotHideReason(
          pkg,
          this.env.AGENT_ADMIN_COMPONENT.split("/")[0],
        );
        if (reason) return badRequest(reason);
        if (entry?.managedAppInfo.isFieldApp) {
          return badRequest(
            "The field force app can't be hidden — use Quarantine instead",
          );
        }
      }

      const config = withDefaults(policy.config as unknown as PolicyConfigDto);
      const blocked = new Set(config.blockedPackages ?? []);
      if (hide) blocked.add(pkg);
      else blocked.delete(pkg);
      const nextConfig = {
        ...(policy.config as object),
        blockedPackages: [...blocked],
      } as PolicyConfigDto;

      await this.prisma.$transaction(async (tx) => {
        await tx.policies.update({
          where: { id },
          data: {
            config: nextConfig as unknown as Prisma.InputJsonValue,
            version: { increment: 1 },
          },
        });
        if (hide) return;
        // Show: make sure nothing else in the policy keeps it hidden
        if (entry && entry.installType === "BLOCKED") {
          await tx.policyApps.update({
            where: { id: entry.id },
            data: { installType: "AVAILABLE" },
          });
        } else if (
          !entry &&
          hiddenByPolicy(pkg, !!dto.isSystem, nextConfig, policy.apps)
        ) {
          const app = await tx.managedApps.upsert({
            where: {
              orgId_packageName: { orgId: policy.orgId, packageName: pkg },
            },
            update: { isActive: true },
            create: {
              uid: generateUid(),
              orgId: policy.orgId,
              packageName: pkg,
              title: dto.title?.trim() || pkg,
            },
          });
          await tx.policyApps.upsert({
            where: {
              policyId_managedAppId: { policyId: id, managedAppId: app.id },
            },
            update: { installType: "AVAILABLE" },
            create: {
              policyId: id,
              managedAppId: app.id,
              installType: "AVAILABLE",
            },
          });
        }
      });

      const syncResult = await this.sync.syncPolicyDevices(id);
      await this.log(
        hide ? "APP_HIDE" : "APP_SHOW",
        id,
        policy.orgId,
        issuer,
        `${hide ? "Hid" : "Showed"} ${pkg}`,
        {
          packageName: pkg,
          syncResult,
        },
      );
      return success(
        hide
          ? `${dto.title || pkg} hidden on every device using "${policy.name}"`
          : `${dto.title || pkg} shown on every device using "${policy.name}"`,
        { sync: syncResult },
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError(
        `Failed to change the app: ${errorToMessage(error)}`,
        error,
      );
    }
  }

  private log(
    action: string,
    id: number,
    orgId: number,
    issuer: AuthenticatedUser,
    description: string,
    additionalInfo?: Record<string, unknown>,
  ) {
    return this.actionLogger.logAction(
      {
        referenceId: id,
        referenceType: "POLICY",
        action,
        context: `PoliciesService.${action}`,
        description,
        additionalInfo: (additionalInfo ?? null) as any,
        orgId,
      },
      issuer,
    );
  }
}

/** Never show device secrets in the admin panel. */
function redactSecrets(policy: any) {
  const copy = JSON.parse(JSON.stringify(policy));
  // AMAPI → applications[], agent → apps[]
  for (const app of [...(copy.applications ?? []), ...(copy.apps ?? [])]) {
    if (app.managedConfiguration?.mdm_device_secret) {
      app.managedConfiguration.mdm_device_secret = "***";
    }
  }
  return copy;
}
