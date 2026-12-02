# enrollment

## Purpose
Creates the QR code a factory-reset phone scans to become a fully managed device of the org.

## Core entities & invariants
- `EnrollmentTokens` — one-time (`oneTimeOnly`), `PERSONAL_USAGE_DISALLOWED` (company-owned, fully managed), pre-bound to exactly one `Devices` row.
- The device row is created immediately with `status = PENDING_ENROLLMENT`, a random secret (encrypted at rest) and its own AMAPI policy `d-<deviceUid>`.
- Token `additionalData` = `{ deviceUid, orgUid }` — Google echoes it back on the enrolled device as `enrollmentTokenData`.

## Key flows
1. `POST enrollment-tokens { policyId?, label, assignedTo, employeeCode, durationDays }`
   → org must be bound → create device → `PolicySyncService.syncDevice` → `enrollmentTokens.create` → save → return `qrCode` (render as QR in the panel).
2. On the phone: factory reset → tap the welcome screen 6× → Wi-Fi → scan.
3. Google sends `ENROLLMENT` (Pub/Sub) → amapi-notifications activates the device and calls `markUsed`.
4. `DELETE enrollment-tokens/:id` revokes an ACTIVE token; the pending device becomes `DELETED` and its AMAPI policy is removed.

## Validation & authorization rules
- Create / revoke: ORG_ADMIN or OPERATOR. Read: org members.
- Policy must belong to the same org. Without `policyId` the org's default policy is used.

## Edge cases & gotchas
- If any Google call fails during create, the pre-created device is marked `DELETED` (no orphan PENDING rows).
- Expired tokens are flipped to `EXPIRED` lazily when listing.

## External dependencies
AmapiService, PolicySyncService, CryptoService. Used by amapi-notifications (`markUsed`).

## Open questions
- Bulk QR generation (CSV of employees → one token each) for rollout days.
- Zero-touch / Samsung Knox enrollment for large fleets.


## Agent enrollments (provider = AGENT)

`POST /enrollment-tokens { provider: "AGENT", … }` → no Google call and no Android Enterprise binding needed.
`value` = enrollment code `XXXX-XXXX-XXXX` (unique, single use), `qrCode` = Android device-owner provisioning JSON
(admin extras carry `enrollment_code` + `api_base_url`) or `null` when `AGENT_APK_URL` / `AGENT_APK_SIGNATURE_CHECKSUM`
are not set. The agent redeems the code at `POST /agent/enroll` (see `modules/agent/agent.md`). Default provider stays `AMAPI`
for API callers; the panel defaults to `AGENT`.
