import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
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
import { notFound } from "@common/utils/response";
import { ROLE } from "@common/constants";
import { OrganizationsService } from "./organizations.service";
import {
  CreateOrganizationDto,
  GetOrganizationsQueryDto,
  UpdateOrganizationDto,
} from "./dto/organizations.dto";

@ApiTags("Organizations")
@WebRoute()
@SwaggerAuth()
@Controller("organizations")
export class OrganizationsController {
  constructor(private readonly service: OrganizationsService) {}

  @Post()
  @Roles(ROLE.SUPER_ADMIN)
  @ApiOperation({ summary: "Create an organization (customer tenant)" })
  async create(
    @Body() dto: CreateOrganizationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.create(dto, user);
    return res.status(result.status).json(result);
  }

  @Get()
  @Roles(ROLE.SUPER_ADMIN)
  @ApiOperation({ summary: "List organizations" })
  async findAll(@Query() query: GetOrganizationsQueryDto, @Res() res: Response) {
    const result = await this.service.findAll(query);
    return res.status(result.status).json(result);
  }

  @Get("me")
  @ApiOperation({ summary: "The current user's organization" })
  async mine(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const result = user.orgId
      ? await this.service.findOne(user.orgId, user)
      : notFound("Platform users are not attached to an organization");
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get an organization" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id")
  @Roles(ROLE.SUPER_ADMIN)
  @ApiOperation({ summary: "Update an organization" })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateOrganizationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.update(id, dto, user);
    return res.status(result.status).json(result);
  }
}
