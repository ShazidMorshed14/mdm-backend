import { Global, Module } from "@nestjs/common";
import { ActionLogger } from "@common/utils/actionLogger";
import { Environment } from "@common/utils/env.util";
import { CryptoService } from "@common/utils/crypto.util";
import { DeviceAuthGuard } from "@common/guards/device-auth.guard";

/** Cross-cutting providers available everywhere without importing. */
@Global()
@Module({
  providers: [ActionLogger, Environment, CryptoService, DeviceAuthGuard],
  exports: [ActionLogger, Environment, CryptoService, DeviceAuthGuard],
})
export class GlobalModule {}
