# authentication

## Purpose
Logs admin-panel users in and keeps their session. Same session model as the ECRM backend: JWTs live in Redis and the client only carries short opaque ids.

## Core entities & invariants
- `Users` (password = argon2 hash), `Roles`.
- **One live session per user** — a new login revokes the previous one.
- After 10 failed attempts the account is locked (`loginAttempts >= 10`) until an admin resets it (`PATCH /users/:id` with `resetLoginAttempts`).

## Key flows
- **Login** `POST auth/login` → `LoginGuard` verifies credentials, user status and org status → `issueSession` writes `USER-AUTH-TOKEN:{uid}:{aid}` / `USER-REFRESH-TOKEN:{uid}:{rid}` → returns `{ user, validateToken, accessToken, refreshToken }`.
- **Every request** sends `Authorization: Bearer <accessToken>`, `x-refresh-token`, `x-validate-token`. `JwtAuthGuard` auto-rotates an expired access token and returns the new id in the `authorization` response header.
- **Change password** → revokes the session.

## Validation & authorization rules
- `auth/login` and `auth/refresh` are public and rate-limited.
- The JWT payload carries `roleInfo` and `orgId`; role/org changes take effect on next login (users module revokes the session when it changes them).

## Edge cases & gotchas
- `AuthenticatedUser.orgId` is `null` for SUPER_ADMIN — always go through `resolveOrgFilter`/`requireOrgId` (common/utils/tenant.util.ts).

## External dependencies
Redis keys: `USER-AUTH-TOKEN:*`, `USER-REFRESH-TOKEN:*`, `SESSION-INDEX:user:*`. Env: `JWT_*`.

## Open questions
- 2FA for ORG_ADMIN before wipe actions (today wipe re-asks the password).
