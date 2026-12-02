# users

## Purpose
Admin-panel accounts. Every user belongs to one organization, except SUPER_ADMIN (`orgId = null`).

## Core entities & invariants
- `Users` — unique `email`, unique `phone`, argon2 `password`.
- SUPER_ADMIN users have `orgId = null`; every other role must have an `orgId`.
- Users are never hard-deleted (they own audit logs); `DELETE` sets `status = INACTIVE`.

## Key flows
- Create → `POST users` (ORG_ADMIN creates in own org; SUPER_ADMIN passes `orgId`).
- Update → `PATCH users/:id`. Changing role, status or password **revokes the user's session**.
- Unlock after failed logins → `PATCH users/:id { resetLoginAttempts: true }`.

## Validation & authorization rules
- All endpoints: `@Roles(ORG_ADMIN)` (SUPER_ADMIN passes).
- Only SUPER_ADMIN can create/grant SUPER_ADMIN.
- A user cannot change their own role or status.
- Tenant scoping via `resolveOrgFilter` / `assertSameOrg`.

## Edge cases & gotchas
_None._

## External dependencies
AuthenticationService (hashing, session revoke).

## Open questions
- Invite-by-email flow instead of admin-set passwords.
