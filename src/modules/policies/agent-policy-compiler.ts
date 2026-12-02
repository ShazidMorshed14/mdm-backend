import { AppInstallType, PermissionPolicy } from "@prisma/client";
import { FIELD_APP_CONFIG_KEYS } from "@common/constants";
import { KIOSK_QUICK_SETTINGS, PolicyConfigDto } from "./dto/policy-config.dto";
import { PolicyAppWithApp, withDefaults } from "./policy-compiler";

/**
 * Pure function: OUR policy model → the JSON the Manush Shield agent applies
 * on the phone (provider = AGENT). Sibling of compileAmapiPolicy — same input,
 * different target. The agent maps every field to DevicePolicyManager calls
 * (see manush-mdm-agent-app/lib/src/policy/policy_applier.dart).
 *
 * Differences from AMAPI the admin should know about:
 *  - There is no managed Google Play. FORCE_INSTALLED apps are installed from
 *    `apkUrl` (ManagedApps.apkUrl); apps without one must already be on the phone.
 *  - ALLOWLIST hides every user-installed app that is not in the policy.
 *    System apps stay unless listed in blockedPackages.
 *  - Kiosk launcher mode is not supported by the agent yet (quarantine is).
 */

export interface AgentPolicyApp {
  packageName: string;
  /** Catalog name, shown on the phone while the app downloads / installs. */
  title: string;
  installType: AppInstallType;
  isFieldApp: boolean;
  /** Agent downloads + silently installs this APK when the app is missing or older than apkVersionCode. */
  apkUrl: string | null;
  apkVersionCode: number | null;
  minimumVersionCode: number | null;
  defaultPermissionPolicy: PermissionPolicy | null;
  permissionGrants: { permission: string; policy: PermissionPolicy }[];
  /** Blocks uninstall, force-stop and clear-data. */
  userControlDisallowed: boolean;
  managedConfiguration: Record<string, unknown> | null;
}

export interface AgentPolicy {
  /** Devices.desiredPolicyVersion — the agent echoes it back once applied. */
  version: number;
  appMode: "ALLOWLIST" | "BLOCKLIST";
  defaultPermissionPolicy: PermissionPolicy;
  location: "ENFORCED" | "DISABLED" | "USER_CHOICE";
  camera: "ENFORCED" | "DISABLED" | "USER_CHOICE";
  microphone: "ENFORCED" | "DISABLED" | "USER_CHOICE";
  restrictions: Required<NonNullable<PolicyConfigDto["restrictions"]>>;
  password: {
    complexity: "NONE" | "LOW" | "MEDIUM" | "HIGH";
    maxInactivitySeconds: number;
  };
  systemUpdate: {
    type: "DEFAULT" | "AUTOMATIC" | "WINDOWED" | "POSTPONE";
    startMinutes?: number;
    endMinutes?: number;
  };
  /** Agent kiosk: Shield launcher with the policy's allowed apps, locked with lock-task mode. */
  kiosk: {
    enabled: boolean;
    settingsBlocked: boolean;
    statusBarDisabled: boolean;
    powerButtonBlocked: boolean;
    /** Functions (CAMERA, PHONE…) — each phone adds its own app for them. */
    builtInApps: string[];
    /** Shortcuts on the kiosk screen, independent of the Settings app. */
    quickSettings: string[];
    /** Policy apps left out of the kiosk. */
    excludedApps: string[];
  };
  apps: AgentPolicyApp[];
  /** Packages to hide on top of the app list (e.g. known fake-GPS apps). */
  blockedPackages: string[];
  /** Quarantine: lock the phone to the field app (or to the agent's own block screen if there is none). */
  quarantine: {
    active: boolean;
    reason: string | null;
    kioskPackage: string | null;
  };
}

export interface AgentCompileInput {
  config: PolicyConfigDto;
  apps: PolicyAppWithApp[];
  version: number;
  device?: {
    uid: string;
    secret: string;
    isQuarantined: boolean;
    quarantineReason: string | null;
  };
  /** API base URL handed to the field app through managed configuration. */
  apiBaseUrl: string;
}

export function compileAgentPolicy(input: AgentCompileInput): AgentPolicy {
  const config = withDefaults(input.config);
  const quarantined = !!input.device?.isQuarantined;

  const apps: AgentPolicyApp[] = [];
  const seen = new Set<string>();
  let fieldAppPackage: string | null = null;

  for (const app of input.apps) {
    if (!app.managedAppInfo.isActive) continue;
    const info = app.managedAppInfo;
    seen.add(info.packageName);
    if (info.isFieldApp) fieldAppPackage = info.packageName;

    const managedConfig: Record<string, unknown> = {
      ...((app.managedConfiguration as Record<string, unknown>) ?? {}),
    };
    if (info.isFieldApp && input.device) {
      // Same keys as the AMAPI path, so the field app works under both providers.
      managedConfig[FIELD_APP_CONFIG_KEYS.apiBaseUrl] = input.apiBaseUrl;
      managedConfig[FIELD_APP_CONFIG_KEYS.deviceId] = input.device.uid;
      managedConfig[FIELD_APP_CONFIG_KEYS.deviceSecret] = input.device.secret;
    }

    apps.push({
      packageName: info.packageName,
      title: info.title,
      // "Hide" in the panel (blockedPackages) wins over the app list
      installType: (config.blockedPackages ?? []).includes(info.packageName)
        ? AppInstallType.BLOCKED
        : app.installType,
      isFieldApp: info.isFieldApp,
      apkUrl: info.apkUrl ?? null,
      apkVersionCode: info.apkVersionCode ?? null,
      minimumVersionCode: info.minimumVersionCode ?? null,
      defaultPermissionPolicy: app.defaultPermissionPolicy ?? null,
      permissionGrants: normalizeGrants(app.permissionGrants),
      userControlDisallowed: app.userControlDisallowed || info.isFieldApp,
      managedConfiguration: Object.keys(managedConfig).length
        ? managedConfig
        : null,
    });
  }

  const blockedPackages = (config.blockedPackages ?? []).filter(
    (p) => !seen.has(p),
  );

  return {
    version: input.version,
    appMode: config.appMode,
    defaultPermissionPolicy: config.defaultPermissionPolicy ?? "PROMPT",
    location: config.location ?? "ENFORCED",
    camera: config.camera ?? "ENFORCED",
    microphone: config.microphone ?? "USER_CHOICE",
    restrictions: config.restrictions as AgentPolicy["restrictions"],
    password: {
      complexity: config.password?.complexity ?? "NONE",
      maxInactivitySeconds: config.password?.maxInactivitySeconds ?? 0,
    },
    systemUpdate: {
      type: config.systemUpdate?.type ?? "DEFAULT",
      ...(config.systemUpdate?.type === "WINDOWED" && {
        startMinutes: config.systemUpdate.startMinutes ?? 120,
        endMinutes: config.systemUpdate.endMinutes ?? 300,
      }),
    },
    kiosk: {
      enabled: !!config.kiosk?.enabled,
      settingsBlocked: config.kiosk?.settingsBlocked !== false,
      statusBarDisabled: config.kiosk?.statusBarDisabled !== false,
      powerButtonBlocked: !!config.kiosk?.powerButtonBlocked,
      builtInApps: config.kiosk?.builtInApps ?? [],
      // Policies saved before this setting existed showed every shortcut when Settings was allowed
      quickSettings:
        config.kiosk?.quickSettings ??
        (config.kiosk?.settingsBlocked === false ? [...KIOSK_QUICK_SETTINGS] : []),
      excludedApps: config.kiosk?.excludedApps ?? [],
    },
    apps,
    blockedPackages,
    quarantine: {
      active: quarantined,
      reason: quarantined ? (input.device?.quarantineReason ?? null) : null,
      kioskPackage: quarantined ? fieldAppPackage : null,
    },
  };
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
