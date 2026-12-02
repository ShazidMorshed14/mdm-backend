# Agent module (Manush Shield device agent, provider = AGENT)

The backend side of our own device agent (`manush-mdm-agent-app`). It replaces Google for devices whose
`Devices.provider = AGENT`; AMAPI devices are untouched.

## Provider model

| | AMAPI | AGENT |
|---|---|---|
| Enrollment | Google enrollment token + QR | Our code `XXXX-XXXX-XXXX` (+ device-owner QR if `AGENT_APK_URL` is set) |
| Policy delivery | `policies.patch` to Google | `desiredPolicyVersion++`; agent pulls `GET /agent/policy` |
| Compiler | `policy-compiler.ts` | `agent-policy-compiler.ts` (same input) |
| Commands | Google operation, Pub/Sub result | Queued `PENDING`, delivered in check-in, agent posts result |
| State | Pub/Sub STATUS_REPORT | `POST /agent/checkin` |
| App install | Managed Google Play | `ManagedApps.apkUrl` downloaded + installed silently |
| Wipe | `devices.delete` | `WIPE` command; device marked DELETED when handed out |

`PolicySyncService.syncDevice` branches on the provider, so every existing caller (policy edits, app changes,
quarantine, device policy move) works for both.

## Endpoints (`@AppRoute`, bilingual messages)

| Route | Auth | Purpose |
|---|---|---|
| `POST /agent/enroll` | public, 10/min/IP | `{ enrollmentCode, managementMode, device }` → `{ deviceUid, deviceSecret, organization, … }`. Token claimed atomically (ACTIVE → USED). |
| `POST /agent/checkin` | `x-device-id` + `x-device-secret` | Stores device info, `agentState`, inventory (`apps`, replaces `DeviceApplications`), applied version + `policyFailures` (→ `policyCompliant`, `nonComplianceDetails`). Returns `{ policyVersion, isQuarantined, commands[], checkinIntervalMinutes }`. |
| `GET /agent/policy` | device | `AgentPolicy` JSON for this device (field-app credentials included in its managed configuration). |
| `POST /agent/commands/:uid/result` | device | `SUCCEEDED` / `FAILED` + error. |
| `POST /agent/security-events` | device | Same rules engine as the field app, `source = AGENT`. |

Locations use the existing `POST /mobile/device/locations` with the same credentials.

## Rules

- **Developer options on** while the policy disables them → `DEV_OPTIONS_ENABLED` event (server-side, from `state.developerOptionsEnabled`).
- **WIPE** is final: when a check-in hands it out, the command is marked SUCCEEDED, the device DELETED and its tokens revoked — the phone can't report after a factory reset. Only WIPE is returned in that response.
- `RESET_PASSWORD` is rejected for agent devices (needs an escrowed reset token — later milestone).
- Device secrets: the same AES-GCM secret as the AMAPI path; returned once at enrollment, never by admin endpoints.

## Env

`AGENT_API_BASE_URL`, `AGENT_APK_URL`, `AGENT_APK_SIGNATURE_CHECKSUM`, `AGENT_ADMIN_COMPONENT`, `AGENT_CHECKIN_MINUTES` — see `configs/.env.example`.
`./public/*` is served at `/downloads/*` (agent APK, app APKs for agent installs).

## Instant push (Firebase Cloud Messaging)

`PushService` (modules/google) sends a data-only, high-priority `{ type: "SYNC" }` message to `Devices.pushToken`
whenever `PolicySyncService` bumps an agent's policy version or `DeviceCommandsService` queues a command, and on
`POST /devices/:id/ping` (panel **Sync now**). The agent then checks in normally, so a lost push only means waiting
for the 15-minute background check-in. Invalid tokens are cleared; the agent re-sends its token on every check-in.

Needs: `google-services.json` in the agent app, the service account role **Firebase Cloud Messaging API Admin**,
`AGENT_PUSH_ENABLED=true` (default) and `FCM_PROJECT_ID` (defaults to `GCP_PROJECT_ID`).
Phones without Google Play services never get a token and keep polling.
