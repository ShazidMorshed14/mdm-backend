# Google setup — step by step

Everything the backend needs from Google, in order. Steps 1–5 are one-time; step 6 is per customer organization; steps 7–9 are for your field force app and first device.

---

## 1. Google Cloud project

1. Go to <https://console.cloud.google.com> → **New project** (e.g. `manush-mdm`). Note the **Project ID** (not the name).
2. **APIs & Services → Library**, enable:
   - **Android Management API**
   - **Cloud Pub/Sub API**
   - **Google Play Integrity API**
3. If the console asks for a billing account (Pub/Sub may), link one. At this scale usage stays inside the free tier.

## 2. Service account (how NestJS authenticates)

1. **IAM & Admin → Service Accounts → Create service account**: name `mdm-backend`.
2. Grant it the role **Android Management User**.
3. Open the account → **Keys → Add key → Create new key → JSON**. Save it as
   `manush-mdm-backend/keys/mdm-service-account.json` (the `keys/` folder is gitignored, so never commit it).
   > If key creation is blocked, your Google org has the `iam.disableServiceAccountKeyCreation` policy. Ask the org admin to allow it for this project.

## 3. Pub/Sub (device notifications)

1. **Pub/Sub → Topics → Create topic**: ID `mdm-events` (leave "Add a default subscription" unticked).
2. On the topic → **Permissions → Add principal**:
   - Principal: `android-cloud-policy@system.gserviceaccount.com`
   - Role: **Pub/Sub Publisher**
   (This lets Google's Android service publish to your topic.)
3. **Subscriptions → Create subscription**:
   - ID `mdm-events-sub`, topic `mdm-events`, delivery type **Pull**, ack deadline **60 s**.
4. On the subscription → **Permissions → Add principal**: your service account's email → **Pub/Sub Subscriber**.
   Copy the email exactly from **IAM & Admin → Service Accounts** (copy icon next to it). It looks like
   `mdm-backend@<project-id>.iam.gserviceaccount.com`, and it uses the project **ID**, which can differ from the project name.
   > Error *"Email addresses and domains must be associated with an active Google Account…"* means the email doesn't match an existing account. Common causes: a typo, the `<project-id>` part is wrong, the account was created in a different project (check the project picker at the top), or the account was created moments ago (wait 1–2 minutes). You can also grant **Pub/Sub Subscriber** on the **IAM** page for the whole project instead.

## 4. Backend env (`configs/.env.development`)

```env
GCP_PROJECT_ID=<your project id>
GOOGLE_APPLICATION_CREDENTIALS=./keys/mdm-service-account.json
PUBSUB_ENABLED=true
PUBSUB_TOPIC=mdm-events
PUBSUB_SUBSCRIPTION=mdm-events-sub
PUBLIC_API_BASE_URL=https://<your-tunnel>.ngrok-free.app   # MUST be https — Google rejects http/localhost signup callbacks (see step 6)
FIELD_APP_API_BASE_URL=http://<LAN-IP or ngrok>:3340/api/v1   # PHONES must reach it, so not localhost
FIELD_APP_PACKAGE_NAME=com.manush.fieldforce
DEVICE_SECRET_ENCRYPTION_KEY=<long random string>
```

Restart `npm run dev` and check `GET /api/v1/health/ready`. It should report `"googleCredentials": true`, and the log should say `Listening on Pub/Sub subscription "mdm-events-sub"`.

## 5. Android Management API production access

New projects run in a development quota with a limited number of enrollable devices. Before rolling out to all field staff, submit Google's **Android Management API access request** (linked from the AMAPI docs, "Quotas / permissible usage"). Approval can take a while, so send it early.

## 6. Bind an organization to Android Enterprise (per customer org)

Do this from the panel (**Android Enterprise → Connect with Google**) or Swagger.

> **HTTPS required.** Google only accepts an `https://` signup callback (`INSECURE_CALLBACK_URL` otherwise). On a laptop, open a tunnel first:
> `ngrok http 3340` → copy the `https://….ngrok-free.app` URL into `PUBLIC_API_BASE_URL` → restart the backend.
> The tunnel is only needed for this one-time signup; enrollment, policies and commands work on plain localhost.


1. `POST /auth/login` with the super admin, then click **Authorize** and paste the 3 tokens.
2. `POST /android-enterprise/signup-url` with body `{ "orgId": 1, "enterpriseDisplayName": "Manush Field Devices" }`.
3. Open the returned `url` in a browser, sign in with a Google account (a company Gmail works for development) and finish the **managed Google Play** signup.
4. Google redirects to `/api/v1/android-enterprise/callback`, which then redirects to `PANEL_BASE_URL/settings/android-enterprise?status=success`. The panel doesn't exist yet, so that page will 404. That's fine.
5. Check with `GET /android-enterprise/status?orgId=1`: `connected: true` and `enterpriseName: "enterprises/LC0xxxxx"`. **Copy the `LC0xxxxx` ID** for step 7.
6. Pub/Sub was enabled after binding? Call `POST /android-enterprise/configure-notifications { "orgId": 1 }`.

## 7. Publish the field force app privately (Play Console)

1. Create a Google Play Console developer account (one-time $25): <https://play.google.com/console>.
2. In the Flutter app's Android project, declare the managed configuration keys the MDM sends.
   `android/app/src/main/res/xml/app_restrictions.xml`:
   ```xml
   <restrictions xmlns:android="http://schemas.android.com/apk/res/android">
     <restriction android:key="api_base_url"      android:title="API URL"       android:restrictionType="string" android:defaultValue="" />
     <restriction android:key="mdm_device_id"     android:title="Device ID"     android:restrictionType="string" android:defaultValue="" />
     <restriction android:key="mdm_device_secret" android:title="Device secret" android:restrictionType="string" android:defaultValue="" />
   </restrictions>
   ```
   and in `AndroidManifest.xml` inside `<application>`:
   ```xml
   <meta-data android:name="android.content.APP_RESTRICTIONS" android:resource="@xml/app_restrictions" />
   ```
   The app reads them with `RestrictionsManager.getApplicationRestrictions()` and sends `x-device-id` / `x-device-secret` on every `/mobile/device/*` call.
3. Play Console → **Create app** → upload the signed AAB to **Production** (enable Play App Signing).
4. **Setup → Advanced settings → Managed Google Play** → turn on **"Privately target this app to organizations"** → add the organization ID `LC0xxxxx` from step 6.
   > A private app can never be made public later.
5. **Play Integrity**: Play Console → **Release → App integrity** → link the same Google Cloud project. Then set `PLAY_INTEGRITY_ENABLED=true`.
6. The seed already created the app in the catalog (`com.manush.fieldforce`) and put it in the default policy. If your package name differs, update `FIELD_APP_PACKAGE_NAME` and the catalog (`PATCH /managed-apps/:id` can't change the package, so create a new one with `isFieldApp: true` after deactivating the seeded one).

## 8. Enroll the first device

1. `POST /enrollment-tokens` with body `{ "orgId": 1, "label": "Test phone", "assignedTo": "Your name" }`. The response contains `qrCode` (a JSON string).
2. Turn that string into a QR image **locally**. Don't paste it into online generators, because it's an enrollment credential. For example:
   `npx qrcode -o enroll.png '<qrCode string>'`
3. On a test phone that has Google Play Services: **factory reset** → on the first welcome screen **tap the same spot 6 times** → connect Wi-Fi → scan the QR.
4. Within about a minute, `GET /devices?orgId=1` shows the device `ACTIVE` (via the Pub/Sub `ENROLLMENT` notification).
   No Pub/Sub? Call `POST /devices/:id/refresh` to pull the state manually.

## 9. Verify the controls on the phone

| Try this | Expected |
|---|---|
| Play Store | Only allowed apps are visible |
| Open a downloaded APK | "Blocked by your admin" |
| Settings → About → tap build number 7× | Developer options do **not** turn on |
| Turn location off | Toggle greyed out |
| Uninstall / force-stop the field app | Not possible |
| Settings → Reset | Factory reset blocked |
| `POST /devices/:id/commands { "type": "LOCK" }` | Screen locks |
| `POST /devices/:id/quarantine { "reason": "test" }` | Phone locks into the field app only. `POST /devices/:id/release` undoes it |

---

### Quick reference: what lives where

| Google thing | Where it's configured | Backend setting |
|---|---|---|
| Project ID | Cloud console | `GCP_PROJECT_ID` |
| Service-account key | IAM → Service accounts | `GOOGLE_APPLICATION_CREDENTIALS` |
| Pub/Sub topic + subscription | Pub/Sub | `PUBSUB_TOPIC`, `PUBSUB_SUBSCRIPTION`, `PUBSUB_ENABLED` |
| Enterprise (`enterprises/LC0…`) | Created by the signup flow | `Organizations.amapiEnterpriseName` |
| Private field app | Play Console → Managed Google Play | `FIELD_APP_PACKAGE_NAME` + Managed Apps catalog |
| Play Integrity | Play Console → App integrity | `PLAY_INTEGRITY_ENABLED` |
