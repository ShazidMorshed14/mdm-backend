# Manush MDM — Architecture

How the MDM works end to end: who controls the device, how the backend talks to Google, and how the anti-GPS-spoofing protection is layered.

Related docs: [GOOGLE_SETUP.md](GOOGLE_SETUP.md) (Google Cloud / Play Console setup), [how_to_run.md](how_to_run.md) (local run), [AGENT_GUIDE.md](AGENT_GUIDE.md) (code conventions).

---

## 1. Big picture: the backend never talks to the phone directly for control

```
┌──────────────┐    1. "this is the policy"     ┌───────────────────────────┐
│ React panel  │ ──► NestJS backend ──────────► │ Google                    │
│ (admins)     │     (your rules, DB)           │ Android Management API    │
└──────────────┘          ▲                     └────────────┬──────────────┘
                          │ 3. "here's what happened"        │ 2. pushes policy
                          │    (Pub/Sub notifications)       ▼
                          │                     ┌───────────────────────────┐
                          └──────────────────── │ Android phone             │
                                                │  • Android Device Policy  │
                     4. field app reports       │    (Google's agent, owns  │
                        location / spoofing  ◄──│    the device)            │
                        directly to backend     │  • Flutter field app      │
                                                └───────────────────────────┘
```

- **The backend is the brain.** It stores organizations, devices, apps and policies, and decides what each phone is allowed to do.
- **Google delivers the rules.** The backend sends a policy to the Android Management API (AMAPI). Google pushes it to the phone through **Android Device Policy**, Google's own management app. It is installed automatically during enrollment and acts as the phone's administrator ("Device Owner"). We don't write or maintain an agent app.
- **Google reports back.** Enrollment, status reports and finished commands are published to our **Pub/Sub** subscription (`mdm-events-sub`). [pubsub-listener.service.ts](src/modules/amapi-notifications/pubsub-listener.service.ts) receives them, and [amapi-notifications.service.ts](src/modules/amapi-notifications/amapi-notifications.service.ts) updates the database.
- **The field app is the only thing that talks to the backend directly.** It sends GPS points, spoofing signals and Play Integrity results (`/mobile/device/*`). Google's channel can't see these, because they happen inside the app.

Google's agent enforces the rules; the field app is the sensor for spoofing. That is why no custom agent app is needed.

---

## 2. Who does what

| Concern | Google (AMAPI + Play) | Backend | Field app |
|---|---|---|---|
| Making the phone "managed" | ✅ Enrollment, Device Owner | Creates the QR token | — |
| Which apps may exist | ✅ Enforces it | Decides the list (policy) | — |
| Installing and updating apps | ✅ Managed Google Play installs them | Says "force install, min version X" | New builds uploaded to Play Console |
| Camera, location, USB, dev options, factory reset | ✅ Enforces it | Decides the settings | — |
| Lock, reboot, wipe, lost mode | ✅ Executes it | Sends the command, tracks the result | — |
| Device inventory and compliance | ✅ Reports it | Stores and shows it | — |
| Fake GPS detection | ❌ Can't see inside apps | Rules engine, speed checks | ✅ Detects mock locations, root, dev options |
| Play Integrity (genuine device and app?) | ✅ Signs the verdict | Verifies it with Google | ✅ Requests the token |
| Punishment (quarantine) | ✅ Enforces kiosk mode | Decides when | — |

---

## 3. Lifecycle, step by step

### Stage A: one-time platform setup
- **Google Cloud project** with the Android Management, Pub/Sub and Play Integrity APIs enabled.
- **Service account key** (`keys/mdm-service-account.json`): the backend's identity with Google, used by [amapi.service.ts](src/modules/google/amapi.service.ts) for every API call.
- **Pub/Sub topic and subscription:** Google's way of calling the backend back.

See [GOOGLE_SETUP.md](GOOGLE_SETUP.md) steps 1–5.

### Stage B: connect an organization to Google (once per customer org)
1. An admin calls `POST /android-enterprise/signup-url` and gets a Google URL.
2. The admin signs in with a Google account and accepts the managed Google Play terms.
3. Google redirects to `GET /android-enterprise/callback`. The backend calls `enterprises.create` and stores `enterprises/LC0xxxx` in `Organizations.amapiEnterpriseName`.

An **enterprise** is Google's container for one company's devices, policies and private apps. Each customer org gets its own enterprise, which is why everything in the code is scoped by `orgId`.

### Stage C: decide the rules (backend database)
- **Managed apps** ([managed-apps](src/modules/managed-apps/)): the app catalog. The field app is marked `isFieldApp`.
- **Policies** ([policies](src/modules/policies/)): rule sets such as "Field Force — Standard". They are stored in **our own simple format** (`PolicyConfigDto`): allowlist on/off, camera, location, restrictions, kiosk, blocked packages.
- **Policy apps:** which apps a policy includes, and how. For example: force install, can't uninstall, location permission auto-granted, high-priority auto-update.

Google's policy schema is huge and awkward. Ours is small and can be validated, and [policy-compiler.ts](src/modules/policies/policy-compiler.ts) translates it into Google's format. If Google changes something, only that file changes.

### Stage D: enroll a phone
1. An admin calls `POST /enrollment-tokens`. The backend:
   - creates a `Devices` row with status `PENDING_ENROLLMENT`
   - generates a **device secret** for this phone, stored AES-256-GCM encrypted
   - compiles the policy and uploads it to Google as **`policies/d-<deviceUid>`**, one per phone
   - asks Google for a one-time enrollment token bound to that policy, and returns the QR payload
2. On the phone: factory reset, tap the welcome screen 6 times, scan the QR.
3. The phone downloads Android Device Policy, which becomes **Device Owner**. It is a fully managed company device, and the user can't remove management.
4. The policy is applied: the field app is installed from managed Play, other apps are hidden, developer options are blocked, and so on.
5. Google sends an **ENROLLMENT** notification. The backend matches it to the pending row using the token's `additionalData` and marks the device **ACTIVE**.

**Why one policy per phone?** Google's policy is also how the field app gets its configuration. Each phone's policy carries a **managed configuration** for the field app:

```
api_base_url       = https://<backend>/api/v1
mdm_device_id      = <this phone's uid>
mdm_device_secret  = <this phone's secret>
```

The field app reads these silently at startup and sends `x-device-id` / `x-device-secret` on every `/mobile/device/*` call ([device-auth.guard.ts](src/common/guards/device-auth.guard.ts)). No login screen is needed to identify the device, and every report is tied to a known, enrolled phone. A shared policy can't hold a different secret per phone.

### Stage E: day-to-day control

**Changing rules**
1. An admin edits a policy, for example turning the camera off.
2. The policy's `version` goes up.
3. [policy-sync.service.ts](src/modules/policies/policy-sync.service.ts) recompiles and re-uploads the policy for every device using it, four at a time, with a Redis lock per device.
4. Google pushes it, and the phone applies it within seconds to minutes.
5. The phone's next **STATUS_REPORT** says which policy version it applied, so the panel can show who is out of date and whether the phone is compliant.

**Status reports.** Phones report to Google regularly and on changes. Each report includes:
- installed apps and their versions → `DeviceApplications`
- security posture (rooted? tampered?)
- hardware info and policy compliance

[device-state.service.ts](src/modules/devices/device-state.service.ts) stores all of this. A compromised posture automatically creates a `DEVICE_COMPROMISED` security event.

**Commands.** `POST /devices/:id/commands` supports LOCK, REBOOT, RESET_PASSWORD, START_LOST_MODE, STOP_LOST_MODE and CLEAR_APP_DATA ([device-commands.service.ts](src/modules/devices/device-commands.service.ts)).
1. Google returns an *operation*, saved as `DeviceCommands` with status PENDING.
2. When the phone finishes, a **COMMAND** notification marks it DONE or FAILED.
3. **Wipe** is separate. It deletes the device from Google, which factory resets it, and it requires the admin to re-enter their password.

### Stage F: pushing field app updates
1. Build a new version of the Flutter app with a higher `versionCode`.
2. Upload it to Play Console as the same private app.
3. Managed Play auto-updates it on all phones. `AUTO_UPDATE_HIGH_PRIORITY` means it doesn't wait for charging or Wi-Fi.
4. To **force** an old version off phones: `PATCH /managed-apps/:id/minimum-version` (it can only go up). Phones below that version are flagged non-compliant, and the update is pushed urgently.
5. `GET /managed-apps/:id/versions` shows how many phones run each version.

The backend never hosts the APK. Google Play distributes it, which is why the app must be published privately to the enterprise.

---

## 4. Anti-GPS-spoofing: three layers

### Layer 1: prevent (Google enforces it)
- **Allowlist mode:** the Play Store shows only approved apps, so fake-GPS apps can't be found.
- **Sideloading blocked:** downloaded APK files won't install.
- **Developer options disabled:** this is where Android's mock location setting lives. Most spoofers need it, so this alone defeats most of them.
- **Known fake-GPS packages blocked by name:** a backup in case one is already installed (`blockedPackages` in the policy).
- **Factory reset and safe mode blocked:** users can't escape management.
- **Location forced on:** users can't turn GPS off.

### Layer 2: detect (field app + backend)
The field app sends GPS points to `POST /mobile/device/locations` with Android's `isMock` flag, and the server checks them ([field-app](src/modules/field-app/)):
- **`isMock = true`** → `MOCK_LOCATION` event.
- **Impossible speed** between two points (over `SECURITY_MAX_SPEED_KMH`, default 150 km/h, across more than 500 m) → `IMPOSSIBLE_SPEED` event.
- **Timestamps in the future** → flagged.

The field app also reports developer options or root it detects (`POST /mobile/device/security-events`).

**Play Integrity:**
1. The app gets a nonce from the server (`POST /mobile/device/integrity/nonce`).
2. It asks Google for a signed verdict.
3. The server checks it with Google (`POST /mobile/device/integrity/verify`).

The verdict answers three questions: is this a real, unmodified phone? Is this our genuine app from Play? Was the request faked?

### Layer 3: respond (rules engine in [security-events](src/modules/security-events/))
- **Instant quarantine:** `INTEGRITY_FAILED`, `DEVICE_COMPROMISED`, `APP_TAMPERED`.
- **Quarantine on the 3rd event within 24h** (`SECURITY_QUARANTINE_THRESHOLD_24H`): `MOCK_LOCATION`, `IMPOSSIBLE_SPEED`, `DEV_OPTIONS_ENABLED`.
- The same event type from the same phone within 60 seconds counts once.
- **What quarantine does:**
  1. The phone's policy is recompiled with an overlay: **kiosk mode locked to the field app** and every other app blocked.
  2. The phone can do nothing except run the field app, which keeps reporting.
  3. An admin investigates and calls `POST /devices/:id/release`, and the normal policy returns.

---

## 5. What the backend stores and why

| Table | Purpose |
|---|---|
| `Organizations` | Customer org, linked to a Google enterprise |
| `Users`, `Roles` | Panel admins: SUPER_ADMIN, ORG_ADMIN, OPERATOR, VIEWER |
| `ManagedApps` | App catalog, including the field app and its minimum version |
| `Policies`, `PolicyApps` | Rule sets in our format, with a version number |
| `Devices` | Each phone: status, encrypted secret, policy version, posture, quarantine state, last location |
| `DeviceApplications` | Apps installed on each phone, from status reports |
| `EnrollmentTokens` | Issued QR codes: expiry, used or revoked |
| `DeviceCommands` | Every command and its result |
| `SecurityEvents` | Every spoofing or tamper signal and what was done about it |
| `DeviceLocations` | GPS trail from the field app |
| `AmapiNotifications` | Raw Google messages, for de-duplication and debugging |

Google is the **source of truth for what the phone is actually doing**. The database is the **source of truth for what it should be doing**. Policy sync and status reports keep the two aligned.

---

## 6. Limits

- **The phone needs internet.** Offline phones keep enforcing the last policy they received, but can't receive new rules or commands until they reconnect.
- **Delivery isn't instant.** Policies and commands usually arrive in seconds, sometimes minutes.
- **AMAPI doesn't give live location.** Location tracking comes from the field app. If the app is killed, tracking stops. Making it force-installed, non-removable and exempt from battery optimization limits this.
- **Allowlist mode means every app staff need must be in the catalog.** That includes WhatsApp, a dialer, maps and anything else they use.
- **Development quota:** until Google approves AMAPI production access, only a limited number of devices can be enrolled.
- **Existing phones must be factory reset to enroll.** Fully managed mode can't be applied to a phone already in use.

---

## 6b. Two providers: Google AMAPI or our own agent

Google gives AMAPI quota only to commercial EMMs, so devices can also be managed by our own **Manush Shield agent**
(`manush-mdm-agent-app`, a Flutter device-owner app). `Devices.provider` decides per device:

- **AMAPI:** everything above. Google's Android Device Policy app enforces the policy, and status arrives over Pub/Sub.
- **AGENT:**
  - The agent enrolls with a one-time code (`POST /agent/enroll`).
  - It checks in every 15 minutes, or every 30 seconds while its screen is open (`POST /agent/checkin`).
  - It pulls `GET /agent/policy` (compiled by `agent-policy-compiler.ts` from the same policy templates) and applies it with `DevicePolicyManager`.
  - It runs queued commands and reports locations to the same anti-spoofing pipeline.

Policies, apps, quarantine, security events and the panel are shared. Only delivery differs.
Details: [src/modules/agent/agent.md](src/modules/agent/agent.md).

## 7. Roadmap from here

1. **React panel:**
   - login
   - connect Android Enterprise
   - app catalog with the managed Play iframe (`POST /android-enterprise/web-token`)
   - policy editor
   - device list and details with a map
   - QR enrollment screen, commands, security events, quarantine and release
2. **Flutter field app integration:**
   - read the managed configuration
   - send location batches with `isMock`
   - check for developer options and root
   - the Play Integrity flow
   - show a "device quarantined" screen
3. **Pilot:** 2–3 test phones; check every row in the verification table in [GOOGLE_SETUP.md](GOOGLE_SETUP.md#9-verify-the-controls-on-the-phone); tune `SECURITY_MAX_SPEED_KMH` and `SECURITY_QUARANTINE_THRESHOLD_24H`.
4. **Production:**
   - request AMAPI production access
   - HTTPS domain for the backend
   - production env and keys
   - an alert to a supervisor when a device is quarantined
