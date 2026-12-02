import { ForbiddenException } from "@nestjs/common";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ROLE } from "@common/constants";

export function isSuperAdmin(user: AuthenticatedUser | null | undefined) {
  return user?.roleInfo?.name === ROLE.SUPER_ADMIN;
}

/**
 * Tenant scoping — the most important security rule in the system.
 *
 * - Org users are ALWAYS scoped to their own org; a requested orgId is ignored
 *   unless it matches.
 * - SUPER_ADMIN may pass `?orgId=` to act on any org. Without it they see all
 *   orgs on list endpoints (returns undefined = "no filter").
 */
export function resolveOrgFilter(
  user: AuthenticatedUser,
  requestedOrgId?: number | null,
): number | undefined {
  if (isSuperAdmin(user)) {
    return requestedOrgId ? Number(requestedOrgId) : undefined;
  }
  if (!user.orgId) {
    throw new ForbiddenException("User is not attached to an organization");
  }
  if (requestedOrgId && Number(requestedOrgId) !== user.orgId) {
    throw new ForbiddenException("You cannot access another organization");
  }
  return user.orgId;
}

/**
 * Like resolveOrgFilter but an org is REQUIRED (create endpoints, AMAPI calls).
 * SUPER_ADMIN must pass orgId explicitly.
 */
export function requireOrgId(
  user: AuthenticatedUser,
  requestedOrgId?: number | null,
): number {
  const orgId = resolveOrgFilter(user, requestedOrgId);
  if (!orgId) {
    throw new ForbiddenException(
      "orgId is required (SUPER_ADMIN must specify which organization)",
    );
  }
  return orgId;
}

/** Throws if a loaded record belongs to another org. */
export function assertSameOrg(
  user: AuthenticatedUser,
  recordOrgId: number | null | undefined,
) {
  if (isSuperAdmin(user)) return;
  if (!recordOrgId || recordOrgId !== user.orgId) {
    throw new ForbiddenException("You cannot access another organization");
  }
}
