import { SetMetadata } from "@nestjs/common";
import { RATE_LIMIT_KEY } from "@common/guards/rate-limit.guard";

/**
 * Override rate limit for a specific route or controller.
 *
 * @example
 * @RateLimit(5, 60)  // 5 requests per 60 seconds
 * @Post('login')
 * login() { ... }
 */
export const RateLimit = (max: number, windowSeconds: number) =>
  SetMetadata(RATE_LIMIT_KEY, { max, windowSeconds });
