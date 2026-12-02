import { Module } from "@nestjs/common";
import { PoliciesModule } from "@modules/policies/policies.module";
import { SecurityEventsModule } from "@modules/security-events/security-events.module";
import { AgentController } from "./agent.controller";
import { AgentService } from "./agent.service";

@Module({
  imports: [PoliciesModule, SecurityEventsModule],
  controllers: [AgentController],
  providers: [AgentService],
})
export class AgentModule {}
