import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { DeviceProvider, EnrollmentTokenStatus } from "@prisma/client";
import { PaginationQueryDto } from "@common/dto/pagination.dto";

export class CreateEnrollmentTokenDto {
  @ApiPropertyOptional({
    enum: DeviceProvider,
    default: DeviceProvider.AMAPI,
    description:
      "AMAPI = Google's Android Device Policy (org must be bound, needs Google quota) · " +
      "AGENT = Manush Shield agent app (no Google dependency)",
  })
  @IsOptional()
  @IsEnum(DeviceProvider)
  provider?: DeviceProvider;

  @ApiPropertyOptional({ description: "Policy template for this device (defaults to the org's default policy)" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  policyId?: number;

  @ApiPropertyOptional({ example: "Dhaka North — Device 12" })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;

  @ApiPropertyOptional({ example: "Rahim Uddin" })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  assignedTo?: string;

  @ApiPropertyOptional({ example: "EMP-1042" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  employeeCode?: string;

  @ApiPropertyOptional({ description: "Test / development phone — never automatically quarantined", default: false })
  @IsOptional()
  @IsBoolean()
  isTestDevice?: boolean;

  @ApiPropertyOptional({ description: "Token lifetime in days (1–90)", example: 7 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  durationDays?: number;

  @ApiPropertyOptional({ description: "SUPER_ADMIN only — target organization" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orgId?: number;
}

export class GetEnrollmentTokensQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: DeviceProvider })
  @IsOptional()
  @IsEnum(DeviceProvider)
  provider?: DeviceProvider;

  @ApiPropertyOptional({ enum: EnrollmentTokenStatus })
  @IsOptional()
  @IsEnum(EnrollmentTokenStatus)
  status?: EnrollmentTokenStatus;
}
