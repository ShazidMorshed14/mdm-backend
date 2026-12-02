import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { IsEmail, IsEnum, IsOptional, IsString, MaxLength } from "class-validator";
import { OrganizationStatus } from "@prisma/client";
import { PaginationQueryDto } from "@common/dto/pagination.dto";

export class CreateOrganizationDto {
  @ApiProperty({ example: "Acme Distribution Ltd." })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ example: "it@acme.com" })
  @IsOptional()
  @IsEmail()
  contactEmail?: string;
}

export class UpdateOrganizationDto extends PartialType(CreateOrganizationDto) {
  @ApiPropertyOptional({ enum: OrganizationStatus })
  @IsOptional()
  @IsEnum(OrganizationStatus)
  status?: OrganizationStatus;
}

export class GetOrganizationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: OrganizationStatus })
  @IsOptional()
  @IsEnum(OrganizationStatus)
  status?: OrganizationStatus;
}
