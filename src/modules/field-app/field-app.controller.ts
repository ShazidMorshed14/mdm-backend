import { Body, Controller, Get, HttpCode, HttpStatus, Post, Res, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { PublicRoute } from "@common/decorators/public-route.decorator";
import { AppRoute } from "@common/decorators/response-type.decorator";
import { SwaggerDeviceAuth } from "@common/decorators/swagger-auth.decorator";
import { CurrentDevice } from "@common/decorators/current-device.decorator";
import { RateLimit } from "@common/decorators/rate-limit.decorator";
import { DeviceAuthGuard } from "@common/guards/device-auth.guard";
import { AuthenticatedDevice } from "@common/interfaces/identity.interface";
import { FieldAppService } from "./field-app.service";
import { ReportSecurityEventDto, SubmitLocationsDto, VerifyIntegrityDto } from "./dto/field-app.dto";

/**
 * Called by the FIELD FORCE APP, not by admins.
 * Auth: x-device-id + x-device-secret (delivered via managed configuration).
 */
@ApiTags("Field App (mobile)")
@AppRoute()
@PublicRoute()
@UseGuards(DeviceAuthGuard)
@SwaggerDeviceAuth()
@Controller("mobile/device")
export class FieldAppController {
  constructor(private readonly service: FieldAppService) {}

  @Get("config")
  @ApiOperation({ summary: "Device configuration for the app (quarantine flag, min version…)" })
  async config(@CurrentDevice() device: AuthenticatedDevice, @Res() res: Response) {
    const result = await this.service.getConfig(device);
    return res.status(result.status).json(result);
  }

  @Post("locations")
  @HttpCode(HttpStatus.OK)
  @RateLimit(120, 60)
  @ApiOperation({ summary: "Upload a batch of location points (max 500)" })
  async locations(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: SubmitLocationsDto,
    @Res() res: Response,
  ) {
    const result = await this.service.submitLocations(device, dto);
    return res.status(result.status).json(result);
  }

  @Post("security-events")
  @HttpCode(HttpStatus.OK)
  @RateLimit(30, 60)
  @ApiOperation({ summary: "Report MOCK_LOCATION / DEV_OPTIONS_ENABLED / APP_TAMPERED" })
  async securityEvent(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: ReportSecurityEventDto,
    @Res() res: Response,
  ) {
    const result = await this.service.reportEvent(device, dto);
    return res.status(result.status).json(result);
  }

  @Post("integrity/nonce")
  @HttpCode(HttpStatus.OK)
  @RateLimit(20, 60)
  @ApiOperation({ summary: "Get a one-time nonce for Play Integrity" })
  async nonce(@CurrentDevice() device: AuthenticatedDevice, @Res() res: Response) {
    const result = await this.service.createIntegrityNonce(device);
    return res.status(result.status).json(result);
  }

  @Post("integrity/verify")
  @HttpCode(HttpStatus.OK)
  @RateLimit(20, 60)
  @ApiOperation({ summary: "Verify a Play Integrity token" })
  async verify(
    @CurrentDevice() device: AuthenticatedDevice,
    @Body() dto: VerifyIntegrityDto,
    @Res() res: Response,
  ) {
    const result = await this.service.verifyIntegrity(device, dto);
    return res.status(result.status).json(result);
  }
}
