import { Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as jwt from "jsonwebtoken";
import { SignOptions } from "jsonwebtoken";
import * as argon from "argon2";
import { randomUUID } from "crypto";
import { PrismaService } from "@/prisma/prisma.service";
import { RedisService } from "@/redis/redis.service";
import { ActionLogger } from "@common/utils/actionLogger";
import {
  AuthenticatedUser,
  JwtPayload,
  toAuthenticatedUser,
} from "@common/interfaces/identity.interface";
import {
  badRequest,
  notFound,
  serverError,
  success,
  unauthorized,
} from "@common/utils/response";
import { ChangePasswordDto, RefreshTokenDto } from "./dto/authentication.dto";
import { toWebLoginUser, WEB_USER_LOGIN_SELECT } from "./login-user.util";

@Injectable()
export class AuthenticationService {
  private readonly logger = new Logger(AuthenticationService.name);
  private readonly jwtSecret: string;
  private readonly refreshSecret: string;
  private readonly accessExpiresIn: SignOptions["expiresIn"];
  private readonly refreshExpiresIn: SignOptions["expiresIn"];

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    private readonly actionLogger: ActionLogger,
  ) {
    this.jwtSecret = this.config.getOrThrow<string>("JWT_SECRET");
    this.refreshSecret = this.config.getOrThrow<string>("JWT_REFRESH_SECRET");
    this.accessExpiresIn = this.config.get<string>(
      "JWT_EXPIRES_IN",
      "1h",
    ) as SignOptions["expiresIn"];
    this.refreshExpiresIn = this.config.get<string>(
      "JWT_REFRESH_EXPIRES_IN",
      "7d",
    ) as SignOptions["expiresIn"];
  }

  // ─── Auth flow ──────────────────────────────────────────

  async login(user: AuthenticatedUser) {
    try {
      const session = await this.issueSession(user.uid, this.userToPayload(user));

      await this.prisma.users.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      await this.actionLogger.logAction(
        {
          referenceType: "AUTH_MANAGEMENT",
          action: "LOGIN",
          context: "AuthenticationService.login",
          description: `${user.name ?? user.email} logged in`,
        },
        user,
      );

      return success("Login successful", {
        user,
        validateToken: session.validateToken,
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      });
    } catch (error) {
      return serverError("An error occurred during login", error);
    }
  }

  async refresh(dto: RefreshTokenDto) {
    const refreshJwt = await this.lookupRefreshJwt(dto.validateToken, dto.refreshToken);
    if (!refreshJwt) return unauthorized("Session expired, please login again");

    try {
      const payload = this.verifyRefreshToken(refreshJwt);
      if (payload.uid !== dto.validateToken) {
        return unauthorized("Session expired, please login again");
      }
      const rotated = await this.rotateAccessToken(
        dto.validateToken,
        null,
        this.userToPayload(this.payloadToUser(payload)),
      );
      return success("Token refreshed", {
        validateToken: dto.validateToken,
        accessToken: rotated.accessId,
      });
    } catch {
      return unauthorized("Invalid refresh token");
    }
  }

  async logout(user: AuthenticatedUser) {
    try {
      await this.revokeSession(user.uid);
      return success("Logout successful");
    } catch (error) {
      return serverError("An error occurred during logout", error);
    }
  }

  /** Fresh user details from the DB (role / org may have changed since login). */
  async me(user: AuthenticatedUser) {
    const record = await this.prisma.users.findUnique({
      where: { id: user.id },
      select: {
        ...WEB_USER_LOGIN_SELECT,
        orgInfo: {
          select: {
            uid: true,
            status: true,
            name: true,
            amapiEnterpriseName: true,
          },
        },
      },
    });
    if (!record) return notFound("User not found");
    const { password: _p, loginAttempts: _l, ...safe } = record;
    return success("Authenticated", { isAuthenticated: true, user: safe });
  }

  async changePassword(user: AuthenticatedUser, dto: ChangePasswordDto) {
    try {
      const record = await this.prisma.users.findUnique({
        where: { id: user.id },
        select: { password: true },
      });
      if (!record) return notFound("User not found");

      const valid = await argon.verify(record.password, dto.currentPassword);
      if (!valid) return badRequest("Current password is incorrect");
      if (dto.currentPassword === dto.newPassword) {
        return badRequest("New password must be different from the current one");
      }

      await this.prisma.users.update({
        where: { id: user.id },
        data: { password: await argon.hash(dto.newPassword) },
      });
      await this.revokeSession(user.uid);
      await this.actionLogger.logAction(
        {
          referenceId: user.id,
          referenceType: "USER",
          action: "CHANGE_PASSWORD",
          context: "AuthenticationService.changePassword",
        },
        user,
      );
      return success("Password changed — please login again");
    } catch (error) {
      return serverError("Failed to change password", error);
    }
  }

  /** Re-authentication for destructive actions (wipe). */
  async verifyPassword(userId: number, password: string): Promise<boolean> {
    const record = await this.prisma.users.findUnique({
      where: { id: userId },
      select: { password: true },
    });
    if (!record) return false;
    return argon.verify(record.password, password).catch(() => false);
  }

  /** Used by seed / user creation. */
  hashPassword(password: string) {
    return argon.hash(password);
  }

  // ─── Tokens ─────────────────────────────────────────────

  generateTokens(payload: Omit<JwtPayload, "iat" | "exp">) {
    const accessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.accessExpiresIn,
    });
    const refreshToken = jwt.sign(payload, this.refreshSecret, {
      expiresIn: this.refreshExpiresIn,
    });
    return { accessToken, refreshToken };
  }

  verifyAccessToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, this.jwtSecret) as JwtPayload;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new UnauthorizedException("Token expired");
      }
      throw new UnauthorizedException("Invalid token");
    }
  }

  verifyRefreshToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, this.refreshSecret) as JwtPayload;
    } catch {
      throw new UnauthorizedException("Invalid refresh token");
    }
  }

  // ─── Session storage (per-token Redis strings) ─────────
  //
  //   USER-AUTH-TOKEN:{uid}:{accessId}     value=accessJwt   TTL=jwt exp
  //   USER-REFRESH-TOKEN:{uid}:{refreshId} value=refreshJwt  TTL=jwt exp
  //   SESSION-INDEX:user:{uid}             hash { aid, rid }
  //
  // The client receives uid + the two short ids and sends them back as the
  // three auth headers. One live session per user (a new login replaces it).

  private accessKey(uid: string, id: string) {
    return `USER-AUTH-TOKEN:${uid}:${id}`;
  }
  private refreshKey(uid: string, id: string) {
    return `USER-REFRESH-TOKEN:${uid}:${id}`;
  }
  private sessionIndexKey(uid: string) {
    return `SESSION-INDEX:user:${uid}`;
  }
  private uuid8() {
    return randomUUID().replace(/-/g, "").slice(0, 8);
  }

  async issueSession(uid: string, payload: Omit<JwtPayload, "iat" | "exp">) {
    const tokens = this.generateTokens(payload);
    const accessTtl = this.ttlOf(tokens.accessToken);
    const refreshTtl = this.ttlOf(tokens.refreshToken);

    await this.revokeSession(uid);

    const accessId = this.uuid8();
    const refreshId = this.uuid8();
    const pipe = this.redis.client.pipeline();
    pipe.setex(this.accessKey(uid, accessId), Math.max(1, accessTtl), tokens.accessToken);
    pipe.setex(this.refreshKey(uid, refreshId), Math.max(1, refreshTtl), tokens.refreshToken);
    pipe.hset(this.sessionIndexKey(uid), { aid: accessId, rid: refreshId });
    pipe.expire(this.sessionIndexKey(uid), Math.max(1, refreshTtl));
    const results = await pipe.exec();
    const failed = results?.find(([err]) => err);
    if (failed?.[0]) throw failed[0];

    return { validateToken: uid, accessToken: accessId, refreshToken: refreshId };
  }

  lookupAccessJwt(uid: string, accessId: string) {
    return this.redis.get(this.accessKey(uid, accessId));
  }

  lookupRefreshJwt(uid: string, refreshId: string) {
    return this.redis.get(this.refreshKey(uid, refreshId));
  }

  async rotateAccessToken(
    uid: string,
    oldAccessId: string | null,
    payload: Omit<JwtPayload, "iat" | "exp">,
  ) {
    const accessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.accessExpiresIn,
    });
    const newAccessId = this.uuid8();
    await this.redis.set(
      this.accessKey(uid, newAccessId),
      accessToken,
      Math.max(1, this.ttlOf(accessToken)),
    );
    if (oldAccessId && oldAccessId !== newAccessId) {
      await this.redis.del(this.accessKey(uid, oldAccessId));
    }
    await this.redis.client.hset(this.sessionIndexKey(uid), "aid", newAccessId);
    return { accessId: newAccessId };
  }

  /** Delete the user's live session (logout / password change / deactivation). */
  async revokeSession(uid: string) {
    const idxKey = this.sessionIndexKey(uid);
    const idx = await this.redis.client.hgetall(idxKey);
    const keys = [idxKey];
    if (idx?.aid) keys.push(this.accessKey(uid, idx.aid));
    if (idx?.rid) keys.push(this.refreshKey(uid, idx.rid));
    await this.redis.del(...keys);
  }

  private ttlOf(token: string): number {
    const payload = jwt.decode(token) as JwtPayload | null;
    if (!payload?.exp) return 0;
    return Math.max(0, payload.exp - Math.floor(Date.now() / 1000));
  }

  payloadToUser(payload: JwtPayload): AuthenticatedUser {
    return toAuthenticatedUser(payload as unknown as Record<string, unknown>);
  }

  userToPayload(user: AuthenticatedUser): Omit<JwtPayload, "iat" | "exp"> {
    return {
      ...toAuthenticatedUser(user as unknown as Record<string, unknown>),
      sub: String(user.id),
    };
  }

  /** Builds an AuthenticatedUser from a DB row (used after role/org changes). */
  async loadAuthenticatedUser(userId: number): Promise<AuthenticatedUser | null> {
    const record = await this.prisma.users.findUnique({
      where: { id: userId },
      select: WEB_USER_LOGIN_SELECT,
    });
    return record ? toWebLoginUser(record) : null;
  }
}
