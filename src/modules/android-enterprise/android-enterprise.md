# android-enterprise

## Purpose
Binds an organization to a Google **enterprise** (managed Google Play account) so its devices can be managed through the Android Management API.

## Core entities & invariants
- `Organizations.amapiEnterpriseName` — set once binding completes. One enterprise per org.
- Redis `MDM:ENTERPRISE-SIGNUP:{state}` → `{ orgId, signupUrlName, displayName, userId }`, TTL 1h.

## Key flows
1. **Signup URL** `POST android-enterprise/signup-url` → `signupUrls.create` with callback `PUBLIC_API_BASE_URL/api/v1/android-enterprise/callback?state=<random>`.
2. Admin completes Google's managed Play signup in the browser.
3. **Callback** `GET android-enterprise/callback?state&enterpriseToken` (public) → `enterprises.create` (with Pub/Sub topic when `PUBSUB_ENABLED=true`) → saves `amapiEnterpriseName` → 302 to `PANEL_BASE_URL/settings/android-enterprise?status=success|failed|expired|cancelled`.
4. **Configure notifications** `POST android-enterprise/configure-notifications` — use when Pub/Sub was enabled after binding.
5. **Web token** `POST android-enterprise/web-token` — for the managed Play iframe (search/approve public apps, upload private apps).

## Validation & authorization rules
- Signup / notifications / web token: ORG_ADMIN (own org) or SUPER_ADMIN with `orgId`.
- Callback is public but only acts on a valid, unexpired `state` (random 24 bytes, single use).

## Edge cases & gotchas
- `PUBLIC_API_BASE_URL` must be reachable from the admin's **browser** (not from Google), so `localhost` works in development.
- A second signup for an already-bound org returns 409.

## External dependencies
AmapiService, Redis.

## Open questions
- Unbinding an enterprise (`enterprises.delete`) is intentionally not exposed — it would orphan every device.
