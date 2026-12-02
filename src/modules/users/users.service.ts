import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { AuthenticationService } from "@modules/authentication/authentication.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  created,
  forbidden,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import {
  assertSameOrg,
  isSuperAdmin,
  requireOrgId,
  resolveOrgFilter,
} from "@common/utils/tenant.util";
import { generateUid } from "@common/utils/uid.util";
import { ROLE } from "@common/constants";
import { CreateUserDto, GetUsersQueryDto, UpdateUserDto } from "./dto/users.dto";

const USER_PUBLIC_SELECT = {
  id: true,
  uid: true,
  email: true,
  phone: true,
  name: true,
  status: true,
  loginAttempts: true,
  lastLoginAt: true,
  orgId: true,
  createdAt: true,
  updatedAt: true,
  roleInfo: { select: { id: true, name: true, title: true } },
  orgInfo: { select: { id: true, uid: true, name: true } },
} satisfies Prisma.UsersSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthenticationService,
    private readonly actionLogger: ActionLogger,
  ) {}

  async create(dto: CreateUserDto, issuer: AuthenticatedUser) {
    try {
      if (dto.role === ROLE.SUPER_ADMIN && !isSuperAdmin(issuer)) {
        return forbidden("Only SUPER_ADMIN can create another SUPER_ADMIN");
      }
      const orgId =
        dto.role === ROLE.SUPER_ADMIN ? null : requireOrgId(issuer, dto.orgId);

      const role = await this.prisma.roles.findUnique({ where: { name: dto.role } });
      if (!role) return badRequest(`Unknown role ${dto.role}`);

      const user = await this.prisma.users.create({
        data: {
          uid: generateUid(),
          email: dto.email,
          phone: dto.phone,
          name: dto.name,
          password: await this.auth.hashPassword(dto.password),
          roleId: role.id,
          orgId,
        },
        select: USER_PUBLIC_SELECT,
      });

      await this.actionLogger.logAction(
        {
          referenceId: user.id,
          referenceType: "USER",
          action: "CREATE",
          context: "UsersService.create",
          description: `Created ${dto.role} ${dto.email}`,
          orgId,
        },
        issuer,
      );
      return created("User created", user);
    } catch (error) {
      rethrowHttp(error);
      if ((error as any)?.code === "P2002") return badRequest("Email or phone already in use");
      return serverError("Failed to create user", error);
    }
  }

  async findAll(query: GetUsersQueryDto, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      const pagination = buildPagination(query);
      const where: Prisma.UsersWhereInput = {
        ...(orgId !== undefined && { orgId }),
        ...(query.status && { status: query.status }),
        ...(query.search && {
          OR: [
            { name: { contains: query.search, mode: "insensitive" } },
            { email: { contains: query.search, mode: "insensitive" } },
            { phone: { contains: query.search } },
          ],
        }),
      };
      const [items, total] = await Promise.all([
        this.prisma.users.findMany({
          where,
          select: USER_PUBLIC_SELECT,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: { id: "desc" },
        }),
        this.prisma.users.count({ where }),
      ]);
      return success(
        "Users",
        new PaginatedResult(items, total, { page: pagination.page, limit: pagination.take }),
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch users", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const user = await this.prisma.users.findUnique({
      where: { id },
      select: USER_PUBLIC_SELECT,
    });
    if (!user) return notFound(`User #${id} not found`);
    assertSameOrg(issuer, user.orgId);
    return success("User", user);
  }

  async update(id: number, dto: UpdateUserDto, issuer: AuthenticatedUser) {
    try {
      const existing = await this.prisma.users.findUnique({ where: { id } });
      if (!existing) return notFound(`User #${id} not found`);
      assertSameOrg(issuer, existing.orgId);

      if (dto.role === ROLE.SUPER_ADMIN && !isSuperAdmin(issuer)) {
        return forbidden("Only SUPER_ADMIN can grant SUPER_ADMIN");
      }
      if (id === issuer.id && (dto.status || dto.role)) {
        return badRequest("You cannot change your own role or status");
      }

      const data: Prisma.UsersUpdateInput = {
        ...(dto.email && { email: dto.email }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.name && { name: dto.name }),
        ...(dto.status && { status: dto.status }),
        ...(dto.resetLoginAttempts && { loginAttempts: 0 }),
        ...(dto.password && { password: await this.auth.hashPassword(dto.password) }),
      };
      if (dto.role) {
        const role = await this.prisma.roles.findUnique({ where: { name: dto.role } });
        if (!role) return badRequest(`Unknown role ${dto.role}`);
        data.roleInfo = { connect: { id: role.id } };
      }

      const user = await this.prisma.users.update({
        where: { id },
        data,
        select: USER_PUBLIC_SELECT,
      });

      // Role / status / password changes must not survive in an existing JWT.
      if (dto.role || dto.status || dto.password) {
        await this.auth.revokeSession(user.uid);
      }

      await this.actionLogger.logAction(
        {
          referenceId: id,
          referenceType: "USER",
          action: "UPDATE",
          context: "UsersService.update",
          additionalInfo: { ...dto, password: dto.password ? "***" : undefined } as any,
          orgId: existing.orgId,
        },
        issuer,
      );
      return success("User updated", user);
    } catch (error) {
      rethrowHttp(error);
      if ((error as any)?.code === "P2002") return badRequest("Email or phone already in use");
      return serverError("Failed to update user", error);
    }
  }

  /** Soft delete — users own audit history, so rows are never removed. */
  async deactivate(id: number, issuer: AuthenticatedUser) {
    return this.update(id, { status: "INACTIVE" }, issuer);
  }
}
