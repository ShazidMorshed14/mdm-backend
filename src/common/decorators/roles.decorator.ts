import { SetMetadata } from "@nestjs/common";

export const ROLES_KEY = "roles";

/**
 * Restrict a route to specific roles. Enforced by the global RolesGuard.
 * SUPER_ADMIN always passes.
 *
 * @example
 * @Roles(ROLE.ORG_ADMIN, ROLE.OPERATOR)
 * @Post(':id/commands')
 * issueCommand() { ... }
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
