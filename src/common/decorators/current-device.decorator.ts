import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { AuthenticatedDevice } from "@common/interfaces/identity.interface";

/**
 * Extract the device authenticated by DeviceAuthGuard (field-app routes).
 *
 * @example
 * @Get('config')
 * getConfig(@CurrentDevice() device: AuthenticatedDevice) { ... }
 */
export const CurrentDevice = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    return (request.device as AuthenticatedDevice) ?? null;
  },
);
