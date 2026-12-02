import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { NestExpressApplication } from "@nestjs/platform-express";
import morgan from "morgan";
import { join } from "path";
import { AppModule } from "./app.module";
import { setupBigIntSerialization } from "./common/interceptors/bigint-serialization.interceptor";
import { PrismaExceptionFilter } from "./common/filters/prisma-exception.filter";
import { ValidationExceptionFilter } from "./common/filters/validation-exception.filter";

setupBigIntSerialization();

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  const port = Number(config.get("PORT", 3340));
  const isDev = config.get<string>("NODE_ENV", "development") === "development";

  // Real client IP behind nginx / load balancer.
  app.set("trust proxy", 1);
  app.setGlobalPrefix("api/v1");

  // ./public/* → /downloads/* (agent APK for QR provisioning, app APKs for agent installs).
  // The folder is gitignored — put release files there on the server.
  app.useStaticAssets(join(process.cwd(), "public"), { prefix: "/downloads/", index: false });

  const panelOrigin = config.get<string>("PANEL_BASE_URL");
  app.enableCors({
    origin: isDev || !panelOrigin ? true : panelOrigin.split(","),
    exposedHeaders: ["authorization"],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new PrismaExceptionFilter(), new ValidationExceptionFilter());

  if (isDev) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("MANUSH-MDM-BACKEND API")
      .setDescription(
        "Android MDM control server.\n\n" +
          "**Admin routes** need three headers (Authorize dialog): `access-token` (Bearer accessToken), " +
          "`refresh-token` (x-refresh-token), `validate-token` (x-validate-token) — all returned by POST /auth/login.\n\n" +
          "**Field-app routes** (`/mobile/device/*`) need `x-device-id` + `x-device-secret` " +
          "(delivered to the app via managed configuration).",
      )
      .setVersion("1.0")
      .addBearerAuth({ type: "http", scheme: "bearer", bearerFormat: "opaque" }, "access-token")
      .addApiKey({ type: "apiKey", in: "header", name: "x-refresh-token" }, "refresh-token")
      .addApiKey({ type: "apiKey", in: "header", name: "x-validate-token" }, "validate-token")
      .addApiKey({ type: "apiKey", in: "header", name: "x-device-id" }, "device-id")
      .addApiKey({ type: "apiKey", in: "header", name: "x-device-secret" }, "device-secret")
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, document, {
      swaggerOptions: { persistAuthorization: true },
    });

    app.use(morgan(":date[iso] :method :url :status :response-time ms"));
  }

  await app.listen(port, "0.0.0.0");
  console.log(`MDM backend running on http://0.0.0.0:${port}/api/v1`);
  if (isDev) console.log(`Swagger docs: http://localhost:${port}/api/docs`);
}

bootstrap();
