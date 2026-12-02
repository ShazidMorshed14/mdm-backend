import { PolicyConfigDto } from "./dto/policy-config.dto";

/** Never hidden — hiding them breaks the phone or management. */
const CORE_PACKAGES = new Set([
  "android",
  "com.android.systemui",
  "com.android.settings",
  "com.android.phone",
  "com.android.shell",
  "com.android.providers.settings",
  "com.android.providers.telephony",
  "com.google.android.gms",
  "com.google.android.gsf",
]);

export function cannotHideReason(
  packageName: string,
  agentPackage: string,
): string | null {
  if (packageName === agentPackage)
    return "Manush Shield itself can't be hidden";
  if (CORE_PACKAGES.has(packageName))
    return "Core system app — hiding it would break the phone";
  return null;
}

type PolicyAppLike = {
  installType: string;
  managedAppInfo: { packageName: string; isActive: boolean };
};

/**
 * Would this policy hide the app?
 *  - in "Always-blocked packages", or on the Apps tab as BLOCKED, or
 *  - Allowlist mode and the (non-system) app isn't on the Apps tab.
 */
export function hiddenByPolicy(
  packageName: string,
  isSystem: boolean,
  config: PolicyConfigDto | null | undefined,
  apps: PolicyAppLike[],
): boolean {
  const active = apps.filter((a) => a.managedAppInfo.isActive);
  const entry = active.find(
    (a) => a.managedAppInfo.packageName === packageName,
  );
  if ((config?.blockedPackages ?? []).includes(packageName)) return true;
  if (entry) return entry.installType === "BLOCKED";
  return (config?.appMode ?? "ALLOWLIST") === "ALLOWLIST" && !isSystem;
}
