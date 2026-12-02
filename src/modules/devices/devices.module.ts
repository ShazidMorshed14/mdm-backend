import { Module } from "@nestjs/common";
import { PoliciesModule } from "@modules/policies/policies.module";
import { DevicesController } from "./devices.controller";
import { DevicesService } from "./devices.service";
import { DeviceCommandsService } from "./device-commands.service";
import { DeviceStateService } from "./device-state.service";

@Module({
  imports: [PoliciesModule],
  controllers: [DevicesController],
  providers: [DevicesService, DeviceCommandsService, DeviceStateService],
  exports: [DevicesService, DeviceCommandsService, DeviceStateService],
})
export class DevicesModule {}
