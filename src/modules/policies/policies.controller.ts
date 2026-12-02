import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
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
import { PoliciesService } from "./policies.service";
import {
  AppVisibilityDto,
  CreatePolicyDto,
  GetPoliciesQueryDto,
  PreviewPolicyQueryDto,
  SetPolicyAppsDto,
  UpdatePolicyDto,
} from "./dto/policies.dto";

@ApiTags("Policies")
@WebRoute()
@SwaggerAuth()
@Controller("policies")
export class PoliciesController {
  constructor(private readonly service: PoliciesService) {}

  @Get("defaults")
  @ApiOperation({
    summary:
      "Recommended field-force policy config (starting point for the editor)",
  })
  defaults(@Res() res: Response) {
    const result = this.service.getDefaults();
    return res.status(result.status).json(result);
  }

  @Post()
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Create a policy template" })
  async create(
    @Body() dto: CreatePolicyDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.create(dto, user);
    return res.status(result.status).json(result);
  }

  @Get()
  @ApiOperation({ summary: "List policy templates" })
  async findAll(
    @Query() query: GetPoliciesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findAll(query, user);
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get a policy template with its apps" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id")
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({
    summary:
      "Update a policy (config changes are pushed to every device using it)",
  })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdatePolicyDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.update(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Put(":id/apps")
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({
    summary:
      "Replace the policy's app list (install types, permissions, managed config)",
  })
  async setApps(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: SetPolicyAppsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.setApps(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/sync")
  @HttpCode(HttpStatus.OK)
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Re-push this policy to all of its devices" })
  async sync(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.syncNow(id, user);
    return res.status(result.status).json(result);
  }

  @Get(":id/preview")
  @ApiOperation({ summary: "Show the compiled Android Management API JSON" })
  async preview(
    @Param("id", ParseIntPipe) id: number,
    @Query() query: PreviewPolicyQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.preview(id, query, user);
    return res.status(result.status).json(result);
  }

  @Delete(":id")
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Delete an unused policy" })
  async remove(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.remove(id, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/apps/hide")
  @HttpCode(HttpStatus.OK)
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({ summary: "Hide an app on every device using this policy" })
  async hideApp(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: AppVisibilityDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.setAppVisibility(id, dto, true, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/apps/show")
  @HttpCode(HttpStatus.OK)
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({
    summary: "Show (un-hide) an app on every device using this policy",
  })
  async showApp(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: AppVisibilityDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.setAppVisibility(id, dto, false, user);
    return res.status(result.status).json(result);
  }
}
