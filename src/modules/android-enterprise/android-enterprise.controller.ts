import { Body, Controller, Get, Post, Query, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { SwaggerAuth } from "@common/decorators/swagger-auth.decorator";
import { WebRoute } from "@common/decorators/response-type.decorator";
import { Roles } from "@common/decorators/roles.decorator";
import { PublicRoute } from "@common/decorators/public-route.decorator";
import { CurrentUser } from "@common/decorators/current-user.decorator";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ROLE } from "@common/constants";
import { AndroidEnterpriseService } from "./android-enterprise.service";
import {
  CreateSignupUrlDto,
  CreateWebTokenDto,
  OrgScopedDto,
  SignupCallbackQueryDto,
} from "./dto/android-enterprise.dto";

@ApiTags("Android Enterprise")
@WebRoute()
@Controller("android-enterprise")
export class AndroidEnterpriseController {
  constructor(private readonly service: AndroidEnterpriseService) {}

  @Post("signup-url")
  @SwaggerAuth()
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Step 1 — get the Google signup URL to bind this org" })
  async signupUrl(
    @Body() dto: CreateSignupUrlDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.createSignupUrl(dto, user);
    return res.status(result.status).json(result);
  }

  /** Google redirects the admin's browser here after signup. */
  @PublicRoute({ rateLimit: { max: 20, windowSeconds: 60 } })
  @Get("callback")
  @ApiOperation({ summary: "Step 2 — Google signup callback (browser redirect)" })
  async callback(@Query() query: SignupCallbackQueryDto, @Res() res: Response) {
    const redirectTo = await this.service.completeSignup(query.state, query.enterpriseToken);
    return res.redirect(302, redirectTo);
  }

  @Get("status")
  @SwaggerAuth()
  @ApiOperation({ summary: "Binding status of the current org" })
  async status(
    @Query() query: OrgScopedDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.getStatus(query, user);
    return res.status(result.status).json(result);
  }

  @Post("configure-notifications")
  @SwaggerAuth()
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Point the enterprise's notifications at our Pub/Sub topic" })
  async configureNotifications(
    @Body() dto: OrgScopedDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.configureNotifications(dto, user);
    return res.status(result.status).json(result);
  }

  @Post("web-token")
  @SwaggerAuth()
  @Roles(ROLE.ORG_ADMIN)
  @ApiOperation({ summary: "Token for embedding the managed Google Play iframe" })
  async webToken(
    @Body() dto: CreateWebTokenDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.service.createWebToken(dto, user);
    return res.status(result.status).json(result);
  }
}
