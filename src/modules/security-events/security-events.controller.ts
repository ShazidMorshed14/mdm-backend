import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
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
import { SecurityEventsService } from "./security-events.service";
import { GetSecurityEventsQueryDto, ResolveSecurityEventDto } from "./dto/security-events.dto";

@ApiTags("Security Events")
@WebRoute()
@SwaggerAuth()
@Controller("security-events")
export class SecurityEventsController {
  constructor(private readonly service: SecurityEventsService) {}

  @Get()
  @ApiOperation({ summary: "Spoofing / integrity / posture events feed" })
  async findAll(
    @Query() query: GetSecurityEventsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findAll(query, user);
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get one event" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id/resolve")
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({ summary: "Mark an event as handled" })
  async resolve(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ResolveSecurityEventDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.resolve(id, dto, user);
    return res.status(result.status).json(result);
  }
}
