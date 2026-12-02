import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { androidmanagement_v1, google } from "googleapis";
import * as fs from "fs";
import * as path from "path";
import { Environment } from "@common/utils/env.util";
import { AMAPI_NOTIFICATION_TYPES } from "@common/constants";

export type AmapiPolicy = androidmanagement_v1.Schema$Policy;
export type AmapiDevice = androidmanagement_v1.Schema$Device;
export type AmapiCommand = androidmanagement_v1.Schema$Command;
export type AmapiOperation = androidmanagement_v1.Schema$Operation;
export type AmapiEnrollmentToken = androidmanagement_v1.Schema$EnrollmentToken;

/**
 * Thin wrapper around Google's Android Management API.
 *
 * Every Google call in the codebase goes through this class — controllers
 * and other modules never import `googleapis` directly. That keeps the
 * provider swappable (a future custom-DPC `AgentProvider` can implement the
 * same operations).
 *
 * Auth: service-account key at GOOGLE_APPLICATION_CREDENTIALS.
 */
@Injectable()
export class AmapiService {
  private readonly logger = new Logger(AmapiService.name);
  private client: androidmanagement_v1.Androidmanagement | null = null;

  constructor(private readonly env: Environment) {}

  /** True when a service-account key file is present. */
  isConfigured(): boolean {
    const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    return !!keyFile && fs.existsSync(path.resolve(keyFile));
  }

  private api(): androidmanagement_v1.Androidmanagement {
    if (this.client) return this.client;
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        "Android Management API is not configured — set GOOGLE_APPLICATION_CREDENTIALS to the service-account key file",
      );
    }
    const auth = new google.auth.GoogleAuth({
      keyFile: path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS!),
      scopes: ["https://www.googleapis.com/auth/androidmanagement"],
    });
    this.client = google.androidmanagement({ version: "v1", auth });
    return this.client;
  }

  // ─── Enterprise binding ───────────────────────────────

  /** Step 1 of enterprise signup — returns { name, url }. Send the admin to `url`. */
  async createSignupUrl(callbackUrl: string, adminEmail?: string) {
    const { data } = await this.api().signupUrls.create({
      projectId: this.env.GCP_PROJECT_ID,
      callbackUrl,
      ...(adminEmail ? { adminEmail } : {}),
    });
    return data;
  }

  /** Step 2 — Google redirected back with `enterpriseToken`; create the enterprise. */
  async createEnterprise(
    signupUrlName: string,
    enterpriseToken: string,
    displayName: string,
  ) {
    const { data } = await this.api().enterprises.create({
      projectId: this.env.GCP_PROJECT_ID,
      signupUrlName,
      enterpriseToken,
      requestBody: {
        enterpriseDisplayName: displayName,
        ...(this.env.PUBSUB_ENABLED
          ? {
              pubsubTopic: this.env.PUBSUB_TOPIC_NAME,
              enabledNotificationTypes: [...AMAPI_NOTIFICATION_TYPES],
            }
          : {}),
      },
    });
    return data;
  }

  async getEnterprise(enterpriseName: string) {
    const { data } = await this.api().enterprises.get({ name: enterpriseName });
    return data;
  }

  /** (Re)point an enterprise's notifications at our Pub/Sub topic. */
  async configureNotifications(enterpriseName: string) {
    const { data } = await this.api().enterprises.patch({
      name: enterpriseName,
      updateMask: "pubsubTopic,enabledNotificationTypes",
      requestBody: {
        pubsubTopic: this.env.PUBSUB_TOPIC_NAME,
        enabledNotificationTypes: [...AMAPI_NOTIFICATION_TYPES],
      },
    });
    return data;
  }

  /** Web token for embedding the managed Google Play iframe in the admin panel. */
  async createWebToken(enterpriseName: string, parentFrameUrl: string) {
    const { data } = await this.api().enterprises.webTokens.create({
      parent: enterpriseName,
      requestBody: {
        parentFrameUrl,
        enabledFeatures: [
          "PLAY_SEARCH",
          "PRIVATE_APPS",
          "WEB_APPS",
          "STORE_BUILDER",
          "MANAGED_CONFIGURATIONS",
        ],
      },
    });
    return data;
  }

  // ─── Policies ─────────────────────────────────────────

  /** Create-or-replace. Google returns the policy with its new `version`. */
  async patchPolicy(policyName: string, policy: AmapiPolicy) {
    const { data } = await this.api().enterprises.policies.patch({
      name: policyName,
      requestBody: policy,
    });
    return data;
  }

  async deletePolicy(policyName: string) {
    await this.api().enterprises.policies.delete({ name: policyName });
  }

  // ─── Enrollment ───────────────────────────────────────

  async createEnrollmentToken(
    enterpriseName: string,
    params: {
      policyName: string;
      durationSeconds: number;
      additionalData: string;
    },
  ): Promise<AmapiEnrollmentToken> {
    const { data } = await this.api().enterprises.enrollmentTokens.create({
      parent: enterpriseName,
      requestBody: {
        policyName: params.policyName,
        duration: `${params.durationSeconds}s`,
        additionalData: params.additionalData,
        oneTimeOnly: true,
        // company-owned, fully managed — no personal profile
        allowPersonalUsage: "PERSONAL_USAGE_DISALLOWED",
      },
    });
    return data;
  }

  async deleteEnrollmentToken(tokenName: string) {
    await this.api().enterprises.enrollmentTokens.delete({ name: tokenName });
  }

  // ─── Devices ──────────────────────────────────────────

  async getDevice(deviceName: string): Promise<AmapiDevice> {
    const { data } = await this.api().enterprises.devices.get({
      name: deviceName,
    });
    return data;
  }

  async listDevices(enterpriseName: string, pageToken?: string) {
    const { data } = await this.api().enterprises.devices.list({
      parent: enterpriseName,
      pageSize: 100,
      pageToken,
    });
    return data;
  }

  async patchDevice(
    deviceName: string,
    updateMask: string,
    body: AmapiDevice,
  ): Promise<AmapiDevice> {
    const { data } = await this.api().enterprises.devices.patch({
      name: deviceName,
      updateMask,
      requestBody: body,
    });
    return data;
  }

  async issueCommand(
    deviceName: string,
    command: AmapiCommand,
  ): Promise<AmapiOperation> {
    const { data } = await this.api().enterprises.devices.issueCommand({
      name: deviceName,
      requestBody: command,
    });
    return data;
  }

  async getOperation(operationName: string): Promise<AmapiOperation> {
    const { data } = await this.api().enterprises.devices.operations.get({
      name: operationName,
    });
    return data;
  }

  /**
   * Deletes the device from the enterprise. For a FULLY MANAGED device this
   * FACTORY RESETS it. Irreversible.
   */
  async deleteDevice(deviceName: string, wipeReasonMessage?: string) {
    await this.api().enterprises.devices.delete({
      name: deviceName,
      ...(wipeReasonMessage ? { wipeReasonMessage } : {}),
    });
    this.logger.warn(`Device deleted (wiped): ${deviceName}`);
  }
}
