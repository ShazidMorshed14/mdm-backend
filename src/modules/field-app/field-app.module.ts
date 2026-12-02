import { Module } from "@nestjs/common";
import { SecurityEventsModule } from "@modules/security-events/security-events.module";
import { FieldAppController } from "./field-app.controller";
import { FieldAppService } from "./field-app.service";

@Module({
  imports: [SecurityEventsModule],
  controllers: [FieldAppController],
  providers: [FieldAppService],
})
export class FieldAppModule {}
