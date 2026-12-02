# google

## Purpose
Single gateway to Google APIs: the **Android Management API** (enterprises, policies, enrollment tokens, devices, commands) and **Play Integrity** (decoding the field app's integrity tokens). No other module imports `googleapis`.

## Core entities & invariants
_None._ Stateless clients. Credentials come from the service-account key at `GOOGLE_APPLICATION_CREDENTIALS`.

## Key flows
- `AmapiService.patchPolicy` is create-or-replace; Google returns the new policy `version` which callers store as `Devices.desiredPolicyVersion`.
- `AmapiService.deleteDevice` **factory-resets** a fully managed device.

## Validation & authorization rules
Callers are responsible for tenant checks before calling Google.

## Edge cases & gotchas
- Clients are created lazily so the app boots without a key file; the first Google call then fails with 503 and a clear message.
- Google errors: use `errorToMessage()` from `@common/utils/response` to surface Google's message to the admin.

## External dependencies
Env: `GCP_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS`, `PUBSUB_*`.

## Open questions
- Add a `DeviceProvider` interface when a custom-DPC agent is introduced (phase 3).
