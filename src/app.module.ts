import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { join } from "path";
import { PrismaModule } from "./prisma/prisma.module";
import { RedisModule } from "./redis/redis.module";
import { GlobalModule } from "./global.module";
import { RateLimitGuard } from "./common/guards/rate-limit.guard";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { RolesGuard } from "./common/guards/roles.guard";

// Google
import { GoogleModule } from "./modules/google/google.module";

// Auth & Users
import { AuthenticationModule } from "./modules/authentication/authentication.module";
import { RolesModule } from "./modules/roles/roles.module";
import { UsersModule } from "./modules/users/users.module";

// Tenancy
import { OrganizationsModule } from "./modules/organizations/organizations.module";
import { AndroidEnterpriseModule } from "./modules/android-enterprise/android-enterprise.module";

// Policies & Apps
import { PoliciesModule } from "./modules/policies/policies.module";
import { ManagedAppsModule } from "./modules/managed-apps/managed-apps.module";

// Devices
import { EnrollmentModule } from "./modules/enrollment/enrollment.module";
import { DevicesModule } from "./modules/devices/devices.module";
import { AmapiNotificationsModule } from "./modules/amapi-notifications/amapi-notifications.module";

// Security / Field app
import { SecurityEventsModule } from "./modules/security-events/security-events.module";
import { FieldAppModule } from "./modules/field-app/field-app.module";

// Manush Shield agent (provider = AGENT)
import { AgentModule } from "./modules/agent/agent.module";

// Observability
import { HealthModule } from "./modules/health/health.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        join(process.cwd(), "configs", `.env.${process.env.NODE_ENV ?? "development"}`),
        join(process.cwd(), "configs", ".env.example"),
      ],
    }),

    // Providers
    PrismaModule,
    RedisModule,
    GlobalModule,
    GoogleModule,

    // Auth & Users
    AuthenticationModule,
    RolesModule,
    UsersModule,

    // Tenancy
    OrganizationsModule,
    AndroidEnterpriseModule,

    // Policies & Apps
    PoliciesModule,
    ManagedAppsModule,

    // Devices
    EnrollmentModule,
    DevicesModule,
    AmapiNotificationsModule,

    // Security / Field app
    SecurityEventsModule,
    FieldAppModule,

    // Manush Shield agent
    AgentModule,

    // Observability
    HealthModule,
  ],
  providers: [
    // Order matters: rate limit → authenticate → authorize
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
