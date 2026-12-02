import { Global, Module } from "@nestjs/common";
import { AmapiService } from "./amapi.service";
import { PlayIntegrityService } from "./play-integrity.service";
import { PushService } from "./push.service";

/** Google API clients. Global — inject AmapiService / PlayIntegrityService / PushService anywhere. */
@Global()
@Module({
  providers: [AmapiService, PlayIntegrityService, PushService],
  exports: [AmapiService, PlayIntegrityService, PushService],
})
export class GoogleModule {}
