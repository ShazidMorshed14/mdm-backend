import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import {
  AppAutoUpdateMode,
  AppInstallType,
  PermissionPolicy,
} from "@prisma/client";
import { PaginationQueryDto } from "@common/dto/pagination.dto";
import { PolicyConfigDto } from "./policy-config.dto";

export class CreatePolicyDto {
  @ApiProperty({ example: "Field Force — Standard" })
  @IsString()
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    description: "Used when an enrollment request doesn't specify a policy",
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({
    type: PolicyConfigDto,
    description:
      "Omit to start from the field-force defaults (GET policies/defaults)",
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PolicyConfigDto)
  config?: PolicyConfigDto;

  @ApiPropertyOptional({
    description: "SUPER_ADMIN only — target organization",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orgId?: number;
}

export class UpdatePolicyDto extends PartialType(CreatePolicyDto) {}

export class PermissionGrantDto {
  @ApiProperty({ example: "android.permission.ACCESS_FINE_LOCATION" })
  @IsString()
  @Matches(/^[a-zA-Z0-9_.]+$/)
  permission!: string;

  @ApiProperty({ enum: PermissionPolicy })
  @IsEnum(PermissionPolicy)
  policy!: PermissionPolicy;
}

export class PolicyAppItemDto {
  @ApiProperty({ description: "ManagedApps.id from the app catalog" })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  managedAppId!: number;

  @ApiProperty({
    enum: AppInstallType,
    example: AppInstallType.FORCE_INSTALLED,
  })
  @IsEnum(AppInstallType)
  installType!: AppInstallType;

  @ApiPropertyOptional({
    enum: AppAutoUpdateMode,
    default: AppAutoUpdateMode.AUTO_UPDATE_DEFAULT,
  })
  @IsOptional()
  @IsEnum(AppAutoUpdateMode)
  autoUpdateMode?: AppAutoUpdateMode;

  @ApiPropertyOptional({
    enum: PermissionPolicy,
    description: "Default for this app's runtime permissions",
  })
  @IsOptional()
  @IsEnum(PermissionPolicy)
  defaultPermissionPolicy?: PermissionPolicy;

  @ApiPropertyOptional({ type: [PermissionGrantDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PermissionGrantDto)
  permissionGrants?: PermissionGrantDto[];

  @ApiPropertyOptional({
    description:
      "Managed configuration (keys must exist in the app's app_restrictions.xml)",
  })
  @IsOptional()
  @IsObject()
  managedConfiguration?: Record<string, unknown>;

  @ApiPropertyOptional({
    description: "Block Force stop / Clear data for this app",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  userControlDisallowed?: boolean;
}

export class SetPolicyAppsDto {
  @ApiProperty({
    type: [PolicyAppItemDto],
    description: "Replaces the policy's full app list",
  })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PolicyAppItemDto)
  apps!: PolicyAppItemDto[];
}

export class GetPoliciesQueryDto extends PaginationQueryDto {}

export class PreviewPolicyQueryDto {
  @ApiPropertyOptional({
    description: "Compile as it would be for this device",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  deviceId?: number;

  @ApiPropertyOptional({ description: "Preview the quarantine overlay" })
  @IsOptional()
  @IsIn(["true", "false"])
  quarantined?: "true" | "false";

  @ApiPropertyOptional({
    enum: ["AMAPI", "AGENT"],
    description: "Template preview target (default AMAPI)",
  })
  @IsOptional()
  @IsIn(["AMAPI", "AGENT"])
  provider?: "AMAPI" | "AGENT";
}

export class AppVisibilityDto {
  @ApiProperty({ example: "com.facebook.katana" })
  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/, {
    message: "invalid package name",
  })
  packageName!: string;

  @ApiPropertyOptional({
    description: "App name — used if Show has to add it to the catalog",
    example: "Facebook",
  })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @ApiPropertyOptional({
    description: "System app (preinstalled) — Allowlist mode never hides those",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isSystem?: boolean;
}
