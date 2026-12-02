# policies

## Purpose

Defines what a managed device may do: allowed/blocked apps, per-app permissions, location/camera/mic controls, restrictions (developer options, factory reset, USB…), kiosk, password and update rules. This module also **pushes** policies to Google.

## Core entities & invariants

- `Policies` — a **template** in OUR format (`config` = `PolicyConfigDto`). Never store AMAPI JSON in the DB.
- `PolicyApps` — the template's app list (install type, auto-update mode, permission grants, managed config, user-control lock). Unique `(policyId, managedAppId)`. At most **one field app** per policy and it can't be `BLOCKED`.
- **One AMAPI policy per device**: `enterprises/<ent>/policies/d-<deviceUid>`. Required so each device's field app receives its own `mdm_device_id` / `mdm_device_secret` through managed configuration.
- `Policies.version` increments on every config/app change. `Devices.desiredPolicyVersion` = version Google returned on the last push; `Devices.appliedPolicyVersion` = what the device reports. Different = not yet applied.
- At most one `isDefault` policy per org.

## Key flows

- **Compile** — `policy-compiler.ts` (pure function). Notable mappings:
  - `appMode: ALLOWLIST` → `playStoreMode: WHITELIST` (only listed apps installable).
  - `restrictions.developerOptionsDisabled` → `advancedSecurityOverrides.developerSettings = DEVELOPER_SETTINGS_DISABLED` (kills mock-location apps & adb).
  - `restrictions.untrustedAppsBlocked` → `untrustedAppsPolicy = DISALLOW_INSTALL` (no APK sideloading).
  - `location: ENFORCED` → `locationMode = LOCATION_ENFORCED`.
  - Field app → always `userControlSettings = USER_CONTROL_DISALLOWED` + managed config with device credentials.
  - `blockedPackages` → extra `BLOCKED` entries (known fake-GPS apps).
  - **Quarantine overlay** (device.isQuarantined): field app → `KIOSK`, every other policy app → `BLOCKED`, settings/status bar/navigation disabled.
- **Push** — `PolicySyncService.syncDevice` (Redis-locked per device) → `policies.patch`. Template edits (`PATCH policies/:id` with config, `PUT policies/:id/apps`) fan out to all its devices (concurrency 4) and return a `{ total, succeeded, failed[] }` summary.
- **Preview** — `GET policies/:id/preview[?deviceId=&quarantined=true]` returns the exact JSON (device secret redacted).

## Validation & authorization rules

- Write endpoints: ORG_ADMIN. Read: any org member. Tenant-scoped.
- Delete only when no device or enrollment token ever used the policy.

## Edge cases & gotchas

- **Never deny location at the top level**: Google Play services provides fused location; deny location per app instead (`permissionGrants` on that app).
- Managed-configuration keys must exist in the target app's `app_restrictions.xml`, otherwise Google rejects/ignores them.
- `withDefaults()` merges stored config over defaults, so adding a new config field never breaks old rows.
- A failed push leaves the device on its previous policy; `POST policies/:id/sync` or `POST devices/:id/sync-policy` retries.

## External dependencies

AmapiService, Redis lock `MDM:DEVICE-POLICY-SYNC:{deviceId}`, CryptoService (device secret). Used by: devices, enrollment, managed-apps, security-events.

## Open questions

- Move large fan-outs to a background queue (BullMQ) once fleets exceed a few hundred devices per policy.
