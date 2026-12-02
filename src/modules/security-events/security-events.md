# security-events

## Purpose
Anti-spoofing **rules engine** and the admin feed of security signals (fake GPS, developer options, failed Play Integrity, compromised device posture, impossible travel speed).

## Core entities & invariants
- `SecurityEvents` — immutable record + `actionTaken` (`ALERTED | QUARANTINED | LOCKED`) + resolution fields.
- Same device + type within 60 s is de-duplicated (returns the existing event).

## Key flows
`record({ deviceId, type, source, details })` → rules:

| Signal | Action |
|---|---|
| `INTEGRITY_FAILED`, `DEVICE_COMPROMISED`, `APP_TAMPERED` | Quarantine immediately (if `SECURITY_AUTO_QUARANTINE_ON_INTEGRITY_FAIL=true`) |
| `MOCK_LOCATION`, `IMPOSSIBLE_SPEED`, `DEV_OPTIONS_ENABLED` | Alert; quarantine when ≥ `SECURITY_QUARANTINE_THRESHOLD_24H` of these in 24 h |
| Anything else | Alert |

Quarantine = `DevicesService.quarantine` (field app becomes single-app kiosk). `SECURITY_LOCK_ON_QUARANTINE=true` also sends LOCK.

Admin: `GET security-events` (filters), `PATCH security-events/:id/resolve`. Releasing a device is a separate, deliberate action (`POST devices/:id/release`).

## Validation & authorization rules
Read: org members. Resolve: ORG_ADMIN / OPERATOR. Recording only happens server-side (field-app module, amapi-notifications).

## Edge cases & gotchas
- An already-quarantined device is not re-quarantined; the event is still stored as ALERTED.
- Resolving an event does **not** release the device.

## External dependencies
DevicesService. Called by: field-app, amapi-notifications. Env: `SECURITY_*`.

## Open questions
- Real-time push to the panel (WebSocket) and supervisor email/SMS.
