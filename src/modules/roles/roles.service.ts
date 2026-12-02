import { Injectable } from "@nestjs/common";
import { PrismaService } from "@/prisma/prisma.service";
import { serverError, success } from "@common/utils/response";

@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    try {
      const roles = await this.prisma.roles.findMany({ orderBy: { id: "asc" } });
      return success("Roles", roles);
    } catch (error) {
      return serverError("Failed to fetch roles", error);
    }
  }
}
