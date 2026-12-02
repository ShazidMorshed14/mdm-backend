import { Controller, Get, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { PublicRoute } from "@common/decorators/public-route.decorator";
import { PrismaService } from "@/prisma/prisma.service";
import { RedisService } from "@/redis/redis.service";
import { AmapiService } from "@modules/google/amapi.service";

@ApiTags("Health")
@Controller("health")
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly amapi: AmapiService,
  ) {}

  @PublicRoute({ rateLimit: false })
  @Get("live")
  @ApiOperation({ summary: "Liveness probe" })
  live(@Res() res: Response) {
    res.status(200).json({ status: "ok" });
  }

  @PublicRoute({ rateLimit: false })
  @Get("ready")
  @ApiOperation({ summary: "Readiness probe — DB + Redis" })
  async ready(@Res() res: Response) {
    const checks = { database: false, redis: false, googleCredentials: this.amapi.isConfigured() };
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      checks.database = true;
    } catch {
      /* not ready */
    }
    try {
      checks.redis = (await this.redis.client.ping()) === "PONG";
    } catch {
      /* not ready */
    }
    const ready = checks.database && checks.redis;
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unready", checks });
  }
}
