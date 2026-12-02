import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

export const AGENT_MANAGEMENT_MODES = ["FULLY_MANAGED", "WORK_PROFILE"] as const;

/** Hardware / software facts the agent reads from android.os.Build & friends. */
export class AgentDeviceInfoDto {
  @ApiPropertyOptional({ example: "realme" }) @IsOptional() @IsString() @MaxLength(100) manufacturer?: string;
  @ApiPropertyOptional({ example: "realme" }) @IsOptional() @IsString() @MaxLength(100) brand?: string;
  @ApiPropertyOptional({ example: "RMX3231" }) @IsOptional() @IsString() @MaxLength(100) model?: string;
  @ApiPropertyOptional({ example: "11" }) @IsOptional() @IsString() @MaxLength(20) androidVersion?: string;
  @ApiPropertyOptional({ example: 30 }) @IsOptional() @Type(() => Number) @IsInt() apiLevel?: number;
  @ApiPropertyOptional({ example: "2026-09-05" }) @IsOptional() @IsString() @MaxLength(20) securityPatchLevel?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) serialNumber?: string;
  @ApiPropertyOptional({ example: 82, description: "percent 0–100 (same unit as AMAPI)" })
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100) batteryLevel?: number;
  @ApiPropertyOptional({ example: "1.0.0" }) @IsOptional() @IsString() @MaxLength(40) agentVersionName?: string;
  @ApiPropertyOptional({ example: 1 }) @IsOptional() @Type(() => Number) @IsInt() agentVersionCode?: number;
}

export class EnrollAgentDto {
  @ApiProperty({ example: "K7QM-4XHT-9PZB", description: "Enrollment code from the panel (or the QR extras)" })
  @IsString()
  @MinLength(12)
  @MaxLength(20)
  enrollmentCode!: string;

  @ApiProperty({ enum: AGENT_MANAGEMENT_MODES, description: "What the agent actually is on this phone" })
  @IsIn(AGENT_MANAGEMENT_MODES)
  managementMode!: (typeof AGENT_MANAGEMENT_MODES)[number];

  @ApiProperty({ type: AgentDeviceInfoDto })
  @ValidateNested()
  @Type(() => AgentDeviceInfoDto)
  device!: AgentDeviceInfoDto;
}

export class AgentAppDto {
  @ApiProperty({ example: "com.whatsapp" }) @IsString() @MaxLength(255) packageName!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) displayName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) versionName?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() versionCode?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() system?: boolean;
  @ApiPropertyOptional({ description: "Hidden by the agent (blocked)" }) @IsOptional() @IsBoolean() hidden?: boolean;
}

export class PolicyFailureDto {
  @ApiProperty({ example: "restrictions.developerOptionsDisabled" }) @IsString() @MaxLength(200) key!: string;
  @ApiProperty({ example: "SecurityException: …" }) @IsString() @MaxLength(1000) error!: string;
}

export class AgentCheckinDto {
  @ApiPropertyOptional({ type: AgentDeviceInfoDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AgentDeviceInfoDto)
  device?: AgentDeviceInfoDto;

  @ApiPropertyOptional({ description: "Policy version the agent has applied (omit if it applied nothing new)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  appliedPolicyVersion?: number;

  @ApiPropertyOptional({ type: [PolicyFailureDto], description: "Settings the agent could not apply" })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PolicyFailureDto)
  policyFailures?: PolicyFailureDto[];

  @ApiPropertyOptional({
    description: "Compliance snapshot",
    example: { isDeviceOwner: true, developerOptionsEnabled: false, adbEnabled: false, locationEnabled: true },
  })
  @IsOptional()
  @IsObject()
  state?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [AgentAppDto], description: "Full installed-app inventory (send only when it changed)" })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1500)
  @ValidateNested({ each: true })
  @Type(() => AgentAppDto)
  apps?: AgentAppDto[];

  @ApiPropertyOptional({ description: "FCM registration token (when push is configured)" })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  pushToken?: string;
}

export class AgentCommandResultDto {
  @ApiProperty({ enum: ["SUCCEEDED", "FAILED"] })
  @IsIn(["SUCCEEDED", "FAILED"])
  status!: "SUCCEEDED" | "FAILED";

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  error?: string;
}

export const AGENT_REPORTABLE_EVENTS = [
  "MOCK_LOCATION",
  "DEV_OPTIONS_ENABLED",
  "APP_TAMPERED",
  "DEVICE_COMPROMISED",
  "OTHER",
] as const;

export class AgentSecurityEventDto {
  @ApiProperty({ enum: AGENT_REPORTABLE_EVENTS })
  @IsIn(AGENT_REPORTABLE_EVENTS)
  type!: (typeof AGENT_REPORTABLE_EVENTS)[number];

  @ApiPropertyOptional({ example: { reason: "Developer options switched on" } })
  @IsOptional()
  @IsObject()
  details?: Record<string, unknown>;
}
