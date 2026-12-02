export interface AuthenticatedUser {
  id: number;
  uid: string;
  name?: string | null;
  email?: string;
  phone?: string | null;
  roleInfo?: {
    id: number;
    uid: string;
    name: string;
    title?: string | null;
  };
  /** null for platform users (SUPER_ADMIN) */
  orgId: number | null;
  orgUid?: string | null;
  type: "user";
}

/**
 * The JWT carries the full AuthenticatedUser snapshot plus the standard JWT
 * claims, so the user can be rebuilt on every request without a DB lookup.
 */
export type JwtPayload = AuthenticatedUser & {
  sub: string;
  iat?: number;
  exp?: number;
};

/** Device identity attached by DeviceAuthGuard on field-app routes. */
export interface AuthenticatedDevice {
  id: number;
  uid: string;
  orgId: number;
  policyId: number | null;
  status: string;
  isQuarantined: boolean;
  label: string | null;
  assignedTo: string | null;
  employeeCode: string | null;
}

/** Fields that must NEVER end up on `request.user` or inside the JWT. */
const NON_AUTH_USER_FIELDS = [
  "sub",
  "iat",
  "exp",
  "password",
  "status",
  "loginAttempts",
] as const;

export function toAuthenticatedUser(
  src: Record<string, unknown>,
): AuthenticatedUser {
  const out: Record<string, unknown> = { ...src };
  for (const key of NON_AUTH_USER_FIELDS) delete out[key];
  return out as unknown as AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      device?: AuthenticatedDevice;
    }
  }
}
