import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";

/**
 * OUR policy format (provider-neutral). Stored in Policies.config and
 * compiled to AMAPI JSON by policy-compiler.ts. Never store Google's format.
 */

export const APP_MODES = ["ALLOWLIST", "BLOCKLIST"] as const;
export const ACCESS_MODES = ["ENFORCED", "DISABLED", "USER_CHOICE"] as const;
export const PERMISSION_POLICIES = ["PROMPT", "GRANT", "DENY"] as const;
export const PASSWORD_COMPLEXITY = ["NONE", "LOW", "MEDIUM", "HIGH"] as const;
export const SYSTEM_UPDATE_TYPES = [
  "DEFAULT",
  "AUTOMATIC",
  "WINDOWED",
  "POSTPONE",
] as const;
/** Phone functions the kiosk can include, resolved to each phone's own app by the agent. */
export const KIOSK_BUILT_IN_APPS = [
  "CAMERA",
  "PHONE",
  "MESSAGES",
  "CONTACTS",
  "GALLERY",
  "BROWSER",
  "CLOCK",
  "CALCULATOR",
] as const;
/** Shortcuts on the kiosk home screen. INTERNET (mobile data) also needs the Settings app allowed. */
export const KIOSK_QUICK_SETTINGS = ["WIFI", "BLUETOOTH", "LOCATION", "VOLUME", "BRIGHTNESS", "INTERNET"] as const;
export const AUTO_UPDATE_POLICIES = [
  "ALWAYS",
  "WIFI_ONLY",
  "CHOICE_TO_THE_USER",
  "NEVER",
] as const;

const PACKAGE_NAME = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

export class RestrictionsDto {
  @ApiPropertyOptional({
    description:
      "Blocks developer options → no mock-location app, no USB debugging",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  developerOptionsDisabled?: boolean;

  @ApiPropertyOptional({
    description: "Block installing APKs from unknown sources",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  untrustedAppsBlocked?: boolean;

  @ApiPropertyOptional({
    description: "Force Google Play Protect app verification",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  playProtectEnforced?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  factoryResetDisabled?: boolean;
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  safeBootDisabled?: boolean;
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  addUserDisabled?: boolean;
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  modifyAccountsDisabled?: boolean;
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  usbFileTransferDisabled?: boolean;
  @ApiPropertyOptional({
    description:
      "Lock App info: users can't uninstall, force-stop, disable or clear data of apps, or change default apps",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  appsControlDisabled?: boolean;
  @ApiPropertyOptional({
    description: "Block SD card / USB OTG storage",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  mountPhysicalMediaDisabled?: boolean;
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  screenCaptureDisabled?: boolean;
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  bluetoothConfigDisabled?: boolean;
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  wifiConfigDisabled?: boolean;
}

export class KioskDto {
  @ApiPropertyOptional({
    description:
      "Replace the home screen with Google's locked launcher (only policy apps visible)",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({
    description: "Block access to the Settings app while in kiosk",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  settingsBlocked?: boolean;

  @ApiPropertyOptional({
    description: "Hide notifications & quick settings in the status bar",
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  statusBarDisabled?: boolean;

  @ApiPropertyOptional({
    description: "Block the power-button menu",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  powerButtonBlocked?: boolean;

  @ApiPropertyOptional({
    enum: KIOSK_BUILT_IN_APPS,
    isArray: true,
    description:
      "Agent devices: phone functions to include in the kiosk. Each phone finds its own app for it " +
      "(e.g. CAMERA → com.oplus.camera on realme, com.sec.android.app.camera on Samsung).",
    example: ["CAMERA", "PHONE", "MESSAGES"],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(KIOSK_BUILT_IN_APPS, { each: true })
  builtInApps?: (typeof KIOSK_BUILT_IN_APPS)[number][];

  @ApiPropertyOptional({
    enum: KIOSK_QUICK_SETTINGS,
    isArray: true,
    description: "Agent devices: quick-setting shortcuts on the kiosk screen, independent of the Settings app",
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(KIOSK_QUICK_SETTINGS, { each: true })
  quickSettings?: (typeof KIOSK_QUICK_SETTINGS)[number][];

  @ApiPropertyOptional({ description: "Agent devices: apps of the policy that are left out of the kiosk" })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Matches(PACKAGE_NAME, { each: true, message: "invalid package name" })
  excludedApps?: string[];
}

export class PasswordDto {
  @ApiPropertyOptional({ enum: PASSWORD_COMPLEXITY, default: "NONE" })
  @IsOptional()
  @IsIn(PASSWORD_COMPLEXITY)
  complexity?: (typeof PASSWORD_COMPLEXITY)[number];

  @ApiPropertyOptional({
    description:
      "Auto-lock after this many seconds of inactivity (0 = device default)",
    example: 300,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  maxInactivitySeconds?: number;
}

export class SystemUpdateDto {
  @ApiPropertyOptional({ enum: SYSTEM_UPDATE_TYPES, default: "DEFAULT" })
  @IsOptional()
  @IsIn(SYSTEM_UPDATE_TYPES)
  type?: (typeof SYSTEM_UPDATE_TYPES)[number];

  @ApiPropertyOptional({
    description: "WINDOWED — start, minutes after midnight (device local time)",
    example: 120,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  startMinutes?: number;

  @ApiPropertyOptional({
    description: "WINDOWED — end, minutes after midnight",
    example: 300,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1439)
  endMinutes?: number;
}

export class PolicyConfigDto {
  @ApiProperty({
    enum: APP_MODES,
    description:
      "ALLOWLIST = only apps in this policy can be installed (recommended)",
    default: "ALLOWLIST",
  })
  @IsIn(APP_MODES)
  appMode!: (typeof APP_MODES)[number];

  @ApiPropertyOptional({ enum: PERMISSION_POLICIES, default: "PROMPT" })
  @IsOptional()
  @IsIn(PERMISSION_POLICIES)
  defaultPermissionPolicy?: (typeof PERMISSION_POLICIES)[number];

  @ApiPropertyOptional({
    enum: ACCESS_MODES,
    description: "ENFORCED = GPS always on",
    default: "ENFORCED",
  })
  @IsOptional()
  @IsIn(ACCESS_MODES)
  location?: (typeof ACCESS_MODES)[number];

  @ApiPropertyOptional({
    enum: ACCESS_MODES,
    description:
      "ENFORCED = camera available (per-app access via permissions); DISABLED = no camera at all",
    default: "ENFORCED",
  })
  @IsOptional()
  @IsIn(ACCESS_MODES)
  camera?: (typeof ACCESS_MODES)[number];

  @ApiPropertyOptional({ enum: ACCESS_MODES, default: "USER_CHOICE" })
  @IsOptional()
  @IsIn(ACCESS_MODES)
  microphone?: (typeof ACCESS_MODES)[number];

  @ApiPropertyOptional({ type: RestrictionsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RestrictionsDto)
  restrictions?: RestrictionsDto;

  @ApiPropertyOptional({ type: KioskDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => KioskDto)
  kiosk?: KioskDto;

  @ApiPropertyOptional({ type: PasswordDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PasswordDto)
  password?: PasswordDto;

  @ApiPropertyOptional({ type: SystemUpdateDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SystemUpdateDto)
  systemUpdate?: SystemUpdateDto;

  @ApiPropertyOptional({ enum: AUTO_UPDATE_POLICIES, default: "ALWAYS" })
  @IsOptional()
  @IsIn(AUTO_UPDATE_POLICIES)
  appAutoUpdatePolicy?: (typeof AUTO_UPDATE_POLICIES)[number];

  @ApiPropertyOptional({
    description:
      "Google accounts allowed to unlock the device after a hardware factory reset (Factory Reset Protection)",
    example: ["mdm-admin@yourcompany.com"],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsEmail({}, { each: true })
  frpAdminEmails?: string[];

  @ApiPropertyOptional({
    description:
      "Packages always BLOCKED on top of the app list (e.g. known GPS-spoofing apps)",
    example: ["com.lexa.fakegps"],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Matches(PACKAGE_NAME, { each: true, message: "invalid package name" })
  blockedPackages?: string[];
}

/** Sensible defaults for field-force devices (anti-spoofing, locked down). */
export const DEFAULT_FIELD_FORCE_POLICY_CONFIG: PolicyConfigDto = {
  appMode: "ALLOWLIST",
  defaultPermissionPolicy: "PROMPT",
  location: "ENFORCED",
  camera: "ENFORCED",
  microphone: "USER_CHOICE",
  restrictions: {
    developerOptionsDisabled: true,
    untrustedAppsBlocked: true,
    playProtectEnforced: true,
    factoryResetDisabled: true,
    safeBootDisabled: true,
    addUserDisabled: true,
    modifyAccountsDisabled: true,
    usbFileTransferDisabled: true,
    appsControlDisabled: true,
    mountPhysicalMediaDisabled: true,
    screenCaptureDisabled: false,
    bluetoothConfigDisabled: false,
    wifiConfigDisabled: false,
  },
  kiosk: {
    enabled: false,
    settingsBlocked: true,
    statusBarDisabled: true,
    powerButtonBlocked: false,
    builtInApps: ["CAMERA", "PHONE"],
  },
  password: { complexity: "NONE", maxInactivitySeconds: 0 },
  systemUpdate: { type: "DEFAULT" },
  appAutoUpdatePolicy: "ALWAYS",
  frpAdminEmails: [],
  blockedPackages: [
    // Well-known fake-GPS apps. Redundant under ALLOWLIST, kept as belt-and-braces.
    "com.lexa.fakegps",
    "com.incorporateapps.fakegps.fre",
    "com.blogspot.newapphorizons.fakegps",
    "com.theappninjas.fakegpsjoystick",
    "com.evezzon.fakegps",
    "com.rosteam.gpsemulator",
    "com.gsmartstudio.fakegps",
    "ru.gavrikov.mocklocations",
  ],
};
