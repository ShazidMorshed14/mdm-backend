import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { PublicRoute } from "@common/decorators/public-route.decorator";
import { AppRoute } from "@common/decorators/response-type.decorator";
import { SwaggerDeviceAuth } from "@common/decorators/swagger-auth.decorator";
import { CurrentDevice } from "@common/decorators/current-device.decorator";
import { RateLimit } from "@common/decorators/rate-limit.decorator";
import { DeviceAuthGuard } from "@common/guards/device-auth.guard";
import { AuthenticatedDevice } from "@common/interfaces/identity.interface";
import { AgentService } from "./agent.service";
import {
  AgentCheckinDto,
  AgentCommandResultDto,
  AgentSecurityEventDto,
  EnrollAgentDto,
} from "./dto/agent.dto";

/**
 * Called by the MANUSH SHIELD AGENT app (provider = AGENT), not by admins.
 * `enroll` is public (enrollment code); everything else uses the device
 * credentials it returns: x-device-id + x-device-secret.
 */
@ApiTags("Agent (Manush Shield device agent)")
@AppRoute()
@PublicRoute()
@Controller("agent")
export class AgentController {
  constructor(private readonly service: AgentService) {}

  @Post("enroll")
  @HttpCode(HttpStatus.OK)
  @RateLimit(10, 60)
  @ApiOperation({ summary: "Exchange an enrollment code for device credentials" })
  async enroll(@Body() dto: EnrollAgentDto, @Res() res: Response) {
    const result = await this.service.enroll(dto);
    return res.status(result.status).json(result);
  }

  @Post("checkin")
  @HttpCode(HttpStatus.OK)
  @UseGuards(DeviceAuthGuard)
  @SwaggerDeviceAuth()
  @RateLimit(60, 60)
  @ApiOperation({ summary: "Report state; returns the desired policy version and pending commands" })
  async checkin(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: AgentCheckinDto,
    @Res() res: Response,
  ) {
    const result = await this.service.checkin(device, dto);
    return res.status(result.status).json(result);
  }

  @Get("policy")
  @UseGuards(DeviceAuthGuard)
  @SwaggerDeviceAuth()
  @ApiOperation({ summary: "Compiled agent policy for this device" })
  async policy(@CurrentDevice() device: AuthenticatedDevice, @Res() res: Response) {
    const result = await this.service.policy(device);
    return res.status(result.status).json(result);
  }

  @Post("commands/:uid/result")
  @HttpCode(HttpStatus.OK)
  @UseGuards(DeviceAuthGuard)
  @SwaggerDeviceAuth()
  @ApiOperation({ summary: "Report the outcome of a command" })
  async commandResult(
    @CurrentDevice() device: AuthenticatedDevice,
    @Param("uid") uid: string,
    @Body() dto: AgentCommandResultDto,
    @Res() res: Response,
  ) {
    const result = await this.service.commandResult(device, uid, dto);
    return res.status(result.status).json(result);
  }

  @Post("security-events")
  @HttpCode(HttpStatus.OK)
  @UseGuards(DeviceAuthGuard)
  @SwaggerDeviceAuth()
  @RateLimit(30, 60)
  @ApiOperation({ summary: "Report a compliance / spoofing signal seen by the agent" })
  async securityEvent(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: AgentSecurityEventDto,
    @Res() res: Response,
  ) {
    const result = await this.service.securityEvent(device, dto);
    return res.status(result.status).json(result);
  }
}
