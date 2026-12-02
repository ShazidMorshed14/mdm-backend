import { Module } from "@nestjs/common";
import { PoliciesController } from "./policies.controller";
import { PoliciesService } from "./policies.service";
import { PolicySyncService } from "./policy-sync.service";

@Module({
  controllers: [PoliciesController],
  providers: [PoliciesService, PolicySyncService],
  exports: [PoliciesService, PolicySyncService],
})
export class PoliciesModule {}
