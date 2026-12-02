import { ApiPropertyOptional, ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsEmail, IsInt, IsOptional, IsString, IsUrl, MaxLength } from "class-validator";

export class OrgScopedDto {
  @ApiPropertyOptional({ description: "SUPER_ADMIN only — target organization" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orgId?: number;
}

export class CreateSignupUrlDto extends OrgScopedDto {
  @ApiPropertyOptional({
    description:
      "Email of the person who will complete the Google signup (pre-filled on Google's page)",
  })
  @IsOptional()
  @IsEmail()
  adminEmail?: string;

  @ApiPropertyOptional({ description: "Name shown in managed Google Play", example: "Acme Field Devices" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  enterpriseDisplayName?: string;
}

export class SignupCallbackQueryDto {
  @ApiProperty()
  @IsString()
  state!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  enterpriseToken?: string;
}

export class CreateWebTokenDto extends OrgScopedDto {
  @ApiProperty({
    description: "URL of the admin-panel page that embeds the managed Play iframe",
    example: "http://localhost:5173/apps/catalog",
  })
  @IsUrl({ require_tld: false })
  parentFrameUrl!: string;
}
