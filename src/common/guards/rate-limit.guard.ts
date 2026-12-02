import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request, Response } from "express";
import { RedisService } from "@/redis/redis.service";
import {
  PUBLIC_ROUTE_OPTIONS_KEY,
  PublicRouteOptions,
} from "@common/decorators/public-route.decorator";

export const RATE_LIMIT_KEY = "rateLimit:options";

/**
 * Guard-based rate limiter with per-route configuration.
 *
 * Priority (highest → lowest):
 * 1. @PublicRoute({ rateLimit: { max, windowSeconds } })
 * 2. @RateLimit(max, windowSeconds)
 * 3. Global defaults from env (RATE_LIMIT_MAX, RATE_LIMIT_WINDOW)
 * 4. @PublicRoute({ rateLimit: false }) — disable entirely
 *
 * RATE_LIMIT_ENABLED=false turns the guard off globally.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly enabled: boolean;
  private readonly defaultMax: number;
  private readonly defaultWindow: number;

  constructor(
    private readonly redis: RedisService,
    private readonly reflector: Reflector,
  ) {
    this.enabled = process.env.RATE_LIMIT_ENABLED !== "false";
    this.defaultMax = parseInt(process.env.RATE_LIMIT_MAX || "200", 10);
    this.defaultWindow = parseInt(process.env.RATE_LIMIT_WINDOW || "60", 10);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.enabled) return true;

    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    const config = this.resolveConfig(targets);
    if (config === false) return true;

    const { max, windowSeconds } = config;
    const identifier =
      request.user?.id?.toString() ??
      (request.headers["x-device-id"] as string | undefined) ??
      request.ip ??
      "unknown";
    const routeKey = `${request.method}:${request.route?.path || request.path}`;

    const result = await this.redis.rateLimit(
      `${routeKey}:${identifier}`,
      max,
      windowSeconds,
    );

    response.setHeader("X-RateLimit-Limit", max);
    response.setHeader("X-RateLimit-Remaining", Math.max(0, result.remaining));

    if (!result.allowed) {
      response.setHeader("Retry-After", result.retryAfter ?? windowSeconds);
      throw new HttpException(
        {
          status: HttpStatus.TOO_MANY_REQUESTS,
          message: "Too many requests, please try again later",
          retryAfter: result.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  private resolveConfig(
    targets: Function[],
  ): { max: number; windowSeconds: number } | false {
    const publicOpts = this.reflector.getAllAndOverride<PublicRouteOptions>(
      PUBLIC_ROUTE_OPTIONS_KEY,
      targets,
    );
    if (publicOpts?.rateLimit === false) return false;
    if (publicOpts?.rateLimit && typeof publicOpts.rateLimit === "object") {
      return publicOpts.rateLimit;
    }

    const explicit = this.reflector.getAllAndOverride<{
      max: number;
      windowSeconds: number;
    }>(RATE_LIMIT_KEY, targets);
    if (explicit) return explicit;

    return { max: this.defaultMax, windowSeconds: this.defaultWindow };
  }
}
