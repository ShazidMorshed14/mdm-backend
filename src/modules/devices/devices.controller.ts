import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { RateLimit } from "@common/decorators/rate-limit.decorator";
import { CurrentUser } from "@common/decorators/current-user.decorator";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { PaginationQueryDto } from "@common/dto/pagination.dto";
import { CONFIG_ADMIN_ROLES, DEVICE_OPERATOR_ROLES } from "@common/constants";
import { DevicesService } from "./devices.service";
import { DeviceCommandsService } from "./device-commands.service";
import {
  GetDevicesQueryDto,
  GetLocationsQueryDto,
  IssueCommandDto,
  QuarantineDeviceDto,
  UpdateDeviceDto,
  WipeDeviceDto,
} from "./dto/devices.dto";

@ApiTags("Devices")
@WebRoute()
@SwaggerAuth()
@Controller("devices")
export class DevicesController {
  constructor(
    private readonly service: DevicesService,
    private readonly commands: DeviceCommandsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      "List devices (filters: status, policy, quarantine, compliance, offline)",
  })
  async findAll(
    @Query() query: GetDevicesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findAll(query, user);
    return res.status(result.status).json(result);
  }

  @Get("summary")
  @ApiOperation({ summary: "Dashboard counters" })
  async summary(
    @Query() query: PaginationQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.summary(query, user);
    return res.status(result.status).json(result);
  }

  @Get(":id")
  @ApiOperation({ summary: "Device detail" })
  async findOne(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.findOne(id, user);
    return res.status(result.status).json(result);
  }

  @Patch(":id")
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({ summary: "Update label/assignee or move to another policy" })
  async update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateDeviceDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.update(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Get(":id/applications")
  @ApiOperation({ summary: "Installed apps (from the latest status report)" })
  async applications(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.applications(id, user);
    return res.status(result.status).json(result);
  }

  @Get(":id/locations")
  @ApiOperation({ summary: "Location history reported by the field app" })
  async locations(
    @Param("id", ParseIntPipe) id: number,
    @Query() query: GetLocationsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.locations(id, query, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/sync-policy")
  @HttpCode(HttpStatus.OK)
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({ summary: "Re-push this device's policy to Google" })
  async syncPolicy(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.syncPolicy(id, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Pull the latest device state from Google" })
  async refresh(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.refresh(id, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/commands")
  @Roles(...DEVICE_OPERATOR_ROLES)
  @RateLimit(30, 60)
  @ApiOperation({
    summary: "Send LOCK / REBOOT / RESET_PASSWORD / lost mode / CLEAR_APP_DATA",
  })
  async issueCommand(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: IssueCommandDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.commands.issueFromAdmin(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Get(":id/commands")
  @ApiOperation({ summary: "Command history" })
  async listCommands(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.commands.list(id, user);
    return res.status(result.status).json(result);
  }

  @Post("commands/:commandId/refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Poll Google for a command's status" })
  async refreshCommand(
    @Param("commandId", ParseIntPipe) commandId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.commands.refresh(commandId, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/quarantine")
  @HttpCode(HttpStatus.OK)
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({ summary: "Lock the device into the field app only" })
  async quarantine(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: QuarantineDeviceDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.quarantineFromAdmin(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/release")
  @HttpCode(HttpStatus.OK)
  @Roles(...DEVICE_OPERATOR_ROLES)
  @ApiOperation({
    summary: "Release from quarantine (back to its normal policy)",
  })
  async release(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.releaseFromAdmin(id, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/wipe")
  @HttpCode(HttpStatus.OK)
  @Roles(...CONFIG_ADMIN_ROLES)
  @RateLimit(5, 60)
  @ApiOperation({
    summary: "FACTORY RESET the device (requires your password)",
  })
  async wipe(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: WipeDeviceDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.wipe(id, dto, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/remove")
  @HttpCode(HttpStatus.OK)
  @Roles(...CONFIG_ADMIN_ROLES)
  @ApiOperation({
    summary:
      "Remove the device from the panel WITHOUT erasing it (phone already reset, lost for good, or agent removed)",
  })
  async remove(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.remove(id, user);
    return res.status(result.status).json(result);
  }

  @Post(":id/ping")
  @HttpCode(HttpStatus.OK)
  @Roles(...DEVICE_OPERATOR_ROLES)
  @RateLimit(20, 60)
  @ApiOperation({
    summary: "Agent devices: push a 'check in now' (Firebase Cloud Messaging)",
  })
  async ping(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.ping(id, user);
    return res.status(result.status).json(result);
  }
}
