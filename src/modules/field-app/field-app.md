# field-app

## Purpose
API for **your field force app** (Flutter). It is how the app proves which managed device it runs on, uploads locations, reports spoofing it detects, and runs Play Integrity checks.

## Core entities & invariants
- Auth = `x-device-id` (`Devices.uid`) + `x-device-secret`, both pushed to the app by AMAPI **managed configuration** (`mdm_device_id`, `mdm_device_secret`, plus `api_base_url`). Only that app on that device can read them. Verified by `DeviceAuthGuard` (constant-time compare against the AES-encrypted secret).
- `DeviceLocations` — every uploaded point is stored, including mocked/flagged ones (evidence).
- Integrity nonces: Redis `MDM:INTEGRITY-NONCE:{deviceUid}:{nonce}`, 5 min, single use.

## Key flows
- `GET mobile/device/config` → `{ isQuarantined, minimumVersionCode, integrityCheckRequired, ... }`. App blocks itself if quarantined or below the minimum version.
- `POST mobile/device/locations { points[] }` → sorted by time → flag points that are mocked, in the future (> 5 min), or imply > `SECURITY_MAX_SPEED_KMH` over > 500 m → store → update `Devices.last*` from the last trusted point → at most one `MOCK_LOCATION` and one `IMPOSSIBLE_SPEED` event per batch.
- `POST mobile/device/security-events { type, details }` → rules engine.
- Play Integrity: `POST integrity/nonce` → app calls `IntegrityManager.requestIntegrityToken(nonce)` → `POST integrity/verify { integrityToken }` → decode with Google → require nonce match, package match, token age, `PLAY_RECOGNIZED`, `MEETS_DEVICE_INTEGRITY`. Failures → `INTEGRITY_FAILED` / `APP_TAMPERED` (→ immediate quarantine).

## Validation & authorization rules
- `@PublicRoute()` (skips user JWT) + `@UseGuards(DeviceAuthGuard)`.
- Responses are bilingual `{ en, bn }` (`@AppRoute`).
- Rate-limited per device.

## Edge cases & gotchas
- With `PLAY_INTEGRITY_ENABLED=false` verify returns `passed: true, skipped: true` — for development only.
- A bad/reused nonce or an old token alone fails the check but does **not** raise a security event (usually a retry bug).
- Deleted devices are rejected by the guard.

## External dependencies
SecurityEventsService, PlayIntegrityService, Redis.

## Open questions
- Server-side cross-check of GPS against cell/Wi-Fi network location.
