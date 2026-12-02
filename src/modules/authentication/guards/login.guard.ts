import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from "@nestjs/common";
import { Response } from "express";
import * as argon from "argon2";
import { PrismaService } from "@/prisma/prisma.service";
import { RequestWithAttachments } from "@common/interfaces/request.attach.interface";
import { forbidden, unauthorized } from "@common/utils/response";
import { toWebLoginUser, WEB_USER_LOGIN_SELECT } from "../login-user.util";

const MAX_LOGIN_ATTEMPTS = 10;

/**
 * Verifies credentials BEFORE the controller runs. On success the resolved
 * user is attached to `req.attachments.user`; on failure the response is
 * written here and the request stops.
 */
@Injectable()
export class LoginGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAttachments>();
    const response = context.switchToHttp().getResponse<Response>();
    const identifier = String(request.body?.identifier ?? "").trim().toLowerCase();
    const password = String(request.body?.password ?? "");

    if (!identifier || !password) {
      return this.reject(response, unauthorized("Invalid credentials"));
    }

    const user = await this.prisma.users.findFirst({
      where: { OR: [{ email: identifier }, { phone: identifier }] },
      select: WEB_USER_LOGIN_SELECT,
    });
    if (!user) return this.reject(response, unauthorized("Invalid credentials"));

    if (user.status !== "ACTIVE") {
      return this.reject(response, forbidden(`Account is ${user.status.toLowerCase()}`));
    }
    if (user.orgInfo && user.orgInfo.status !== "ACTIVE") {
      return this.reject(response, forbidden("Organization is inactive"));
    }
    if (user.loginAttempts >= MAX_LOGIN_ATTEMPTS) {
      return this.reject(
        response,
        forbidden("Account locked after too many failed attempts — contact your administrator"),
      );
    }

    const valid = await argon.verify(user.password, password).catch(() => false);
    if (!valid) {
      await this.prisma.users.update({
        where: { id: user.id },
        data: { loginAttempts: { increment: 1 } },
      });
      return this.reject(response, unauthorized("Invalid credentials"));
    }

    if (user.loginAttempts > 0) {
      await this.prisma.users.update({
        where: { id: user.id },
        data: { loginAttempts: 0 },
      });
    }

    request.attachments = { ...(request.attachments ?? {}), user: toWebLoginUser(user) };
    return true;
  }

  private reject(response: Response, body: { status: number; message: any }) {
    response.status(body.status ?? HttpStatus.UNAUTHORIZED).json(body);
    return false;
  }
}
