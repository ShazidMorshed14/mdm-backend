import { Controller, Get, Query, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { SwaggerAuth } from "@common/decorators/swagger-auth.decorator";
import { WebRoute } from "@common/decorators/response-type.decorator";
import { Roles } from "@common/decorators/roles.decorator";
import { PaginationQueryDto } from "@common/dto/pagination.dto";
import { ROLE } from "@common/constants";
import { AmapiNotificationsService } from "./amapi-notifications.service";

@ApiTags("AMAPI Notifications")
@WebRoute()
@SwaggerAuth()
@Controller("amapi-notifications")
export class AmapiNotificationsController {
  constructor(private readonly service: AmapiNotificationsService) {}

  @Get()
  @Roles(ROLE.SUPER_ADMIN)
  @ApiOperation({ summary: "Raw Google notifications received (debugging)" })
  async list(@Query() query: PaginationQueryDto, @Res() res: Response) {
    const result = await this.service.list(query);
    return res.status(result.status).json(result);
  }
}
