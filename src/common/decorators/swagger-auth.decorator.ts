import { applyDecorators } from "@nestjs/common";
import { ApiBearerAuth, ApiSecurity } from "@nestjs/swagger";

/**
 * Swagger-only metadata: marks an operation as requiring the three-header
 * session in the Swagger UI.
 *
 *   - Authorization: Bearer {accessId}
 *   - x-refresh-token: {refreshId}
 *   - x-validate-token: {validateToken}
 *
 * Runtime enforcement comes from the global JwtAuthGuard.
 */
export const SwaggerAuth = () =>
  applyDecorators(
    ApiBearerAuth("access-token"),
    ApiSecurity("refresh-token"),
    ApiSecurity("validate-token"),
  );

/** Swagger-only metadata for field-app routes (x-device-id + x-device-secret). */
export const SwaggerDeviceAuth = () =>
  applyDecorators(ApiSecurity("device-id"), ApiSecurity("device-secret"));
