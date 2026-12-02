# MANUSH-MDM-BACKEND — AI Agent Guide

Single source of truth for AI coding assistants (and humans) working in this repo. Same conventions as the AKTCL ECRM backend.

## What this project is

**Android MDM control server** — NestJS 10 + Prisma 5 + PostgreSQL + Redis + Google **Android Management API (AMAPI)**.
Admins (React panel) control fully managed Android devices: allowed apps, runtime permissions, location/camera controls, restrictions, kiosk, app updates, remote commands. The company's **field force app** (Flutter) runs on the devices and reports locations / spoofing signals.

- Entry point: [src/main.ts](src/main.ts) — global prefix `api/v1`, Swagger at `/api/docs` (dev only)
- Module registry: [src/app.module.ts](src/app.module.ts)
- Schema: [prisma/schema.prisma](prisma/schema.prisma) — Int PKs + `uid`, PascalCase plural models, snake_case tables (`@@map`), camelCase fields (`@map`)

## Run commands

| Task | Command |
| --- | --- |
| Install | `npm install` |
| Infra (Postgres + Redis) | `docker compose --env-file=./configs/.env.development up -d` |
| Dev server | `npm run dev` |
| Typecheck | `npm run typecheck` |
| Prisma generate | `npm run prisma:generate` |
| Migrate (dev) | `npm run migrate:dev -- --name <name>` |
| Migrate (prod) | `npm run migrate:prod` |
| Seed | `npm run seed:dev` |

## Path aliases

```
@/*        → src/*
@common/*  → src/common/*
@modules/* → src/modules/*
```

## Architecture in one picture

```
React panel ──JWT──▶ NestJS ──▶ AmapiService ──▶ Google AMAPI ──▶ Android Device Policy app (on device)
                       ▲                                   │
                       │ Pub/Sub (ENROLLMENT/STATUS/COMMAND)│
                       └───────────────────────────────────┘
Field force app ──x-device-id/secret──▶ /mobile/device/*  (locations, spoofing events, Play Integrity)
```

**Two providers per device** (`Devices.provider`): `AMAPI` (above) or `AGENT` — our own Manush Shield agent app
(`../manush-mdm-agent-app`) that checks in at `/agent/*`. See [agent.md](src/modules/agent/agent.md).

```
React panel ──▶ NestJS ──(provider=AGENT)── /agent/checkin · /agent/policy ◀── Manush Shield agent (device owner)
```

Key design rules:
0. **Never assume AMAPI.** Branch on `device.provider` (`isEnrolled()` in device-commands.service.ts); `PolicySyncService.syncDevice` already does.
1. **Policies are stored in OUR format** (`Policies.config` = `PolicyConfigDto`) and compiled by pure functions — [policy-compiler.ts](src/modules/policies/policy-compiler.ts) (AMAPI) and [agent-policy-compiler.ts](src/modules/policies/agent-policy-compiler.ts) (agent). Never store provider JSON. A new policy field must be handled by both compilers (and the agent's `policy_applier.dart`).
2. **One AMAPI policy per device** (`enterprises/x/policies/d-<deviceUid>`) so each device's field app gets its own credentials through managed configuration.
3. **Only [AmapiService](src/modules/google/amapi.service.ts) talks to Google.**
4. **Tenant scoping everywhere** — use `resolveOrgFilter` / `requireOrgId` / `assertSameOrg` from [tenant.util.ts](src/common/utils/tenant.util.ts). SUPER_ADMIN has `orgId = null`.

## Module layout (the convention)

```
src/modules/<kebab-name>/
  <name>.module.ts
  <name>.controller.ts      # @ApiTags, @WebRoute()/@AppRoute(), @SwaggerAuth(), @Controller('<plural>')
  <name>.service.ts         # returns success()/badRequest()/... envelopes
  <name>.md                 # business-logic spec — read first, update with behavior changes
  dto/<name>.dto.ts
```

### Controller pattern

```ts
@Get(":id")
async findOne(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
  const result = await this.service.findOne(id, user);
  return res.status(result.status).json(result);
}
```

### Service pattern

```ts
async update(id: number, dto: UpdateFooDto, issuer: AuthenticatedUser) {
  try {
    const existing = await this.prisma.foos.findUnique({ where: { id } });
    if (!existing) return notFound(`Foo #${id} not found`);
    assertSameOrg(issuer, existing.orgId);          // throws 403
    const row = await this.prisma.foos.update({ where: { id }, data: dto });
    await this.actionLogger.logAction({ referenceId: id, referenceType: "FOO", action: "UPDATE", context: "FoosService.update", orgId: existing.orgId }, issuer);
    return success("Foo updated", row);
  } catch (error) {
    rethrowHttp(error);                              // let 403/401 through
    return serverError("Failed to update foo", error);
  }
}
```

Envelopes ([response.ts](src/common/utils/response.ts)): web routes → `{ status, message, data }`; app routes → `{ status, message: { en, bn }, data }`. Lists return `PaginatedResult` (`{ items, meta }`) inside `data`.

## Auth model

Global guards in order: `RateLimitGuard` → `JwtAuthGuard` → `RolesGuard` (see app.module.ts).

- **Admin users**: three-header Redis session (`Authorization: Bearer <accessId>`, `x-refresh-token`, `x-validate-token`). Expired access tokens auto-rotate (new id in the `authorization` response header).
- **Every route requires a session** unless `@PublicRoute()` / `@Public()`.
- **Roles**: `@Roles(ROLE.ORG_ADMIN, ...)`; SUPER_ADMIN always passes. Role groups: `CONFIG_ADMIN_ROLES`, `DEVICE_OPERATOR_ROLES`.
- **Field app**: `@PublicRoute()` + `@UseGuards(DeviceAuthGuard)` + `@AppRoute()`; device via `@CurrentDevice()`.

Never add bespoke auth logic in controllers — use the decorators.

## Prisma conventions

| Rule | Example |
| --- | --- |
| Int PK + public uid | `id Int @id @default(autoincrement())`, `uid String @unique` |
| BigInt only for high-volume tables | `DeviceLocations.id BigInt` |
| Table mapping | `@@map("snake_case_plural")` |
| Column mapping | `createdAt DateTime @default(now()) @map("created_at")` |
| Relations | `orgInfo Organizations @relation(fields: [orgId], references: [id])` |
| Many-to-many | explicit join model (`PolicyApps`) |
| Enum mapping | `@@map("snake_case_enum_name")` |

Don't run `prisma migrate reset` / `db push --force-reset` on shared databases. Seed must stay idempotent (upserts).

## DTOs & validation

Global `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })`. Every DTO field needs a `class-validator` decorator **and** `@ApiProperty`/`@ApiPropertyOptional`. `UpdateXDto extends PartialType(CreateXDto)`. List queries extend `PaginationQueryDto`.

## Redis

Use `RedisService` from services (`get/set/getJson/setJson/getDel/withLock/cacheOrFetch/rateLimit`). Keys live in `REDIS_KEYS` ([constants](src/common/constants/index.ts)).

## Things NOT to do

- Don't import `googleapis` outside `modules/google`.
- Don't return `Devices.deviceSecretEnc` or a decrypted secret from any admin endpoint.
- Don't deny location at the policy top level (breaks Google Play services' fused location) — deny per app.
- Don't add a module without registering it in `app.module.ts`.
- Don't commit `configs/.env.*` (except `.env.example`) or anything in `keys/`.

## Health check before declaring work done

```bash
npm run typecheck && npx prisma validate
```
