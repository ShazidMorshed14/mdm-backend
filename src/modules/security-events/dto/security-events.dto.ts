import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString, MaxLength } from "class-validator";
import { SecurityEventSeverity, SecurityEventType } from "@prisma/client";
import { PaginationQueryDto } from "@common/dto/pagination.dto";

export class GetSecurityEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SecurityEventType })
  @IsOptional()
  @IsEnum(SecurityEventType)
  type?: SecurityEventType;

  @ApiPropertyOptional({ enum: SecurityEventSeverity })
  @IsOptional()
  @IsEnum(SecurityEventSeverity)
  severity?: SecurityEventSeverity;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  deviceId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  // Read the raw value: enableImplicitConversion turns "false" into true before @Transform runs
  @Transform(({ obj, key }) => obj[key] === true || obj[key] === "true")
  @IsBoolean()
  isResolved?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class ResolveSecurityEventDto {
  @ApiPropertyOptional({ example: "Talked to the employee, app removed" })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
