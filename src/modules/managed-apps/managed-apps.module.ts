import { Module } from "@nestjs/common";
import { PoliciesModule } from "@modules/policies/policies.module";
import { ManagedAppsController } from "./managed-apps.controller";
import { ManagedAppsService } from "./managed-apps.service";

@Module({
  imports: [PoliciesModule],
  controllers: [ManagedAppsController],
  providers: [ManagedAppsService],
  exports: [ManagedAppsService],
})
export class ManagedAppsModule {}
