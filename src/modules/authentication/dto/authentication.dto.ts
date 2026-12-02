import { ApiProperty } from "@nestjs/swagger";
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export class LoginDto {
  @ApiProperty({ description: "Email or phone number", example: "admin@manush.tech" })
  @IsString()
  @IsNotEmpty()
  identifier!: string;

  @ApiProperty({ minLength: 6, example: "ChangeMe@123" })
  @IsString()
  @MinLength(6)
  password!: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: "Session id returned at login (validateToken)" })
  @IsString()
  @IsNotEmpty()
  validateToken!: string;

  @ApiProperty({ description: "Opaque refresh-token id returned at login" })
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  currentPassword!: string;

  @ApiProperty({
    minLength: 8,
    maxLength: 64,
    description:
      "8–64 chars with at least one lowercase, one uppercase, one digit and one special character",
  })
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\da-zA-Z]).+$/, {
    message:
      "newPassword must contain a lowercase letter, an uppercase letter, a digit and a special character",
  })
  newPassword!: string;
}
