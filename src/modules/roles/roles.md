# roles

## Purpose
Read-only list of the four fixed roles. Roles are seeded (`prisma/seed.ts`), not edited at runtime.

## Core entities & invariants
`Roles.name` ∈ `SUPER_ADMIN | ORG_ADMIN | OPERATOR | VIEWER` (see `ROLE` in common/constants).

| Role | Scope | Can do |
|---|---|---|
| SUPER_ADMIN | all orgs (`orgId = null`) | everything; passes every `@Roles()` check |
| ORG_ADMIN | own org | policies, apps, users, enterprise binding, devices, wipe |
| OPERATOR | own org | enroll devices, commands, quarantine/release |
| VIEWER | own org | read only |

## Key flows
`GET roles` → list.

## Validation & authorization rules
Any authenticated user.

## Edge cases & gotchas
_None._

## External dependencies
_None._

## Open questions
- Fine-grained permissions per role (like ECRM's RolePermissions) if customers ask for custom roles.
