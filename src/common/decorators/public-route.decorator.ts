import { applyDecorators, SetMetadata } from "@nestjs/common";
import { ApiSecurity } from "@nestjs/swagger";
import { IS_PUBLIC_KEY } from "./public.decorator";

export const PUBLIC_ROUTE_OPTIONS_KEY = "publicRoute:options";

export interface PublicRouteOptions {
  /**
   * Custom rate limit for this public route.
   * Set to false to disable rate limiting entirely on this route.
   */
  rateLimit?: { max: number; windowSeconds: number } | false;

  /**
   * Allow partial auth — if a valid token is present, attach the user,
   * but don't reject if absent.
   */
  optionalAuth?: boolean;
}

/**
 * Mark a route or controller as publicly accessible (no JWT required).
 *
 * Field-app routes use `@PublicRoute()` + `@UseGuards(DeviceAuthGuard)` —
 * they authenticate with device credentials instead of a user JWT.
 *
 * @example
 * @PublicRoute({ rateLimit: { max: 10, windowSeconds: 60 } })
 * @Post('login')
 * login(@Body() dto: LoginDto) { ... }
 */
export function PublicRoute(options?: PublicRouteOptions) {
  return applyDecorators(
    SetMetadata(IS_PUBLIC_KEY, true),
    SetMetadata(PUBLIC_ROUTE_OPTIONS_KEY, options ?? {}),
    ApiSecurity({}),
  );
}
