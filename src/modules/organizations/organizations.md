# organizations

## Purpose
Tenants. Each customer company is one organization, bound to exactly one Android Enterprise (see `android-enterprise`).

## Core entities & invariants
- `Organizations` — `amapiEnterpriseName` is unique (one enterprise per org) and null until binding completes.
- Every org-owned row (`Devices`, `Policies`, `ManagedApps`, `EnrollmentTokens`, `SecurityEvents`, non-super `Users`) carries `orgId`.

## Key flows
- SUPER_ADMIN creates the org → creates its ORG_ADMIN user (`POST users` with `orgId`) → ORG_ADMIN binds Android Enterprise.
- `status = INACTIVE` blocks logins for that org's users (LoginGuard).

## Validation & authorization rules
- Create / list / update: SUPER_ADMIN only.
- `GET organizations/me` and `GET organizations/:id`: org members (own org only).

## Edge cases & gotchas
- Organizations are never deleted (devices + audit history). Deactivate instead.

## External dependencies
_None._

## Open questions
- Self-serve signup + billing (phase 4).
