/**
 * Idempotent seed — safe to re-run (`npm run seed:dev`).
 *
 * Creates:
 *  - the four roles
 *  - a SUPER_ADMIN (SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD)
 *  - a demo organization with:
 *      • the field force app in its app catalog (FIELD_APP_PACKAGE_NAME)
 *      • a default "Field Force — Standard" policy with the field app
 *        force-installed, high-priority auto-update, location/camera granted
 */
import { PrismaClient, Prisma } from "@prisma/client";
import * as argon from "argon2";
import { randomUUID } from "crypto";

const prisma = new PrismaClient();

const ROLES = [
  { name: "SUPER_ADMIN", title: "Super Admin", description: "Platform owner — all organizations" },
  { name: "ORG_ADMIN", title: "Organization Admin", description: "Full control of one organization" },
  { name: "OPERATOR", title: "Operator", description: "Enroll devices, send commands, quarantine" },
  { name: "VIEWER", title: "Viewer", description: "Read-only" },
];

// Mirrors DEFAULT_FIELD_FORCE_POLICY_CONFIG in src/modules/policies/dto/policy-config.dto.ts
const DEFAULT_POLICY_CONFIG = {
  appMode: "ALLOWLIST",
  defaultPermissionPolicy: "PROMPT",
  location: "ENFORCED",
  camera: "ENFORCED",
  microphone: "USER_CHOICE",
  restrictions: {
    developerOptionsDisabled: true,
    untrustedAppsBlocked: true,
    playProtectEnforced: true,
    factoryResetDisabled: true,
    safeBootDisabled: true,
    addUserDisabled: true,
    modifyAccountsDisabled: true,
    usbFileTransferDisabled: true,
    mountPhysicalMediaDisabled: true,
    screenCaptureDisabled: false,
    bluetoothConfigDisabled: false,
    wifiConfigDisabled: false,
  },
  kiosk: { enabled: false, settingsBlocked: true, statusBarDisabled: true, powerButtonBlocked: false },
  password: { complexity: "NONE", maxInactivitySeconds: 0 },
  systemUpdate: { type: "DEFAULT" },
  appAutoUpdatePolicy: "ALWAYS",
  frpAdminEmails: [],
  blockedPackages: [
    "com.lexa.fakegps",
    "com.incorporateapps.fakegps.fre",
    "com.blogspot.newapphorizons.fakegps",
    "com.theappninjas.fakegpsjoystick",
    "com.evezzon.fakegps",
    "com.rosteam.gpsemulator",
    "com.gsmartstudio.fakegps",
    "ru.gavrikov.mocklocations",
  ],
};

const FIELD_APP_GRANTS = [
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_BACKGROUND_LOCATION",
  "android.permission.CAMERA",
  "android.permission.POST_NOTIFICATIONS",
].map((permission) => ({ permission, policy: "GRANT" }));

async function main() {
  console.log("Seeding database...");

  // ─── Roles ──────────────────────────────────────────
  for (const role of ROLES) {
    await prisma.roles.upsert({
      where: { name: role.name },
      update: { title: role.title, description: role.description },
      create: { uid: randomUUID(), ...role },
    });
  }
  const superRole = await prisma.roles.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  console.log(`✔ ${ROLES.length} roles`);

  // ─── Super admin ────────────────────────────────────
  const email = (process.env.SEED_SUPER_ADMIN_EMAIL ?? "admin@manush.tech").toLowerCase();
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD ?? "ChangeMe@123";
  const existingAdmin = await prisma.users.findUnique({ where: { email } });
  if (!existingAdmin) {
    await prisma.users.create({
      data: {
        uid: randomUUID(),
        email,
        name: "Super Admin",
        password: await argon.hash(password),
        roleId: superRole.id,
        orgId: null,
      },
    });
    console.log(`✔ super admin ${email} (password from SEED_SUPER_ADMIN_PASSWORD)`);
  } else {
    console.log(`• super admin ${email} already exists — password unchanged`);
  }

  // ─── Demo organization ──────────────────────────────
  const orgName = process.env.SEED_DEMO_ORG_NAME ?? "Manush Tech";
  let org = await prisma.organizations.findFirst({ where: { name: orgName } });
  if (!org) {
    org = await prisma.organizations.create({ data: { uid: randomUUID(), name: orgName } });
  }
  console.log(`✔ organization "${org.name}" (#${org.id})`);

  // ─── Field app in the catalog ───────────────────────
  const packageName = process.env.FIELD_APP_PACKAGE_NAME ?? "com.manush.fieldforce";
  const fieldApp = await prisma.managedApps.upsert({
    where: { orgId_packageName: { orgId: org.id, packageName } },
    update: {},
    create: {
      uid: randomUUID(),
      orgId: org.id,
      packageName,
      title: "Field Force App",
      isFieldApp: true,
      notes: "Publish privately to this org's enterprise in Play Console",
    },
  });
  console.log(`✔ field app ${fieldApp.packageName}`);

  // ─── Default policy ─────────────────────────────────
  const policy = await prisma.policies.upsert({
    where: { orgId_name: { orgId: org.id, name: "Field Force — Standard" } },
    update: {},
    create: {
      uid: randomUUID(),
      orgId: org.id,
      name: "Field Force — Standard",
      description: "Allowlist, GPS enforced, developer options & sideloading blocked, field app locked in",
      isDefault: true,
      config: DEFAULT_POLICY_CONFIG as Prisma.InputJsonValue,
    },
  });
  await prisma.policyApps.upsert({
    where: { policyId_managedAppId: { policyId: policy.id, managedAppId: fieldApp.id } },
    update: {},
    create: {
      policyId: policy.id,
      managedAppId: fieldApp.id,
      installType: "FORCE_INSTALLED",
      autoUpdateMode: "AUTO_UPDATE_HIGH_PRIORITY",
      defaultPermissionPolicy: "GRANT",
      permissionGrants: FIELD_APP_GRANTS as Prisma.InputJsonValue,
      userControlDisallowed: true,
    },
  });
  console.log(`✔ default policy "${policy.name}" (#${policy.id})`);

  console.log("Seeding complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
