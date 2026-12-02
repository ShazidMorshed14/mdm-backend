import { Module } from "@nestjs/common";
import { DevicesModule } from "@modules/devices/devices.module";
import { SecurityEventsController } from "./security-events.controller";
import { SecurityEventsService } from "./security-events.service";

@Module({
  imports: [DevicesModule],
  controllers: [SecurityEventsController],
  providers: [SecurityEventsService],
  exports: [SecurityEventsService],
})
export class SecurityEventsModule {}
