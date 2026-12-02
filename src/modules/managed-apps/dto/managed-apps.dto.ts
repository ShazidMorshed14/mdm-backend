import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { PaginationQueryDto } from "@common/dto/pagination.dto";

export class CreateManagedAppDto {
  @ApiProperty({ example: "com.manush.fieldforce" })
  @IsString()
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/, { message: "invalid package name" })
  packageName!: string;

  @ApiProperty({ example: "Manush Field Force" })
  @IsString()
  @MaxLength(150)
  title!: string;

  @ApiPropertyOptional({
    description:
      "Your field force app — receives device credentials via managed configuration. One per org.",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isFieldApp?: boolean;

  @ApiPropertyOptional({ description: "Devices below this versionCode are force-updated" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minimumVersionCode?: number;

  @ApiPropertyOptional({
    description:
      "Agent devices only: APK the agent downloads and installs silently (FORCE_INSTALLED / PREINSTALLED). " +
      "Send null to clear. AMAPI devices use managed Google Play instead.",
    example: "https://files.example.com/apps/fieldforce-43.apk",
  })
  @IsOptional()
  @ValidateIf((o) => o.apkUrl !== null)
  @IsUrl({ protocols: ["http", "https"], require_tld: false, require_protocol: true })
  @MaxLength(500)
  apkUrl?: string | null;

  @ApiPropertyOptional({ description: "versionCode of the APK at apkUrl — older installs are updated", example: 43 })
  @IsOptional()
  @ValidateIf((o) => o.apkVersionCode !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  apkVersionCode?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ description: "SUPER_ADMIN only — target organization" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orgId?: number;
}

export class UpdateManagedAppDto extends PartialType(
  OmitType(CreateManagedAppDto, ["packageName", "orgId"] as const),
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SetMinimumVersionDto {
  @ApiProperty({
    description: "versionCode of the release you just published; older installs are forced to update",
    example: 43,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minimumVersionCode!: number;
}

export class GetManagedAppsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  // Read the raw value: enableImplicitConversion turns "false" into true before @Transform runs
  @Transform(({ obj, key }) => obj[key] === true || obj[key] === "true")
  @IsBoolean()
  isActive?: boolean;
}
