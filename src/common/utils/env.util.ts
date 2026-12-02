import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/** Typed accessors for environment configuration. */
@Injectable()
export class Environment {
  constructor(private env: ConfigService) {}

  isDevelopment() {
    return this.env.get("TARGET_ENV") === "development";
  }

  isProduction() {
    return this.env.get("TARGET_ENV") === "production";
  }

  get PUBLIC_API_BASE_URL(): string {
    return (this.env.get<string>("PUBLIC_API_BASE_URL") ?? "").replace(/\/$/, "");
  }

  get PANEL_BASE_URL(): string {
    return (this.env.get<string>("PANEL_BASE_URL") ?? "").replace(/\/$/, "");
  }

  get GCP_PROJECT_ID(): string {
    return this.env.getOrThrow<string>("GCP_PROJECT_ID");
  }

  get PUBSUB_ENABLED(): boolean {
    return this.env.get("PUBSUB_ENABLED") === "true";
  }

  get PUBSUB_TOPIC(): string {
    return this.env.get<string>("PUBSUB_TOPIC") ?? "mdm-events";
  }

  get PUBSUB_SUBSCRIPTION(): string {
    return this.env.get<string>("PUBSUB_SUBSCRIPTION") ?? "mdm-events-sub";
  }

  /** Fully-qualified topic name Google publishes to. */
  get PUBSUB_TOPIC_NAME(): string {
    return `projects/${this.GCP_PROJECT_ID}/topics/${this.PUBSUB_TOPIC}`;
  }

  get ENROLLMENT_TOKEN_DEFAULT_DAYS(): number {
    return Number(this.env.get("ENROLLMENT_TOKEN_DEFAULT_DAYS") ?? 30);
  }

  get FIELD_APP_PACKAGE_NAME(): string {
    return this.env.get<string>("FIELD_APP_PACKAGE_NAME") ?? "";
  }

  get FIELD_APP_API_BASE_URL(): string {
    return this.env.get<string>("FIELD_APP_API_BASE_URL") ?? "";
  }

  get DEVICE_SECRET_ENCRYPTION_KEY(): string {
    return this.env.getOrThrow<string>("DEVICE_SECRET_ENCRYPTION_KEY");
  }

  get PLAY_INTEGRITY_ENABLED(): boolean {
    return this.env.get("PLAY_INTEGRITY_ENABLED") === "true";
  }

  get PLAY_INTEGRITY_MAX_TOKEN_AGE_MS(): number {
    return Number(this.env.get("PLAY_INTEGRITY_MAX_TOKEN_AGE_MS") ?? 300000);
  }

  get SECURITY_MAX_SPEED_KMH(): number {
    return Number(this.env.get("SECURITY_MAX_SPEED_KMH") ?? 150);
  }

  get SECURITY_QUARANTINE_THRESHOLD_24H(): number {
    return Number(this.env.get("SECURITY_QUARANTINE_THRESHOLD_24H") ?? 3);
  }

  get SECURITY_AUTO_QUARANTINE_ON_INTEGRITY_FAIL(): boolean {
    return this.env.get("SECURITY_AUTO_QUARANTINE_ON_INTEGRITY_FAIL") !== "false";
  }

  get SECURITY_LOCK_ON_QUARANTINE(): boolean {
    return this.env.get("SECURITY_LOCK_ON_QUARANTINE") === "true";
  }

  // ─── Manush Shield agent (own DPC) ──────────────────────

  /** Base URL the agent app calls (phones must reach it — LAN IP or tunnel, never localhost). */
  get AGENT_API_BASE_URL(): string {
    return (this.env.get<string>("AGENT_API_BASE_URL") || this.FIELD_APP_API_BASE_URL).replace(/\/$/, "");
  }

  /** Where the phone downloads the agent APK during QR provisioning. Empty = QR disabled (code-only enrollment). */
  get AGENT_APK_URL(): string {
    return this.env.get<string>("AGENT_APK_URL") ?? "";
  }

  /** base64url SHA-256 of the agent's signing certificate (see manush-mdm-agent-app/README.md). */
  get AGENT_APK_SIGNATURE_CHECKSUM(): string {
    return this.env.get<string>("AGENT_APK_SIGNATURE_CHECKSUM") ?? "";
  }

  get AGENT_ADMIN_COMPONENT(): string {
    return (
      this.env.get<string>("AGENT_ADMIN_COMPONENT") ??
      "com.manush.shield.agent/com.manush.shield.dpc.ShieldAdminReceiver"
    );
  }

  /** How often the agent checks in when push is not available (minutes, min 15 on Android). */
  get AGENT_CHECKIN_MINUTES(): number {
    return Math.max(15, Number(this.env.get("AGENT_CHECKIN_MINUTES") ?? 15));
  }

  /**
   * Development only: don't raise DEV_OPTIONS_ENABLED for agents that report
   * `debugBuild: true` (USB debugging needs developer options). Never enable in production.
   */
  get AGENT_ALLOW_DEBUG_BUILDS(): boolean {
    return this.env.get("AGENT_ALLOW_DEBUG_BUILDS") === "true" && !this.isProduction();
  }

  /** Wake agents with Firebase Cloud Messaging when something changes (default on). */
  get AGENT_PUSH_ENABLED(): boolean {
    return this.env.get("AGENT_PUSH_ENABLED") !== "false";
  }

  /** Firebase project that owns the agent app (google-services.json). Defaults to GCP_PROJECT_ID. */
  get FCM_PROJECT_ID(): string {
    return this.env.get<string>("FCM_PROJECT_ID") || this.GCP_PROJECT_ID;
  }
}
