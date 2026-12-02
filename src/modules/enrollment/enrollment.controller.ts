import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { SwaggerAuth } from "@common/decorators/swagger-auth.decorator";
import { WebRoute } from "@common/decorators/response-type.decorator";
import { Roles } from "@common/decorators/roles.decorator";
import { CurrentUser } from "@common/decorators/current-user.decorator";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { DEVICE_OPERATOR_ROLES } from "@common/constants";
import { EnrollmentService } from "./enrollment.service";
import { CreateEnrollmentTokenDto, GetEnrollmentTokensQueryDto } from "./dto/enrollment.dto";

@ApiTags("Enrollment")
@WebRoute()
@SwaggerAuth()
@Controller("enrollment-tokens")
export class EnrollmentController {
  constructor(private readonly service: EnrollmentService) {}

  @Post()
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({ summary: "Create a one-time enrollment QR for one device" })
  async create(
    @Body() dto: CreateEnrollmentTokenDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.create(dto, user);
    return res.status(result.status).json(result);
  }

  @Get()
  @ApiOperation({ summary: "List enrollment tokens" })
  async findAll(
    @Query() query: GetEnrollmentTokensQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findAll(query, user);
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a token (includes the QR payload)" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Delete(":id")
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({ summary: "Revoke an unused token" })
  async revoke(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.revoke(id, user);
    return res.status(result.status).json(result);
  }
}
