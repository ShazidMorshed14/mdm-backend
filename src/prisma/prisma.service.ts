import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { connectWithRetry } from "./connect-with-retry";

@Injectable()
export class PrismaService
  extends PrismaClient<Prisma.PrismaClientOptions, "query" | "error">
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private slowQueryThresholdMs = Number(process.env.PRISMA_SLOW_QUERY_MS ?? 200);

  constructor() {
    super({
      log: [
        { emit: "event", level: "query" },
        { emit: "stdout", level: "warn" },
        { emit: "event", level: "error" },
      ],
    });
  }

  async onModuleInit() {
    if (
      process.env.PRISMA_SLOW_QUERY_LOG === "true" ||
      process.env.NODE_ENV === "development"
    ) {
      this.$on("query", (event) => {
        if (event.duration < this.slowQueryThresholdMs) return;
        this.logger.warn(`Slow query (${event.duration}ms): ${event.query}`);
      });
    }
    this.$on("error", (event) => this.logger.error(event.message));

    await connectWithRetry(this, this.logger, "Database");
    this.logger.log("Database connected");
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log("Database disconnected");
  }

  /** Transaction helper with an extended timeout (bulk ops). */
  async executeInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number },
  ): Promise<T> {
    return this.$transaction(fn, {
      maxWait: options?.maxWait ?? 10000,
      timeout: options?.timeout ?? 30000,
    });
  }
}
