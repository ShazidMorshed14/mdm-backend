import { Module } from "@nestjs/common";
import { DevicesModule } from "@modules/devices/devices.module";
import { EnrollmentModule } from "@modules/enrollment/enrollment.module";
import { SecurityEventsModule } from "@modules/security-events/security-events.module";
import { AmapiNotificationsController } from "./amapi-notifications.controller";
import { AmapiNotificationsService } from "./amapi-notifications.service";
import { PubsubListenerService } from "./pubsub-listener.service";

@Module({
  imports: [DevicesModule, EnrollmentModule, SecurityEventsModule],
  controllers: [AmapiNotificationsController],
  providers: [AmapiNotificationsService, PubsubListenerService],
  exports: [AmapiNotificationsService],
})
export class AmapiNotificationsModule {}
