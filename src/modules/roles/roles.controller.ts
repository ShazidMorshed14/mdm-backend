import { Controller, Get, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { SwaggerAuth } from "@common/decorators/swagger-auth.decorator";
import { WebRoute } from "@common/decorators/response-type.decorator";
import { RolesService } from "./roles.service";

@ApiTags("Roles")
@WebRoute()
@SwaggerAuth()
@Controller("roles")
export class RolesController {
  constructor(private readonly service: RolesService) {}

  @Get()
  @ApiOperation({ summary: "List roles (seeded, read-only)" })
  async findAll(@Res() res: Response) {
    const result = await this.service.findAll();
    return res.status(result.status).json(result);
  }
}
