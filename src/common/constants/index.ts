// ─── Roles ───────────────────────────────────────────────
export const ROLE = {
  /** Platform owner — manages every organization. Not scoped to an org. */
  SUPER_ADMIN: "SUPER_ADMIN",
  /** Full control of one organization (policies, apps, devices, users). */
  ORG_ADMIN: "ORG_ADMIN",
  /** Day-to-day device operations (enroll, commands, quarantine). */
  OPERATOR: "OPERATOR",
  /** Read-only. */
  VIEWER: "VIEWER",
} as const;

export type RoleName = (typeof ROLE)[keyof typeof ROLE];

/** Roles allowed to change device state. */
export const DEVICE_OPERATOR_ROLES = [ROLE.ORG_ADMIN, ROLE.OPERATOR];
/** Roles allowed to change configuration (policies, apps, users). */
export const CONFIG_ADMIN_ROLES = [ROLE.ORG_ADMIN];

// ─── Durations ───────────────────────────────────────────
export const ONE_DAY = 24 * 60 * 60 * 1000;
export const ONE_HOUR = 60 * 60 * 1000;
export const FIVE_MINUTES = 5 * 60 * 1000;

export const REDIS_ONE_DAY = 24 * 60 * 60;
export const REDIS_ONE_HOUR = 60 * 60;
export const REDIS_FIVE_MINUTES = 5 * 60;
export const REDIS_ONE_MINUTE = 60;

// ─── Redis keys ──────────────────────────────────────────
export const REDIS_KEYS = {
  /** state token → orgId for the Android Enterprise signup callback */
  enterpriseSignupState: (state: string) => `MDM:ENTERPRISE-SIGNUP:${state}`,
  /** Play Integrity nonce issued to a device */
  integrityNonce: (deviceUid: string, nonce: string) =>
    `MDM:INTEGRITY-NONCE:${deviceUid}:${nonce}`,
  /** Lock while a device's AMAPI policy is being pushed */
  devicePolicyLock: (deviceId: number) => `MDM:DEVICE-POLICY-SYNC:${deviceId}`,
};

// ─── AMAPI ───────────────────────────────────────────────
/** Per-device AMAPI policy id. One AMAPI policy per device lets us inject device credentials. */
export const devicePolicyId = (deviceUid: string) => `d-${deviceUid}`;

export const AMAPI_NOTIFICATION_TYPES = [
  "ENROLLMENT",
  "STATUS_REPORT",
  "COMMAND",
] as const;

/** Managed-configuration keys the field app must declare in app_restrictions.xml */
export const FIELD_APP_CONFIG_KEYS = {
  apiBaseUrl: "api_base_url",
  deviceId: "mdm_device_id",
  deviceSecret: "mdm_device_secret",
};
