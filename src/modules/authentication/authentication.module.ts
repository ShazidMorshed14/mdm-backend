import { Global, Module } from "@nestjs/common";
import { AuthenticationService } from "./authentication.service";
import { AuthenticationController } from "./authentication.controller";
import { LoginGuard } from "./guards/login.guard";

@Global()
@Module({
  controllers: [AuthenticationController],
  providers: [AuthenticationService, LoginGuard],
  exports: [AuthenticationService],
})
export class AuthenticationModule {}
