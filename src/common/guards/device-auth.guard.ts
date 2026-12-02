import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import { PrismaService } from "@/prisma/prisma.service";
import { CryptoService } from "@common/utils/crypto.util";

/**
 * Authenticates the FIELD APP (not a user).
 *
 * The MDM pushes `mdm_device_id` + `mdm_device_secret` to the field app
 * through AMAPI managed configuration. Only that app on that device can read
 * them. The app sends them back on every call:
 *
 *   x-device-id:     <Devices.uid>
 *   x-device-secret: <plain secret>
 *
 * Use together with @PublicRoute() (to skip the user JWT guard):
 *
 *   @PublicRoute()
 *   @UseGuards(DeviceAuthGuard)
 */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const deviceUid = this.header(request, "x-device-id");
    const secret = this.header(request, "x-device-secret");

    if (!deviceUid || !secret) throw this.invalid();

    const device = await this.prisma.devices.findUnique({
      where: { uid: deviceUid },
      select: {
        id: true,
        uid: true,
        orgId: true,
        policyId: true,
        status: true,
        isQuarantined: true,
        label: true,
        assignedTo: true,
        employeeCode: true,
        deviceSecretEnc: true,
      },
    });
    if (!device || device.status === "DELETED") throw this.invalid();

    let stored: string;
    try {
      stored = this.crypto.decrypt(device.deviceSecretEnc);
    } catch {
      throw this.invalid();
    }
    if (!this.crypto.safeEqual(stored, secret)) throw this.invalid();

    const { deviceSecretEnc: _omit, ...identity } = device;
    request.device = identity;
    return true;
  }

  private header(request: Request, name: string): string | null {
    const raw = request.headers[name];
    if (Array.isArray(raw)) return raw[0] ?? null;
    return raw ?? null;
  }

  private invalid() {
    return new UnauthorizedException({
      status: 401,
      message: {
        en: "Invalid device credentials",
        bn: "ডিভাইসের তথ্য সঠিক নয়",
      },
    });
  }
}
