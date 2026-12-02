import { Prisma } from "@prisma/client";
import { AuthenticatedUser } from "@common/interfaces/identity.interface";

/** Columns needed to build an AuthenticatedUser (and to check the password). */
export const WEB_USER_LOGIN_SELECT = {
  id: true,
  uid: true,
  name: true,
  email: true,
  phone: true,
  password: true,
  status: true,
  loginAttempts: true,
  orgId: true,
  orgInfo: { select: { uid: true, status: true } },
  roleInfo: { select: { id: true, uid: true, name: true, title: true } },
} satisfies Prisma.UsersSelect;

export type WebLoginUserRecord = Prisma.UsersGetPayload<{
  select: typeof WEB_USER_LOGIN_SELECT;
}>;

export function toWebLoginUser(record: WebLoginUserRecord): AuthenticatedUser {
  return {
    id: record.id,
    uid: record.uid,
    name: record.name,
    email: record.email,
    phone: record.phone,
    roleInfo: record.roleInfo,
    orgId: record.orgId,
    orgUid: record.orgInfo?.uid ?? null,
    type: "user",
  };
}
