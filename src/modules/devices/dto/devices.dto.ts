import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";
import { DeviceCommandType, DeviceStatus } from "@prisma/client";
import { PaginationQueryDto } from "@common/dto/pagination.dto";

export class GetDevicesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: DeviceStatus })
  @IsOptional()
  @IsEnum(DeviceStatus)
  status?: DeviceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  policyId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  // Read the raw value: enableImplicitConversion turns "false" into true before @Transform runs
  @Transform(({ obj, key }) => obj[key] === true || obj[key] === "true")
  @IsBoolean()
  isQuarantined?: boolean;

  @ApiPropertyOptional({ description: "false = only non-compliant devices" })
  @IsOptional()
  // Read the raw value: enableImplicitConversion turns "false" into true before @Transform runs
  @Transform(({ obj, key }) =>
    obj[key] === undefined
      ? undefined
      : obj[key] === true || obj[key] === "true",
  )
  @IsBoolean()
  compliant?: boolean;

  @ApiPropertyOptional({ description: "Devices not seen for at least N hours" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  offlineHours?: number;
}

export class UpdateDeviceDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  assignedTo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  employeeCode?: string;

  @ApiPropertyOptional({
    description:
      "Test / development phone: never automatically quarantined; developer options not flagged",
  })
  @IsOptional()
  @IsBoolean()
  isTestDevice?: boolean;

  @ApiPropertyOptional({
    description:
      "Move the device to another policy template (pushed immediately)",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  policyId?: number;
}

export class IssueCommandDto {
  @ApiProperty({ enum: DeviceCommandType })
  @IsEnum(DeviceCommandType)
  type!: DeviceCommandType;

  @ApiPropertyOptional({
    description: "RESET_PASSWORD — new screen-lock password (empty clears it)",
  })
  @ValidateIf(
    (o) =>
      o.type === DeviceCommandType.RESET_PASSWORD &&
      o.newPassword !== undefined,
  )
  @IsString()
  @MaxLength(64)
  newPassword?: string;

  @ApiPropertyOptional({
    description: "START_LOST_MODE — message on the lock screen",
  })
  @ValidateIf((o) => o.type === DeviceCommandType.START_LOST_MODE)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  lostMessage?: string;

  @ApiPropertyOptional({
    description: "START_LOST_MODE — phone number to call",
  })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  lostPhoneNumber?: string;

  @ApiPropertyOptional({ description: "START_LOST_MODE — email to contact" })
  @IsOptional()
  @IsEmail()
  lostEmailAddress?: string;

  @ApiPropertyOptional({
    description: "CLEAR_APP_DATA — packages whose data to clear",
  })
  @ValidateIf((o) => o.type === DeviceCommandType.CLEAR_APP_DATA)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/, { each: true })
  packageNames?: string[];
}

export class QuarantineDeviceDto {
  @ApiProperty({ example: "Repeated fake-GPS detection" })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;

  @ApiPropertyOptional({
    description: "Also lock the screen immediately",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  lock?: boolean;
}

export class WipeDeviceDto {
  @ApiProperty({ description: "Your own password — required to wipe" })
  @IsString()
  @MinLength(1)
  password!: string;

  @ApiPropertyOptional({
    description: "Shown on the device after the wipe (max 200 chars)",
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class GetLocationsQueryDto {
  @ApiPropertyOptional({ example: "2026-11-12T00:00:00Z" })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ example: "2026-11-12T23:59:59Z" })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ default: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;

  @ApiPropertyOptional({
    description: "Only points flagged as mocked / implausible",
  })
  @IsOptional()
  // Read the raw value: enableImplicitConversion turns "false" into true before @Transform runs
  @Transform(({ obj, key }) => obj[key] === true || obj[key] === "true")
  @IsBoolean()
  flaggedOnly?: boolean;
}
