import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class LocationPointDto {
  @ApiProperty({ example: 23.7808 })
  @Type(() => Number)
  @IsLatitude()
  latitude!: number;

  @ApiProperty({ example: 90.4152 })
  @Type(() => Number)
  @IsLongitude()
  longitude!: number;

  @ApiPropertyOptional({ description: "metres" })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  accuracy?: number;

  @ApiPropertyOptional({ description: "m/s as reported by Android" })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  speed?: number;

  @ApiProperty({ description: "Location.isMock() / geolocator Position.isMocked" })
  @IsBoolean()
  isMocked!: boolean;

  @ApiProperty({ example: "2026-11-12T10:15:00Z" })
  @IsDateString()
  recordedAt!: string;
}

export class SubmitLocationsDto {
  @ApiProperty({ type: [LocationPointDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => LocationPointDto)
  points!: LocationPointDto[];
}

export const APP_REPORTABLE_EVENTS = [
  "MOCK_LOCATION",
  "DEV_OPTIONS_ENABLED",
  "APP_TAMPERED",
  "OTHER",
] as const;

export class ReportSecurityEventDto {
  @ApiProperty({ enum: APP_REPORTABLE_EVENTS })
  @IsIn(APP_REPORTABLE_EVENTS)
  type!: (typeof APP_REPORTABLE_EVENTS)[number];

  @ApiPropertyOptional({ example: { latitude: 23.78, longitude: 90.41, provider: "gps" } })
  @IsOptional()
  @IsObject()
  details?: Record<string, unknown>;
}

export class VerifyIntegrityDto {
  @ApiProperty({ description: "Token from IntegrityManager.requestIntegrityToken(nonce)" })
  @IsString()
  @MaxLength(20000)
  integrityToken!: string;
}
