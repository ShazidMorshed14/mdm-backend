import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { PolicySyncService, SyncSummary } from "@modules/policies/policy-sync.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  conflict,
  created,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { assertSameOrg, requireOrgId, resolveOrgFilter } from "@common/utils/tenant.util";
import { generateUid } from "@common/utils/uid.util";
import {
  CreateManagedAppDto,
  GetManagedAppsQueryDto,
  SetMinimumVersionDto,
  UpdateManagedAppDto,
} from "./dto/managed-apps.dto";

@Injectable()
export class ManagedAppsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: PolicySyncService,
    private readonly actionLogger: ActionLogger,
  ) {}

  async create(dto: CreateManagedAppDto, issuer: AuthenticatedUser) {
    try {
      const orgId = requireOrgId(issuer, dto.orgId);
      if (dto.isFieldApp) {
        const existing = await this.prisma.managedApps.findFirst({
          where: { orgId, isFieldApp: true },
        });
        if (existing) return conflict(`Field app already set: ${existing.packageName}`);
      }
      const app = await this.prisma.managedApps.create({
        data: {
          uid: generateUid(),
          orgId,
          packageName: dto.packageName,
          title: dto.title,
          isFieldApp: !!dto.isFieldApp,
          minimumVersionCode: dto.minimumVersionCode,
          apkUrl: dto.apkUrl,
          apkVersionCode: dto.apkVersionCode,
          notes: dto.notes,
        },
      });
      await this.log("CREATE", app.id, orgId, issuer, `Added ${app.packageName}`);
      return created("App added to catalog", app);
    } catch (error) {
      rethrowHttp(error);
      if ((error as any)?.code === "P2002") return conflict("App already exists in the catalog");
      return serverError("Failed to add app", error);
    }
  }

  async findAll(query: GetManagedAppsQueryDto, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      const pagination = buildPagination(query);
      const where: Prisma.ManagedAppsWhereInput = {
        ...(orgId !== undefined && { orgId }),
        ...(query.isActive !== undefined && { isActive: query.isActive }),
        ...(query.search && {
          OR: [
            { title: { contains: query.search, mode: "insensitive" } },
            { packageName: { contains: query.search, mode: "insensitive" } },
          ],
        }),
      };
      const [items, total] = await Promise.all([
        this.prisma.managedApps.findMany({
          where,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: [{ isFieldApp: "desc" }, { title: "asc" }],
          include: { _count: { select: { policyApps: true } } },
        }),
        this.prisma.managedApps.count({ where }),
      ]);
      return success(
        "Managed apps",
        new PaginatedResult(items, total, { page: pagination.page, limit: pagination.take }),
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch apps", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const app = await this.prisma.managedApps.findUnique({
      where: { id },
      include: { policyApps: { include: { policyInfo: { select: { id: true, name: true } } } } },
    });
    if (!app) return notFound(`App #${id} not found`);
    assertSameOrg(issuer, app.orgId);
    return success("Managed app", app);
  }

  /**
   * Version distribution across the fleet — use it to watch an update roll out.
   * Data comes from AMAPI status reports (DeviceApplications).
   */
  async versionReport(id: number, issuer: AuthenticatedUser) {
    const app = await this.prisma.managedApps.findUnique({ where: { id } });
    if (!app) return notFound(`App #${id} not found`);
    assertSameOrg(issuer, app.orgId);

    const rows = await this.prisma.deviceApplications.groupBy({
      by: ["versionCode", "versionName"],
      where: {
        packageName: app.packageName,
        state: "INSTALLED",
        deviceInfo: { orgId: app.orgId, status: "ACTIVE" },
      },
      _count: { _all: true },
      orderBy: { versionCode: "desc" },
    });
    const activeDevices = await this.prisma.devices.count({
      where: { orgId: app.orgId, status: "ACTIVE" },
    });
    const installed = rows.reduce((n, r) => n + r._count._all, 0);
    return success("Version report", {
      packageName: app.packageName,
      minimumVersionCode: app.minimumVersionCode,
      activeDevices,
      notInstalled: Math.max(0, activeDevices - installed),
      versions: rows.map((r) => ({
        versionCode: r.versionCode,
        versionName: r.versionName,
        devices: r._count._all,
        belowMinimum:
          !!app.minimumVersionCode && (r.versionCode ?? 0) < app.minimumVersionCode,
      })),
    });
  }

  async update(id: number, dto: UpdateManagedAppDto, issuer: AuthenticatedUser) {
    try {
      const existing = await this.prisma.managedApps.findUnique({ where: { id } });
      if (!existing) return notFound(`App #${id} not found`);
      assertSameOrg(issuer, existing.orgId);

      if (dto.isFieldApp && !existing.isFieldApp) {
        const other = await this.prisma.managedApps.findFirst({
          where: { orgId: existing.orgId, isFieldApp: true, id: { not: id } },
        });
        if (other) return conflict(`Field app already set: ${other.packageName}`);
      }

      const app = await this.prisma.managedApps.update({ where: { id }, data: dto });
      const affectsDevices =
        dto.isFieldApp !== undefined ||
        dto.isActive !== undefined ||
        dto.minimumVersionCode !== undefined ||
        dto.apkUrl !== undefined ||
        dto.apkVersionCode !== undefined;
      const syncResult = affectsDevices ? await this.sync.syncAppDevices(id) : null;

      await this.log("UPDATE", id, existing.orgId, issuer, `Updated ${app.packageName}`, {
        ...dto,
        syncResult,
      });
      return success("App updated", { app, sync: syncResult });
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to update app", error);
    }
  }

  /**
   * "Mandatory update" button: after publishing a new release on Play, set the
   * minimum versionCode — every device below it is forced to update.
   */
  async setMinimumVersion(id: number, dto: SetMinimumVersionDto, issuer: AuthenticatedUser) {
    const existing = await this.prisma.managedApps.findUnique({ where: { id } });
    if (!existing) return notFound(`App #${id} not found`);
    assertSameOrg(issuer, existing.orgId);
    if (existing.minimumVersionCode && dto.minimumVersionCode < existing.minimumVersionCode) {
      return badRequest(
        `Minimum version can't go down (currently ${existing.minimumVersionCode}) — devices can't downgrade`,
      );
    }
    return this.update(id, { minimumVersionCode: dto.minimumVersionCode }, issuer);
  }

  /**
   * Deletes the catalog entry and takes the app out of every policy that uses it,
   * then re-syncs those policies. Nothing is uninstalled from phones.
   */
  async remove(id: number, issuer: AuthenticatedUser) {
    try {
      const app = await this.prisma.managedApps.findUnique({
        where: { id },
        include: { policyApps: { select: { policyId: true } } },
      });
      if (!app) return notFound(`App #${id} not found`);
      assertSameOrg(issuer, app.orgId);

      const policyIds = app.policyApps.map((p) => p.policyId);
      await this.prisma.$transaction([
        this.prisma.policyApps.deleteMany({ where: { managedAppId: id } }),
        this.prisma.policies.updateMany({
          where: { id: { in: policyIds } },
          data: { version: { increment: 1 } },
        }),
        this.prisma.managedApps.delete({ where: { id } }),
      ]);

      const syncs: SyncSummary[] = [];
      for (const policyId of policyIds) syncs.push(await this.sync.syncPolicyDevices(policyId));
      const sync = {
        total: syncs.reduce((n, s) => n + s.total, 0),
        succeeded: syncs.reduce((n, s) => n + s.succeeded, 0),
        failed: syncs.flatMap((s) => s.failed),
      };
      await this.log("DELETE", id, app.orgId, issuer, `Deleted ${app.packageName}`, {
        packageName: app.packageName,
        policyIds,
        sync,
      });
      return success(`${app.title} deleted from the catalog`, { sync });
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to delete app", error);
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
        referenceType: "MANAGED_APP",
        action,
        context: `ManagedAppsService.${action}`,
        description,
        additionalInfo: (additionalInfo ?? null) as any,
        orgId,
      },
      issuer,
    );
  }
}
