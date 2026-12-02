import { Injectable, Logger } from "@nestjs/common";
import {
  Prisma,
  SecurityAction,
  SecurityEventSeverity,
  SecurityEventSource,
  SecurityEventType,
} from "@prisma/client";
import { PrismaService } from "@/prisma/prisma.service";
import { DevicesService } from "@modules/devices/devices.service";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";
import { Environment } from "@common/utils/env.util";
import { buildPagination } from "@common/utils/pagination";
import { PaginatedResult } from "@common/dto/pagination.dto";
import {
  badRequest,
  errorToMessage,
  notFound,
  rethrowHttp,
  serverError,
  success,
} from "@common/utils/response";
import { assertSameOrg, resolveOrgFilter } from "@common/utils/tenant.util";
import { generateUid } from "@common/utils/uid.util";
import { ONE_DAY } from "@common/constants";
import { GetSecurityEventsQueryDto, ResolveSecurityEventDto } from "./dto/security-events.dto";

export interface RecordEventInput {
  deviceId: number;
  type: SecurityEventType;
  source: SecurityEventSource;
  details?: Record<string, unknown>;
  severity?: SecurityEventSeverity;
}

const DEFAULT_SEVERITY: Record<SecurityEventType, SecurityEventSeverity> = {
  MOCK_LOCATION: "HIGH",
  DEV_OPTIONS_ENABLED: "MEDIUM",
  INTEGRITY_FAILED: "CRITICAL",
  IMPOSSIBLE_SPEED: "MEDIUM",
  DEVICE_COMPROMISED: "CRITICAL",
  APP_TAMPERED: "CRITICAL",
  OTHER: "LOW",
};

/** Types that quarantine immediately (rooted / modified device or app). */
const IMMEDIATE_QUARANTINE: SecurityEventType[] = [
  "INTEGRITY_FAILED",
  "DEVICE_COMPROMISED",
  "APP_TAMPERED",
];

/** Types that quarantine after N occurrences within 24h. */
const SPOOFING_TYPES: SecurityEventType[] = [
  "MOCK_LOCATION",
  "IMPOSSIBLE_SPEED",
  "DEV_OPTIONS_ENABLED",
];

/** Same device + type within this window is treated as one event. */
const DEDUPE_WINDOW_MS = 60_000;

/**
 * Anti-spoofing rules engine.
 *
 *   Field app (mock location, dev options, integrity) ─┐
 *   Server plausibility checks (impossible speed)      ├─▶ record() ─▶ rules ─▶ action
 *   AMAPI status reports (securityPosture)             ─┘
 */
@Injectable()
export class SecurityEventsService {
  private readonly logger = new Logger(SecurityEventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly devices: DevicesService,
    private readonly env: Environment,
  ) {}

  async record(input: RecordEventInput) {
    const device = await this.prisma.devices.findUniqueOrThrow({
      where: { id: input.deviceId },
      select: { id: true, orgId: true, isQuarantined: true, isTestDevice: true, label: true, assignedTo: true },
    });

    const recent = await this.prisma.securityEvents.findFirst({
      where: {
        deviceId: device.id,
        type: input.type,
        createdAt: { gte: new Date(Date.now() - DEDUPE_WINDOW_MS) },
      },
      orderBy: { id: "desc" },
    });
    if (recent) return { event: recent, action: recent.actionTaken, deduplicated: true };

    const event = await this.prisma.securityEvents.create({
      data: {
        uid: generateUid(),
        orgId: device.orgId,
        deviceId: device.id,
        type: input.type,
        source: input.source,
        severity: input.severity ?? DEFAULT_SEVERITY[input.type],
        details: (input.details ?? Prisma.JsonNull) as any,
      },
    });

    const action = await this.applyRules(event.id, device, input.type);
    this.logger.warn(
      `[SECURITY] ${input.type} device=#${device.id} (${device.assignedTo ?? device.label ?? "-"}) → ${action}`,
    );
    return { event: { ...event, actionTaken: action }, action, deduplicated: false };
  }

  private async applyRules(
    eventId: number,
    device: { id: number; isQuarantined: boolean; isTestDevice: boolean },
    type: SecurityEventType,
  ): Promise<SecurityAction> {
    // Test phones: record and alert only — never quarantine / lock automatically.
    if (device.isTestDevice) {
      await this.prisma.securityEvents.update({
        where: { id: eventId },
        data: { actionTaken: SecurityAction.ALERTED },
      });
      return SecurityAction.ALERTED;
    }

    let reason: string | null = null;

    if (IMMEDIATE_QUARANTINE.includes(type) && this.env.SECURITY_AUTO_QUARANTINE_ON_INTEGRITY_FAIL) {
      reason = `Automatic: ${type}`;
    } else if (SPOOFING_TYPES.includes(type)) {
      const count = await this.prisma.securityEvents.count({
        where: {
          deviceId: device.id,
          type: { in: SPOOFING_TYPES },
          createdAt: { gte: new Date(Date.now() - ONE_DAY) },
        },
      });
      if (count >= this.env.SECURITY_QUARANTINE_THRESHOLD_24H) {
        reason = `Automatic: ${count} spoofing signals in 24h (latest ${type})`;
      }
    }

    let action: SecurityAction = SecurityAction.ALERTED;
    if (reason && !device.isQuarantined) {
      try {
        const lock = this.env.SECURITY_LOCK_ON_QUARANTINE;
        await this.devices.quarantine(device.id, reason, { lock, issuedById: null });
        action = lock ? SecurityAction.LOCKED : SecurityAction.QUARANTINED;
      } catch (error) {
        this.logger.error(`Auto-quarantine failed for #${device.id}: ${errorToMessage(error)}`);
      }
    }

    await this.prisma.securityEvents.update({
      where: { id: eventId },
      data: { actionTaken: action },
    });
    // TODO: push to the panel (WebSocket) / email the supervisor.
    return action;
  }

  // ─── Admin panel ─────────────────────────────────────

  async findAll(query: GetSecurityEventsQueryDto, issuer: AuthenticatedUser) {
    try {
      const orgId = resolveOrgFilter(issuer, query.orgId);
      const pagination = buildPagination(query);
      const where: Prisma.SecurityEventsWhereInput = {
        ...(orgId !== undefined && { orgId }),
        ...(query.type && { type: query.type }),
        ...(query.severity && { severity: query.severity }),
        ...(query.deviceId && { deviceId: query.deviceId }),
        ...(query.isResolved !== undefined && { isResolved: query.isResolved }),
        ...((query.from || query.to) && {
          createdAt: {
            ...(query.from && { gte: new Date(query.from) }),
            ...(query.to && { lte: new Date(query.to) }),
          },
        }),
        ...(query.search && {
          deviceInfo: {
            OR: [
              { assignedTo: { contains: query.search, mode: "insensitive" } },
              { employeeCode: { contains: query.search, mode: "insensitive" } },
              { label: { contains: query.search, mode: "insensitive" } },
            ],
          },
        }),
      };
      const [items, total] = await Promise.all([
        this.prisma.securityEvents.findMany({
          where,
          skip: pagination.skip,
          take: pagination.take,
          orderBy: { id: "desc" },
          include: {
            deviceInfo: {
              select: { id: true, uid: true, label: true, assignedTo: true, employeeCode: true, isQuarantined: true },
            },
            resolvedByInfo: { select: { id: true, name: true } },
          },
        }),
        this.prisma.securityEvents.count({ where }),
      ]);
      return success(
        "Security events",
        new PaginatedResult(items, total, { page: pagination.page, limit: pagination.take }),
      );
    } catch (error) {
      rethrowHttp(error);
      return serverError("Failed to fetch security events", error);
    }
  }

  async findOne(id: number, issuer: AuthenticatedUser) {
    const event = await this.prisma.securityEvents.findUnique({
      where: { id },
      include: {
        deviceInfo: { select: { id: true, uid: true, label: true, assignedTo: true, employeeCode: true } },
        resolvedByInfo: { select: { id: true, name: true } },
      },
    });
    if (!event) return notFound(`Security event #${id} not found`);
    assertSameOrg(issuer, event.orgId);
    return success("Security event", event);
  }

  async resolve(id: number, dto: ResolveSecurityEventDto, issuer: AuthenticatedUser) {
    const event = await this.prisma.securityEvents.findUnique({ where: { id } });
    if (!event) return notFound(`Security event #${id} not found`);
    assertSameOrg(issuer, event.orgId);
    if (event.isResolved) return badRequest("Already resolved");
    const updated = await this.prisma.securityEvents.update({
      where: { id },
      data: {
        isResolved: true,
        resolvedAt: new Date(),
        resolutionNote: dto.note,
        resolvedById: issuer.id,
      },
    });
    return success("Security event resolved", updated);
  }
}
