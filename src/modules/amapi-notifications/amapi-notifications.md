# amapi-notifications

## Purpose
Receives Google's device notifications over **Cloud Pub/Sub** and turns them into state changes: enrollment completed, status reports (apps, compliance, battery, security posture), command results.

## Core entities & invariants
- `AmapiNotifications` — every message stored once (`messageId` unique) → redelivery is harmless.

## Key flows
- `PubsubListenerService` (streaming pull on `PUBSUB_SUBSCRIPTION`, when `PUBSUB_ENABLED=true`) → `handle(messageId, notificationType, data)` → ack.
- `ENROLLMENT` / `STATUS_REPORT` → `DeviceStateService.apply` → first report of a pending device marks its enrollment token USED → posture changed to `AT_RISK`/`POTENTIALLY_COMPROMISED` → `DEVICE_COMPROMISED` security event (immediate quarantine).
- `COMMAND` → `DeviceCommandsService.applyOperation`.
- `test` → logged (Google sends one when the topic is configured).

## Validation & authorization rules
`GET amapi-notifications` — SUPER_ADMIN only (debug).

## Edge cases & gotchas
- Processing errors are stored on the row (`errorMessage`) and the message is still acked, so a bad payload can't loop forever.
- Without Pub/Sub, use `POST devices/:id/refresh` and `POST devices/commands/:id/refresh` (polling).

## External dependencies
DevicesModule, EnrollmentModule, SecurityEventsModule. Env: `PUBSUB_*`, `GCP_PROJECT_ID`.

## Open questions
- Push-subscription endpoint (HTTPS) alternative for serverless deployments.
