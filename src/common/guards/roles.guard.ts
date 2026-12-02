import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request } from "express";
import { ROLES_KEY } from "@common/decorators/roles.decorator";
import { IS_PUBLIC_KEY } from "@common/decorators/public.decorator";
import { ROLE } from "@common/constants";

/**
 * Global guard — enforces @Roles(). Runs after JwtAuthGuard, so request.user
 * is already attached. SUPER_ADMIN passes every role check.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      targets,
    );
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      targets,
    );
    if (isPublic) {
      this.logger.warn(
        `Route has both @PublicRoute() and @Roles(${requiredRoles.join(",")}) — public wins`,
      );
      return true;
    }

    const user = context.switchToHttp().getRequest<Request>().user;
    if (!user) throw new UnauthorizedException("Authentication required");

    const roleName = user.roleInfo?.name;
    if (!roleName) throw new ForbiddenException("No role assigned to user");
    if (roleName === ROLE.SUPER_ADMIN) return true;

    if (!requiredRoles.includes(roleName)) {
      throw new ForbiddenException(
        `Role '${roleName}' is not authorized. Required: ${requiredRoles.join(", ")}`,
      );
    }
    return true;
  }
}
