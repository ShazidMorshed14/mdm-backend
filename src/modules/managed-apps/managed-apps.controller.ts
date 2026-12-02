import {
  Body,
  Controller,
  Delete,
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
import { CONFIG_ADMIN_ROLES } from "@common/constants";
import { ManagedAppsService } from "./managed-apps.service";
import {
  CreateManagedAppDto,
  GetManagedAppsQueryDto,
  SetMinimumVersionDto,
  UpdateManagedAppDto,
} from "./dto/managed-apps.dto";

@ApiTags("Managed Apps")
@WebRoute()
@SwaggerAuth()
@Controller("managed-apps")
export class ManagedAppsController {
  constructor(private readonly service: ManagedAppsService) {}

  @Post()
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Add an app (Play / private Play package) to the org catalog" })
  async create(
    @Body() dto: CreateManagedAppDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.create(dto, user);
    return res.status(result.status).json(result);
  }

  @Get()
  @ApiOperation({ summary: "List the app catalog" })
  async findAll(
    @Query() query: GetManagedAppsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findAll(query, user);
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get an app and the policies that use it" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Get(":id/versions")
  @ApiOperation({ summary: "Installed version distribution across devices" })
  async versions(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.versionReport(id, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id")
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Update an app (affected devices are re-synced)" })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateManagedAppDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.update(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id/minimum-version")
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Force-update: devices below this versionCode must update" })
  async setMinimumVersion(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: SetMinimumVersionDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.setMinimumVersion(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Delete(":id")
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Delete an app from the catalog and from every policy that uses it" })
  async remove(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.remove(id, user);
    return res.status(result.status).json(result);
  }
}
