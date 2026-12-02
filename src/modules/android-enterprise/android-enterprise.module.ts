import { Module } from "@nestjs/common";
import { AndroidEnterpriseController } from "./android-enterprise.controller";
import { AndroidEnterpriseService } from "./android-enterprise.service";

@Module({
  controllers: [AndroidEnterpriseController],
  providers: [AndroidEnterpriseService],
  exports: [AndroidEnterpriseService],
})
export class AndroidEnterpriseModule {}
