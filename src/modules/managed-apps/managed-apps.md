# managed-apps

## Purpose
The organization's app catalog — every package that can appear in a policy (public Play apps, private apps published to the org, system apps you want to block). Also drives **app updates** for the field force app.

## Core entities & invariants
- `ManagedApps` — unique `(orgId, packageName)`.
- **At most one `isFieldApp` per org.** The field app always receives `api_base_url`, `mdm_device_id`, `mdm_device_secret` via managed configuration and can never be force-stopped.
- `minimumVersionCode` only goes up (devices can't downgrade).

## Key flows
- **Add app** `POST managed-apps` → then include it in a policy with `PUT policies/:id/apps`.
- **Normal update** — publish a new versionCode on Play; devices with `AUTO_UPDATE_HIGH_PRIORITY` (set on the policy app) update within minutes/hours. No API call needed.
- **Mandatory update** `PATCH managed-apps/:id/minimum-version { minimumVersionCode }` → every device whose policy contains the app is re-synced; devices below it become non-compliant and are force-updated.
- **Rollout tracking** `GET managed-apps/:id/versions` — counts per installed versionCode (from status reports).

- **Delete** `DELETE managed-apps/:id` — removes the catalog entry and its policy entries, then re-syncs those policies. Nothing is uninstalled; a policy that listed the app as BLOCKED stops blocking it.

## Validation & authorization rules
Writes: ORG_ADMIN. Reads: org members.

## Edge cases & gotchas
- Private apps must be published in Play Console to the org's enterprise ID first, or Google will reject the policy.
- Setting `isActive=false` drops the app from every compiled policy (it is not uninstalled unless it is also BLOCKED).

## External dependencies
PolicySyncService.

## Open questions
- Import the approved-apps list from the managed Play iframe callback automatically.
