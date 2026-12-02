import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";

type PrismaExecutor = PrismaService | Prisma.TransactionClient;

export interface ActionLogInput {
  referenceId?: number | null;
  referenceType?: string | null;
  action: string;
  context: string;
  description?: string | null;
  additionalInfo?: Prisma.InputJsonValue | null;
  orgId?: number | null;
}

/** Audit log — every admin write goes through here. Never throws. */
@Injectable()
export class ActionLogger {
  private readonly logger = new Logger(ActionLogger.name);

  constructor(private prisma: PrismaService) {}

  async logAction(
    input: ActionLogInput,
    issuer: { id?: number; orgId?: number | null } | null | undefined,
    tx?: Prisma.TransactionClient,
  ) {
    try {
      const db: PrismaExecutor = tx ?? this.prisma;
      await db.actionLogs.create({
        data: {
          referenceId: input.referenceId ?? null,
          referenceType: input.referenceType ?? null,
          action: input.action,
          context: input.context,
          description: input.description ?? null,
          additionalInfo: input.additionalInfo ?? Prisma.JsonNull,
          orgId: input.orgId ?? issuer?.orgId ?? null,
          userId: issuer?.id ?? null,
        },
      });
    } catch (error) {
      this.logger.warn(`Action not logged: ${(error as Error)?.message}`);
    }
  }
}
