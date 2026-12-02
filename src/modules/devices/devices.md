# devices

## Purpose

Inventory and remote control of enrolled phones: status, hardware, installed apps, compliance, location history, remote commands, quarantine and wipe.

## Core entities & invariants

- `Devices` — created by enrollment (`PENDING_ENROLLMENT`), activated by the ENROLLMENT notification. `DELETED` rows are kept for history and hidden from lists by default.
- `deviceSecretEnc` is **never** returned by any endpoint.
- `DeviceApplications` — replaced wholesale on every status report that contains app reports.
- `DeviceCommands` — one row per command; `operationName` links it to Google's long-running operation.
- Policy sync state: `policySynced = appliedPolicyVersion >= desiredPolicyVersion`.

## Key flows

- **State updates** — `DeviceStateService.apply(remoteDevice)` maps Google's `Device` (status, hardware/software, IMEI, battery, posture, compliance, applied policy version, app reports, field-app version). Matched by `amapiName`, else by `enrollmentTokenData.deviceUid`.
- **Commands** `POST devices/:id/commands` → `devices.issueCommand` → stored as PENDING → COMMAND notification (or `POST devices/commands/:id/refresh`) sets SUCCEEDED/FAILED.
- **Quarantine** `POST devices/:id/quarantine` → `isQuarantined=true` → policy re-pushed with the quarantine overlay (field app as single-app kiosk, everything else blocked). Optional LOCK. **Release** reverses it.
- **Move policy** `PATCH devices/:id { policyId }` → re-push.
- **Wipe** `POST devices/:id/wipe { password }` → re-auth → `devices.delete` (factory reset) → status DELETED, per-device AMAPI policy removed.

## Validation & authorization rules

- Read: org members. Commands / quarantine / policy move: ORG_ADMIN, OPERATOR. Wipe: ORG_ADMIN + own password.
- Every lookup goes through `assertSameOrg`.

## Edge cases & gotchas

- `RESET_PASSWORD` with an empty password removes the screen lock.
- Quarantine without a field app in the policy only flags the device (nothing is blocked) — add the field app to every policy.
- Wipe of a never-enrolled (pending) device just retires the row.

## External dependencies

AmapiService, PolicySyncService, AuthenticationService (re-auth). Used by: amapi-notifications, security-events.

## Open questions

- Bulk actions (lock/move policy for a selection).
- Device groups/tags.
