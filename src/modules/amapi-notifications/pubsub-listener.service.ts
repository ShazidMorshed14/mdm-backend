import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Message, PubSub, Subscription } from "@google-cloud/pubsub";
import * as path from "path";
import { Environment } from "@common/utils/env.util";
import { AmapiNotificationsService } from "./amapi-notifications.service";

/**
 * Streaming-pull subscriber. Works behind NAT / on localhost — no public
 * HTTPS endpoint needed. Enable with PUBSUB_ENABLED=true.
 *
 * Messages are acked after processing; a crash before ack means Pub/Sub
 * redelivers and the messageId de-duplication makes that safe.
 */
@Injectable()
export class PubsubListenerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PubsubListenerService.name);
  private subscription: Subscription | null = null;

  constructor(
    private readonly env: Environment,
    private readonly notifications: AmapiNotificationsService,
  ) {}

  onModuleInit() {
    // CLI / one-off scripts set this to avoid opening a stream.
    if (!this.env.PUBSUB_ENABLED || process.env.DISABLE_PUBSUB_LISTENER === "true") {
      this.logger.log("Pub/Sub listener disabled (PUBSUB_ENABLED != true)");
      return;
    }
    try {
      const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
      const pubsub = new PubSub({
        projectId: this.env.GCP_PROJECT_ID,
        ...(keyFile ? { keyFilename: path.resolve(keyFile) } : {}),
      });
      this.subscription = pubsub.subscription(this.env.PUBSUB_SUBSCRIPTION, {
        flowControl: { maxMessages: 10 },
      });
      this.subscription.on("message", (message: Message) => void this.onMessage(message));
      this.subscription.on("error", (error) =>
        this.logger.error(`Pub/Sub subscription error: ${error.message}`),
      );
      this.logger.log(`Listening on Pub/Sub subscription "${this.env.PUBSUB_SUBSCRIPTION}"`);
    } catch (error) {
      this.logger.error(`Could not start Pub/Sub listener: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy() {
    await this.subscription?.close().catch(() => undefined);
  }

  private async onMessage(message: Message) {
    const type = message.attributes?.notificationType ?? "UNKNOWN";
    try {
      await this.notifications.handle(message.id, type, message.data?.toString("utf8") ?? "");
      message.ack();
    } catch (error) {
      this.logger.error(`Pub/Sub message ${message.id} failed: ${(error as Error).message}`);
      message.nack();
    }
  }
}
