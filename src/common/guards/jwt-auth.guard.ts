import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request, Response } from "express";
import * as jwt from "jsonwebtoken";
import { AuthenticationService } from "@modules/authentication/authentication.service";
import { IS_PUBLIC_KEY } from "@common/decorators/public.decorator";
import {
  PUBLIC_ROUTE_OPTIONS_KEY,
  PublicRouteOptions,
} from "@common/decorators/public-route.decorator";
import { JwtPayload } from "@common/interfaces/identity.interface";

const SESSION_EXPIRED = "Session expired, please login again";

/**
 * Global guard — every route requires a session unless @PublicRoute()/@Public().
 *
 * Three-header flow (same as the ECRM backend):
 *   Authorization:    Bearer <accessId>
 *   x-refresh-token:  <refreshId>
 *   x-validate-token: <uid>
 *
 * The server rebuilds the Redis key `{prefix}:{uid}:{id}`, reads the JWT
 * stored there and verifies it. When the access JWT has expired it is
 * auto-rotated via the refresh JWT and the new accessId is returned in the
 * `authorization` response header.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthenticationService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== "http") return true;

    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();

    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      targets,
    );

    if (isPublic) {
      const options = this.reflector.getAllAndOverride<PublicRouteOptions>(
        PUBLIC_ROUTE_OPTIONS_KEY,
        targets,
      );
      if (options?.optionalAuth) {
        try {
          await this.authenticate(request, response);
        } catch {
          // optional — continue unauthenticated
        }
      }
      return true;
    }

    await this.authenticate(request, response);
    return true;
  }

  private async authenticate(request: Request, response: Response) {
    const accessId = this.extractBearer(request);
    const refreshId = this.header(request, "x-refresh-token");
    const uid = this.header(request, "x-validate-token");

    if (!accessId || !uid) throw this.sessionExpired();

    const accessJwt = await this.auth.lookupAccessJwt(uid, accessId);
    if (accessJwt) {
      try {
        const payload = this.auth.verifyAccessToken(accessJwt);
        if (payload.uid !== uid) throw this.sessionExpired();
        request.user = this.auth.payloadToUser(payload);
        return;
      } catch (err) {
        if (!this.isTokenExpired(err)) throw this.sessionExpired();
        // fall through to refresh
      }
    }

    if (!refreshId) throw this.sessionExpired();

    const refreshJwt = await this.auth.lookupRefreshJwt(uid, refreshId);
    if (!refreshJwt) throw this.sessionExpired();

    let refreshPayload: JwtPayload;
    try {
      refreshPayload = this.auth.verifyRefreshToken(refreshJwt);
    } catch {
      throw this.sessionExpired();
    }
    if (refreshPayload.uid !== uid) throw this.sessionExpired();

    const user = this.auth.payloadToUser(refreshPayload);
    const rotated = await this.auth.rotateAccessToken(
      uid,
      accessId,
      this.auth.userToPayload(user),
    );

    response.setHeader("Access-Control-Expose-Headers", "authorization");
    response.setHeader("authorization", rotated.accessId);
    request.user = user;
  }

  private extractBearer(request: Request): string | null {
    const authHeader = request.headers.authorization;
    if (!authHeader) return null;
    const [scheme, value] = authHeader.split(" ");
    if (scheme && value && scheme.toLowerCase() === "bearer") return value;
    return authHeader.trim() || null;
  }

  private header(request: Request, name: string): string | null {
    const raw = request.headers[name];
    if (Array.isArray(raw)) return raw[0] ?? null;
    return raw ?? null;
  }

  private isTokenExpired(err: unknown): boolean {
    if (err instanceof jwt.TokenExpiredError) return true;
    return (
      err instanceof UnauthorizedException && err.message === "Token expired"
    );
  }

  private sessionExpired() {
    return new UnauthorizedException({ status: 401, message: SESSION_EXPIRED });
  }
}
