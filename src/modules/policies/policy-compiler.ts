import {
  AppAutoUpdateMode,
  AppInstallType,
  ManagedApps,
  PermissionPolicy,
  PolicyApps,
} from "@prisma/client";
import { AmapiPolicy } from "@modules/google/amapi.service";
import { FIELD_APP_CONFIG_KEYS } from "@common/constants";
import {
  DEFAULT_FIELD_FORCE_POLICY_CONFIG,
  PolicyConfigDto,
} from "./dto/policy-config.dto";

/**
 * Pure function: OUR policy model → Android Management API Policy JSON.
 *
 * No I/O, no Nest DI — so it is trivial to unit-test and to reuse for a
 * different provider later. Called once per DEVICE because each device gets
 * its own AMAPI policy (needed to inject that device's credentials into the
 * field app's managed configuration).
 */

export type PolicyAppWithApp = PolicyApps & { managedAppInfo: ManagedApps };

export interface CompileInput {
  config: PolicyConfigDto;
  apps: PolicyAppWithApp[];
  /** Device-specific values — omit for a template preview. */
  device?: {
    uid: string;
    secret: string;
    isQuarantined: boolean;
  };
  fieldAppApiBaseUrl: string;
}

const ACCESS = {
  location: {
    ENFORCED: "LOCATION_ENFORCED",
    DISABLED: "LOCATION_DISABLED",
    USER_CHOICE: "LOCATION_USER_CHOICE",
  },
  camera: {
    ENFORCED: "CAMERA_ACCESS_ENFORCED",
    DISABLED: "CAMERA_ACCESS_DISABLED",
    USER_CHOICE: "CAMERA_ACCESS_USER_CHOICE",
  },
  microphone: {
    ENFORCED: "MICROPHONE_ACCESS_ENFORCED",
    DISABLED: "MICROPHONE_ACCESS_DISABLED",
    USER_CHOICE: "MICROPHONE_ACCESS_USER_CHOICE",
  },
} as const;

const PASSWORD_QUALITY = {
  NONE: null,
  LOW: "COMPLEXITY_LOW",
  MEDIUM: "COMPLEXITY_MEDIUM",
  HIGH: "COMPLEXITY_HIGH",
} as const;

/** Merge stored config over the defaults so old rows keep working when new fields are added. */
export function withDefaults(
  config: Partial<PolicyConfigDto> | null | undefined,
): PolicyConfigDto {
  const d = DEFAULT_FIELD_FORCE_POLICY_CONFIG;
  const c = config ?? {};
  return {
    ...d,
    ...c,
    restrictions: { ...d.restrictions, ...(c.restrictions ?? {}) },
    kiosk: { ...d.kiosk, ...(c.kiosk ?? {}) },
    password: { ...d.password, ...(c.password ?? {}) },
    systemUpdate: { ...d.systemUpdate, ...(c.systemUpdate ?? {}) },
  };
}

export function compileAmapiPolicy(input: CompileInput): AmapiPolicy {
  const config = withDefaults(input.config);
  const r = config.restrictions!;
  const kiosk = config.kiosk!;
  const quarantined = !!input.device?.isQuarantined;

  const fieldApp = input.apps.find(
    (a) => a.managedAppInfo.isFieldApp && a.managedAppInfo.isActive,
  );

  // ── applications ─────────────────────────────────────
  const applications: NonNullable<AmapiPolicy["applications"]> = [];
  const seen = new Set<string>();

  for (const app of input.apps) {
    if (!app.managedAppInfo.isActive) continue;
    const pkg = app.managedAppInfo.packageName;
    seen.add(pkg);

    // "Hide" in the panel (blockedPackages) wins over the app list
    let installType: AppInstallType = (config.blockedPackages ?? []).includes(
      pkg,
    )
      ? AppInstallType.BLOCKED
      : app.installType;
    if (quarantined && fieldApp) {
      // Quarantine: the field app becomes a single-app kiosk; everything else is blocked.
      installType = app.managedAppInfo.isFieldApp
        ? AppInstallType.KIOSK
        : AppInstallType.BLOCKED;
    }

    const entry: NonNullable<AmapiPolicy["applications"]>[number] = {
      packageName: pkg,
      installType,
    };

    if (installType !== AppInstallType.BLOCKED) {
      if (app.autoUpdateMode !== AppAutoUpdateMode.AUTO_UPDATE_DEFAULT) {
        entry.autoUpdateMode = app.autoUpdateMode;
      }
      if (app.managedAppInfo.minimumVersionCode) {
        entry.minimumVersionCode = app.managedAppInfo.minimumVersionCode;
      }
      if (app.defaultPermissionPolicy) {
        entry.defaultPermissionPolicy = app.defaultPermissionPolicy;
      }
      const grants = normalizeGrants(app.permissionGrants);
      if (grants.length) entry.permissionGrants = grants;
      if (app.userControlDisallowed || app.managedAppInfo.isFieldApp) {
        // The field app can never be force-stopped or have its data cleared.
        entry.userControlSettings = "USER_CONTROL_DISALLOWED";
      }

      const managedConfig: Record<string, unknown> = {
        ...((app.managedConfiguration as Record<string, unknown>) ?? {}),
      };
      if (app.managedAppInfo.isFieldApp && input.device) {
        managedConfig[FIELD_APP_CONFIG_KEYS.apiBaseUrl] =
          input.fieldAppApiBaseUrl;
        managedConfig[FIELD_APP_CONFIG_KEYS.deviceId] = input.device.uid;
        managedConfig[FIELD_APP_CONFIG_KEYS.deviceSecret] = input.device.secret;
      }
      if (Object.keys(managedConfig).length) {
        entry.managedConfiguration = managedConfig;
      }
    }
    applications.push(entry);
  }

  for (const pkg of config.blockedPackages ?? []) {
    if (seen.has(pkg)) continue;
    seen.add(pkg);
    applications.push({
      packageName: pkg,
      installType: AppInstallType.BLOCKED,
    });
  }

  // ── device-level settings ────────────────────────────
  const policy: AmapiPolicy = {
    applications,
    playStoreMode: config.appMode === "ALLOWLIST" ? "WHITELIST" : "BLACKLIST",
    defaultPermissionPolicy: config.defaultPermissionPolicy ?? "PROMPT",
    locationMode: ACCESS.location[config.location ?? "ENFORCED"],
    cameraAccess: ACCESS.camera[config.camera ?? "ENFORCED"],
    microphoneAccess: ACCESS.microphone[config.microphone ?? "USER_CHOICE"],
    advancedSecurityOverrides: {
      untrustedAppsPolicy: r.untrustedAppsBlocked
        ? "DISALLOW_INSTALL"
        : "ALLOW_INSTALL_DEVICE_WIDE",
      developerSettings: r.developerOptionsDisabled
        ? "DEVELOPER_SETTINGS_DISABLED"
        : "DEVELOPER_SETTINGS_ALLOWED",
      googlePlayProtectVerifyApps: r.playProtectEnforced
        ? "VERIFY_APPS_ENFORCED"
        : "VERIFY_APPS_USER_CHOICE",
    },
    factoryResetDisabled: !!r.factoryResetDisabled,
    safeBootDisabled: !!r.safeBootDisabled,
    addUserDisabled: !!r.addUserDisabled,
    modifyAccountsDisabled: !!r.modifyAccountsDisabled,
    // AMAPI has no single "app control" switch — block uninstalling apps
    uninstallAppsDisabled: !!r.appsControlDisabled,
    deviceConnectivityManagement: {
      usbDataAccess: r.usbFileTransferDisabled
        ? "DISALLOW_USB_FILE_TRANSFER"
        : "ALLOW_USB_DATA_TRANSFER",
    },
    mountPhysicalMediaDisabled: !!r.mountPhysicalMediaDisabled,
    screenCaptureDisabled: !!r.screenCaptureDisabled,
    bluetoothConfigDisabled: !!r.bluetoothConfigDisabled,
    wifiConfigDisabled: !!r.wifiConfigDisabled,
    appAutoUpdatePolicy: config.appAutoUpdatePolicy ?? "ALWAYS",
    statusReportingSettings: {
      applicationReportsEnabled: true,
      deviceSettingsEnabled: true,
      softwareInfoEnabled: true,
      hardwareStatusEnabled: true,
      memoryInfoEnabled: true,
      networkInfoEnabled: true,
      powerManagementEventsEnabled: true,
    },
  };

  if (config.frpAdminEmails?.length)
    policy.frpAdminEmails = config.frpAdminEmails;

  const quality = PASSWORD_QUALITY[config.password?.complexity ?? "NONE"];
  if (quality) {
    policy.passwordPolicies = [
      { passwordScope: "SCOPE_DEVICE", passwordQuality: quality },
    ];
  }
  if (config.password?.maxInactivitySeconds) {
    policy.maximumTimeToLock = String(
      config.password.maxInactivitySeconds * 1000,
    );
  }

  const su = config.systemUpdate;
  if (su?.type && su.type !== "DEFAULT") {
    policy.systemUpdate =
      su.type === "WINDOWED"
        ? {
            type: "WINDOWED",
            startMinutes: su.startMinutes ?? 120,
            endMinutes: su.endMinutes ?? 300,
          }
        : { type: su.type };
  }

  // ── kiosk ────────────────────────────────────────────
  const kioskCustomization = {
    deviceSettings: kiosk.settingsBlocked
      ? "SETTINGS_ACCESS_BLOCKED"
      : "SETTINGS_ACCESS_ALLOWED",
    statusBar: kiosk.statusBarDisabled
      ? "NOTIFICATIONS_AND_SYSTEM_INFO_DISABLED"
      : "NOTIFICATIONS_AND_SYSTEM_INFO_ENABLED",
    powerButtonActions: kiosk.powerButtonBlocked
      ? "POWER_BUTTON_BLOCKED"
      : "POWER_BUTTON_AVAILABLE",
    systemNavigation: "NAVIGATION_ENABLED",
  };

  if (quarantined && fieldApp) {
    // Single-app kiosk on the field app: no settings, no status bar, no navigation.
    policy.kioskCustomization = {
      ...kioskCustomization,
      deviceSettings: "SETTINGS_ACCESS_BLOCKED",
      statusBar: "NOTIFICATIONS_AND_SYSTEM_INFO_DISABLED",
      systemNavigation: "NAVIGATION_DISABLED",
    };
  } else if (kiosk.enabled) {
    policy.kioskCustomLauncherEnabled = true;
    policy.kioskCustomization = kioskCustomization;
  }

  return policy;
}

function normalizeGrants(
  raw: unknown,
): { permission: string; policy: PermissionPolicy }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (g) =>
        g && typeof g.permission === "string" && typeof g.policy === "string",
    )
    .map((g) => ({
      permission: g.permission,
      policy: g.policy as PermissionPolicy,
    }));
}
