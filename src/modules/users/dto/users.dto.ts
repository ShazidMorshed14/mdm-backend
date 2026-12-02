import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { UserStatus } from "@prisma/client";
import { ROLE } from "@common/constants";
import { PaginationQueryDto } from "@common/dto/pagination.dto";

const ASSIGNABLE_ROLES = [ROLE.ORG_ADMIN, ROLE.OPERATOR, ROLE.VIEWER, ROLE.SUPER_ADMIN];

export class CreateUserDto {
  @ApiProperty({ example: "operator@company.com" })
  @Transform(({ value }) => String(value).trim().toLowerCase())
  @IsEmail()
  email!: string;

  @ApiPropertyOptional({ example: "01700000000" })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiProperty({ example: "Field Ops Manager" })
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiProperty({ enum: ASSIGNABLE_ROLES, example: ROLE.OPERATOR })
  @IsIn(ASSIGNABLE_ROLES)
  role!: string;

  @ApiPropertyOptional({ description: "SUPER_ADMIN only — org to create the user in" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orgId?: number;
}

export class UpdateUserDto extends PartialType(OmitType(CreateUserDto, ["orgId"] as const)) {
  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ description: "Unlock an account locked by failed logins" })
  @IsOptional()
  @IsBoolean()
  resetLoginAttempts?: boolean;
}

export class GetUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;
}
