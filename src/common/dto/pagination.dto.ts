import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from "class-validator";

export interface PaginationMeta {
  page: number;
  limit: number;
}

export class PaginatedResult<T> {
  items: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };

  constructor(items: T[], total: number, pagination: PaginationMeta) {
    this.items = items;
    this.meta = {
      total,
      page: pagination.page,
      limit: pagination.limit,
      totalPages: Math.ceil(total / pagination.limit),
    };
  }
}

/** Base query DTO for list endpoints. Extend it per module. */
export class PaginationQueryDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ description: "Return everything (max 10000 rows)" })
  @IsOptional()
  // Read the raw value: enableImplicitConversion turns "false" into true before @Transform runs
  @Transform(({ obj, key }) => obj[key] === true || obj[key] === "true")
  @IsBoolean()
  pageLess?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description: "SUPER_ADMIN only — act on this organization",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  orgId?: number;
}
