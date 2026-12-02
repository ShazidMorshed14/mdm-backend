import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";

/**
 * Extract the authenticated user from the request.
 *
 * @example
 * @Get('profile')
 * getProfile(@CurrentUser() user: AuthenticatedUser) { return user; }
 */
export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser;

    if (!user) return null;
    return data ? user[data] : user;
  },
);
