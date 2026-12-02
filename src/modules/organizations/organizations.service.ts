import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  created,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { assertSameOrg } from "@common/utils/tenant.util";
import { generateUid } from "@common/utils/uid.util";
import {
  CreateOrganizationDto,
  GetOrganizationsQueryDto,
  UpdateOrganizationDto,
} from "./dto/organizations.dto";

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly actionLogger: ActionLogger,
  ) {}

  async create(dto: CreateOrganizationDto, issuer: AuthenticatedUser) {
    try {
      const org = await this.prisma.organizations.create({
        data: { uid: generateUid(), name: dto.name, contactEmail: dto.contactEmail },
      });
      await this.actionLogger.logAction(
        {
          referenceId: org.id,
          referenceType: "ORGANIZATION",
          action: "CREATE",
          context: "OrganizationsService.create",
          description: `Created organization ${org.name}`,
          orgId: org.id,
        },
        issuer,
      );
      return created("Organization created", org);
    } catch (error) {
      return serverError("Failed to create organization", error);
    }
  }

  async findAll(query: GetOrganizationsQueryDto) {
    try {
      const pagination = buildPagination(query);
      const where: Prisma.OrganizationsWhereInput = {
        ...(query.status && { status: query.status }),
        ...(query.search && { name: { contains: query.search, mode: "insensitive" } }),
      };
      const [items, total] = await Promise.all([
        this.prisma.organizations.findMany({
          where,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: { id: "desc" },
          include: { _count: { select: { devices: true, users: true } } },
        }),
        this.prisma.organizations.count({ where }),
      ]);
      return success(
        "Organizations",
        new PaginatedResult(items, total, { page: pagination.page, limit: pagination.take }),
      );
    } catch (error) {
      return serverError("Failed to fetch organizations", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const org = await this.prisma.organizations.findUnique({
      where: { id },
      include: { _count: { select: { devices: true, users: true, policies: true } } },
    });
    if (!org) return notFound(`Organization #${id} not found`);
    assertSameOrg(issuer, org.id);
    return success("Organization", org);
  }

  async update(id: number, dto: UpdateOrganizationDto, issuer: AuthenticatedUser) {
    try {
      const existing = await this.prisma.organizations.findUnique({ where: { id } });
      if (!existing) return notFound(`Organization #${id} not found`);
      if (Object.keys(dto).length === 0) return badRequest("Nothing to update");

      const org = await this.prisma.organizations.update({ where: { id }, data: dto });
      await this.actionLogger.logAction(
        {
          referenceId: id,
          referenceType: "ORGANIZATION",
          action: "UPDATE",
          context: "OrganizationsService.update",
          additionalInfo: dto as any,
          orgId: id,
        },
        issuer,
      );
      return success("Organization updated", org);
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to update organization", error);
    }
  }
}
