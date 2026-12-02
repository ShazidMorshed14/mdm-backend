import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { SwaggerAuth } from "@common/decorators/swagger-auth.decorator";
import { CurrentUser } from "@common/decorators/current-user.decorator";
import { PublicRoute } from "@common/decorators/public-route.decorator";
import { RateLimit } from "@common/decorators/rate-limit.decorator";
import { WebRoute } from "@common/decorators/response-type.decorator";
import { ResponseMessage } from "@common/decorators/response-message.decorator";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { RequestWithAttachments } from "@common/interfaces/request.attach.interface";
import { AuthenticationService } from "./authentication.service";
import {
  ChangePasswordDto,
  LoginDto,
  RefreshTokenDto,
} from "./dto/authentication.dto";
import { LoginGuard } from "./guards/login.guard";

@ApiTags("Authentication")
@WebRoute()
@Controller("auth")
export class AuthenticationController {
  constructor(private readonly service: AuthenticationService) {}

  @PublicRoute({ rateLimit: { max: 10, windowSeconds: 60 } })
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Login successful")
  @ApiOperation({ summary: "Login (admin panel users)" })
  @ApiBody({ type: LoginDto })
  @UseGuards(LoginGuard)
  async login(
    @Body() _dto: LoginDto,
    @Req() req: RequestWithAttachments,
    @Res() res: Response,
  ) {
    const result = await this.service.login(req.attachments?.user);
    return res.status(result.status).json(result);
  }

  @PublicRoute({ rateLimit: { max: 30, windowSeconds: 60 } })
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Exchange a refresh token for a new access token" })
  async refresh(@Body() dto: RefreshTokenDto, @Res() res: Response) {
    const result = await this.service.refresh(dto);
    return res.status(result.status).json(result);
  }

  @Get("me")
  @SwaggerAuth()
  @ApiOperation({ summary: "Current user (fresh from DB)" })
  async me(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const result = await this.service.me(user);
    return res.status(result.status).json(result);
  }

  @Post("logout")
  @SwaggerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Logout current session" })
  async logout(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const result = await this.service.logout(user);
    return res.status(result.status).json(result);
  }

  @Patch("change-password")
  @SwaggerAuth()
  @RateLimit(5, 60)
  @ApiOperation({ summary: "Change own password (logs out the session)" })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Res() res: Response,
  ) {
    const result = await this.service.changePassword(user, dto);
    return res.status(result.status).json(result);
  }
}
