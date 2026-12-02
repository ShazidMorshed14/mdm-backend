import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "@/prisma/prisma.service";
import { RedisService } from "@/redis/redis.service";
import { AmapiService } from "@modules/google/amapi.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { ActionLogger } from "@common/utils/actionLogger";
import { CryptoService } from "@common/utils/crypto.util";
import { Environment } from "@common/utils/env.util";
import {
  badRequest,
  conflict,
  errorToMessage,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { requireOrgId } from "@common/utils/tenant.util";
import { REDIS_KEYS, REDIS_ONE_HOUR } from "@common/constants";
import {
  CreateSignupUrlDto,
  CreateWebTokenDto,
  OrgScopedDto,
} from "./dto/android-enterprise.dto";

/**
 * Binds an organization to a Google "enterprise" (managed Google Play account).
 *
 *  1. POST android-enterprise/signup-url → we ask Google for a signup URL and
 *     remember (state → orgId, signupUrlName) in Redis for 1 hour.
 *  2. The admin opens the URL, signs in with a Google account and completes
 *     the managed Google Play signup.
 *  3. Google redirects the browser to GET android-enterprise/callback
 *     ?state=..&enterpriseToken=.. → we call enterprises.create and store the
 *     enterprise name on the org, then redirect back to the admin panel.
 */
@Injectable()
export class AndroidEnterpriseService {
  private readonly logger = new Logger(AndroidEnterpriseService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly amapi: AmapiService,
    private readonly env: Environment,
    private readonly crypto: CryptoService,
    private readonly actionLogger: ActionLogger,
  ) {}

  async createSignupUrl(dto: CreateSignupUrlDto, issuer: AuthenticatedUser) {
    try {
      const orgId = requireOrgId(issuer, dto.orgId);
      const org = await this.prisma.organizations.findUnique({ where: { id: orgId } });
      if (!org) return notFound("Organization not found");
      if (org.amapiEnterpriseName) {
        return conflict(`Organization is already bound to ${org.amapiEnterpriseName}`);
      }

      // Google rejects non-HTTPS signup callbacks (INSECURE_CALLBACK_URL), localhost included
      if (!this.env.PUBLIC_API_BASE_URL?.startsWith("https://")) {
        return badRequest(
          `PUBLIC_API_BASE_URL must be an https:// address — Google refuses "${this.env.PUBLIC_API_BASE_URL}" as the signup callback. ` +
            "In development run an HTTPS tunnel to port 3340 (e.g. `cloudflared tunnel --url http://localhost:3340`), " +
            "put its URL in PUBLIC_API_BASE_URL and restart the backend.",
        );
      }

      const state = this.crypto.randomToken(24);
      const callbackUrl = `${this.env.PUBLIC_API_BASE_URL}/api/v1/android-enterprise/callback?state=${state}`;
      const signup = await this.amapi.createSignupUrl(callbackUrl, dto.adminEmail);

      await this.redis.setJson(
        REDIS_KEYS.enterpriseSignupState(state),
        {
          orgId,
          signupUrlName: signup.name,
          displayName: dto.enterpriseDisplayName ?? org.name,
          userId: issuer.id,
        },
        REDIS_ONE_HOUR,
      );
      await this.prisma.organizations.update({
        where: { id: orgId },
        data: { amapiSignupUrlName: signup.name },
      });

      return success("Open this URL to connect Android Enterprise", {
        url: signup.url,
        expiresInSeconds: REDIS_ONE_HOUR,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Failed to create signup URL: ${errorToMessage(error)}`, error);
    }
  }

  /** Returns the URL the browser should be redirected to. Never throws. */
  async completeSignup(state: string, enterpriseToken?: string): Promise<string> {
    const panel = `${this.env.PANEL_BASE_URL}/settings/android-enterprise`;
    if (!enterpriseToken) return `${panel}?status=cancelled`;

    const pending = await this.redis.getJson<{
      orgId: number;
      signupUrlName: string;
      displayName: string;
      userId: number;
    }>(REDIS_KEYS.enterpriseSignupState(state));
    if (!pending) return `${panel}?status=expired`;

    try {
      const enterprise = await this.amapi.createEnterprise(
        pending.signupUrlName,
        enterpriseToken,
        pending.displayName,
      );
      await this.prisma.organizations.update({
        where: { id: pending.orgId },
        data: {
          amapiEnterpriseName: enterprise.name,
          enterpriseDisplayName: enterprise.enterpriseDisplayName,
          enterpriseConnectedAt: new Date(),
          pubsubConfiguredAt: this.env.PUBSUB_ENABLED ? new Date() : null,
        },
      });
      await this.redis.del(REDIS_KEYS.enterpriseSignupState(state));
      await this.actionLogger.logAction(
        {
          referenceId: pending.orgId,
          referenceType: "ORGANIZATION",
          action: "ENTERPRISE_BOUND",
          context: "AndroidEnterpriseService.completeSignup",
          description: `Bound to ${enterprise.name}`,
          orgId: pending.orgId,
        },
        { id: pending.userId, orgId: pending.orgId },
      );
      this.logger.log(`Org #${pending.orgId} bound to ${enterprise.name}`);
      return `${panel}?status=success`;
    } catch (error) {
      this.logger.error(`Enterprise creation failed: ${errorToMessage(error)}`);
      return `${panel}?status=failed&reason=${encodeURIComponent(errorToMessage(error) ?? "unknown")}`;
    }
  }

  async getStatus(dto: OrgScopedDto, issuer: AuthenticatedUser) {
    try {
      const orgId = requireOrgId(issuer, dto.orgId);
      const org = await this.prisma.organizations.findUnique({ where: { id: orgId } });
      if (!org) return notFound("Organization not found");

      let remote: any = null;
      if (org.amapiEnterpriseName && this.amapi.isConfigured()) {
        try {
          remote = await this.amapi.getEnterprise(org.amapiEnterpriseName);
        } catch (error) {
          remote = { error: errorToMessage(error) };
        }
      }
      return success("Android Enterprise status", {
        connected: !!org.amapiEnterpriseName,
        enterpriseName: org.amapiEnterpriseName,
        enterpriseDisplayName: org.enterpriseDisplayName,
        connectedAt: org.enterpriseConnectedAt,
        pubsubConfiguredAt: org.pubsubConfiguredAt,
        googleApiConfigured: this.amapi.isConfigured(),
        pubsubEnabled: this.env.PUBSUB_ENABLED,
        remote,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch enterprise status", error);
    }
  }

  async configureNotifications(dto: OrgScopedDto, issuer: AuthenticatedUser) {
    try {
      const org = await this.boundOrg(requireOrgId(issuer, dto.orgId));
      if (!org) return badRequest("Organization is not bound to Android Enterprise yet");
      const enterprise = await this.amapi.configureNotifications(org.amapiEnterpriseName!);
      await this.prisma.organizations.update({
        where: { id: org.id },
        data: { pubsubConfiguredAt: new Date() },
      });
      return success("Pub/Sub notifications configured", {
        pubsubTopic: enterprise.pubsubTopic,
        enabledNotificationTypes: enterprise.enabledNotificationTypes,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Failed to configure notifications: ${errorToMessage(error)}`, error);
    }
  }

  async createWebToken(dto: CreateWebTokenDto, issuer: AuthenticatedUser) {
    try {
      const org = await this.boundOrg(requireOrgId(issuer, dto.orgId));
      if (!org) return badRequest("Organization is not bound to Android Enterprise yet");
      const token = await this.amapi.createWebToken(org.amapiEnterpriseName!, dto.parentFrameUrl);
      return success("Managed Google Play web token", {
        token: token.value,
        // Load this in the panel with Google's iframe API (gapi.iframes)
        iframeUrl: `https://play.google.com/work/embedded/search?token=${token.value}&mode=SELECT`,
      });
    } catch (error) {
      rethrowHttp(error);
      return serverError(`Failed to create web token: ${errorToMessage(error)}`, error);
    }
  }

  private async boundOrg(orgId: number) {
    const org = await this.prisma.organizations.findUnique({ where: { id: orgId } });
    return org?.amapiEnterpriseName ? org : null;
  }
}
