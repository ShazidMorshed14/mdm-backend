-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'INACTIVE', 'BLOCKED');

-- CreateEnum
CREATE TYPE "organization_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "device_status" AS ENUM ('PENDING_ENROLLMENT', 'PROVISIONING', 'ACTIVE', 'DISABLED', 'LOST', 'DELETED');

-- CreateEnum
CREATE TYPE "enrollment_token_status" AS ENUM ('ACTIVE', 'USED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "app_install_type" AS ENUM ('FORCE_INSTALLED', 'AVAILABLE', 'BLOCKED', 'PREINSTALLED', 'REQUIRED_FOR_SETUP', 'KIOSK');

-- CreateEnum
CREATE TYPE "app_auto_update_mode" AS ENUM ('AUTO_UPDATE_DEFAULT', 'AUTO_UPDATE_POSTPONED', 'AUTO_UPDATE_HIGH_PRIORITY');

-- CreateEnum
CREATE TYPE "permission_policy" AS ENUM ('PROMPT', 'GRANT', 'DENY');

-- CreateEnum
CREATE TYPE "device_command_type" AS ENUM ('LOCK', 'REBOOT', 'RESET_PASSWORD', 'START_LOST_MODE', 'STOP_LOST_MODE', 'CLEAR_APP_DATA');

-- CreateEnum
CREATE TYPE "device_command_status" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "security_event_type" AS ENUM ('MOCK_LOCATION', 'DEV_OPTIONS_ENABLED', 'INTEGRITY_FAILED', 'IMPOSSIBLE_SPEED', 'DEVICE_COMPROMISED', 'APP_TAMPERED', 'OTHER');

-- CreateEnum
CREATE TYPE "security_event_source" AS ENUM ('FIELD_APP', 'SERVER', 'AMAPI');

-- CreateEnum
CREATE TYPE "security_event_severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "security_action" AS ENUM ('NONE', 'ALERTED', 'QUARANTINED', 'LOCKED');

-- CreateTable
CREATE TABLE "roles" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "name" TEXT,
    "password" TEXT NOT NULL,
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "login_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMP(3),
    "role_id" INTEGER NOT NULL,
    "org_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "action_logs" (
    "id" SERIAL NOT NULL,
    "reference_id" INTEGER,
    "reference_type" TEXT,
    "action" TEXT NOT NULL,
    "context" TEXT NOT NULL,
    "description" TEXT,
    "additional_info" JSONB,
    "issuer_id" INTEGER,
    "org_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "action_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_email" TEXT,
    "status" "organization_status" NOT NULL DEFAULT 'ACTIVE',
    "amapi_enterprise_name" TEXT,
    "amapi_signup_url_name" TEXT,
    "enterprise_display_name" TEXT,
    "enterprise_connected_at" TIMESTAMP(3),
    "pubsub_configured_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "managed_apps" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "org_id" INTEGER NOT NULL,
    "package_name" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "is_field_app" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "minimum_version_code" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "managed_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policies" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "org_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_apps" (
    "id" SERIAL NOT NULL,
    "policy_id" INTEGER NOT NULL,
    "managed_app_id" INTEGER NOT NULL,
    "install_type" "app_install_type" NOT NULL DEFAULT 'AVAILABLE',
    "auto_update_mode" "app_auto_update_mode" NOT NULL DEFAULT 'AUTO_UPDATE_DEFAULT',
    "default_permission_policy" "permission_policy",
    "permission_grants" JSONB,
    "managed_configuration" JSONB,
    "user_control_disallowed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "org_id" INTEGER NOT NULL,
    "policy_id" INTEGER,
    "status" "device_status" NOT NULL DEFAULT 'PENDING_ENROLLMENT',
    "label" TEXT,
    "assigned_to" TEXT,
    "employee_code" TEXT,
    "amapi_name" TEXT,
    "amapi_policy_name" TEXT,
    "management_mode" TEXT,
    "device_secret_enc" TEXT NOT NULL,
    "serial_number" TEXT,
    "imei" TEXT,
    "brand" TEXT,
    "manufacturer" TEXT,
    "model" TEXT,
    "android_version" TEXT,
    "api_level" INTEGER,
    "security_patch_level" TEXT,
    "battery_level" DOUBLE PRECISION,
    "hardware_info" JSONB,
    "software_info" JSONB,
    "network_info" JSONB,
    "desired_policy_version" INTEGER,
    "applied_policy_version" INTEGER,
    "policy_compliant" BOOLEAN,
    "non_compliance_details" JSONB,
    "device_posture" TEXT,
    "last_policy_push_at" TIMESTAMP(3),
    "last_policy_sync_at" TIMESTAMP(3),
    "last_status_report_at" TIMESTAMP(3),
    "enrolled_at" TIMESTAMP(3),
    "field_app_version_code" INTEGER,
    "field_app_version_name" TEXT,
    "last_latitude" DOUBLE PRECISION,
    "last_longitude" DOUBLE PRECISION,
    "last_location_at" TIMESTAMP(3),
    "last_integrity_at" TIMESTAMP(3),
    "last_integrity_passed" BOOLEAN,
    "is_quarantined" BOOLEAN NOT NULL DEFAULT false,
    "quarantined_at" TIMESTAMP(3),
    "quarantine_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_applications" (
    "id" SERIAL NOT NULL,
    "device_id" INTEGER NOT NULL,
    "package_name" TEXT NOT NULL,
    "display_name" TEXT,
    "version_name" TEXT,
    "version_code" INTEGER,
    "state" TEXT,
    "source" TEXT,
    "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollment_tokens" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "org_id" INTEGER NOT NULL,
    "policy_id" INTEGER NOT NULL,
    "device_id" INTEGER NOT NULL,
    "amapi_name" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "qr_code" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "status" "enrollment_token_status" NOT NULL DEFAULT 'ACTIVE',
    "used_at" TIMESTAMP(3),
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "enrollment_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_commands" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "device_id" INTEGER NOT NULL,
    "type" "device_command_type" NOT NULL,
    "payload" JSONB,
    "status" "device_command_status" NOT NULL DEFAULT 'PENDING',
    "operation_name" TEXT,
    "error_message" TEXT,
    "completed_at" TIMESTAMP(3),
    "issued_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "device_commands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" SERIAL NOT NULL,
    "uid" TEXT NOT NULL,
    "org_id" INTEGER NOT NULL,
    "device_id" INTEGER NOT NULL,
    "type" "security_event_type" NOT NULL,
    "source" "security_event_source" NOT NULL,
    "severity" "security_event_severity" NOT NULL DEFAULT 'MEDIUM',
    "details" JSONB,
    "action_taken" "security_action" NOT NULL DEFAULT 'NONE',
    "is_resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolved_at" TIMESTAMP(3),
    "resolution_note" TEXT,
    "resolved_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_locations" (
    "id" BIGSERIAL NOT NULL,
    "device_id" INTEGER NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "speed" DOUBLE PRECISION,
    "is_mocked" BOOLEAN NOT NULL DEFAULT false,
    "is_flagged" BOOLEAN NOT NULL DEFAULT false,
    "recorded_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "amapi_notifications" (
    "id" SERIAL NOT NULL,
    "message_id" TEXT NOT NULL,
    "notification_type" TEXT NOT NULL,
    "resource_name" TEXT,
    "payload" JSONB,
    "processed_at" TIMESTAMP(3),
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "amapi_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_uid_key" ON "roles"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "users_uid_key" ON "users"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_org_id_status_idx" ON "users"("org_id", "status");

-- CreateIndex
CREATE INDEX "users_role_id_idx" ON "users"("role_id");

-- CreateIndex
CREATE INDEX "action_logs_org_id_created_at_idx" ON "action_logs"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "action_logs_reference_type_reference_id_idx" ON "action_logs"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_uid_key" ON "organizations"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_amapi_enterprise_name_key" ON "organizations"("amapi_enterprise_name");

-- CreateIndex
CREATE UNIQUE INDEX "managed_apps_uid_key" ON "managed_apps"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "managed_apps_org_id_package_name_key" ON "managed_apps"("org_id", "package_name");

-- CreateIndex
CREATE UNIQUE INDEX "policies_uid_key" ON "policies"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "policies_org_id_name_key" ON "policies"("org_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "policy_apps_policy_id_managed_app_id_key" ON "policy_apps"("policy_id", "managed_app_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_uid_key" ON "devices"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "devices_amapi_name_key" ON "devices"("amapi_name");

-- CreateIndex
CREATE INDEX "devices_org_id_status_idx" ON "devices"("org_id", "status");

-- CreateIndex
CREATE INDEX "devices_org_id_is_quarantined_idx" ON "devices"("org_id", "is_quarantined");

-- CreateIndex
CREATE INDEX "devices_policy_id_idx" ON "devices"("policy_id");

-- CreateIndex
CREATE INDEX "devices_employee_code_idx" ON "devices"("employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "device_applications_device_id_package_name_key" ON "device_applications"("device_id", "package_name");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_tokens_uid_key" ON "enrollment_tokens"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_tokens_amapi_name_key" ON "enrollment_tokens"("amapi_name");

-- CreateIndex
CREATE INDEX "enrollment_tokens_org_id_status_idx" ON "enrollment_tokens"("org_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "device_commands_uid_key" ON "device_commands"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "device_commands_operation_name_key" ON "device_commands"("operation_name");

-- CreateIndex
CREATE INDEX "device_commands_device_id_created_at_idx" ON "device_commands"("device_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "security_events_uid_key" ON "security_events"("uid");

-- CreateIndex
CREATE INDEX "security_events_org_id_created_at_idx" ON "security_events"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "security_events_device_id_type_created_at_idx" ON "security_events"("device_id", "type", "created_at");

-- CreateIndex
CREATE INDEX "device_locations_device_id_recorded_at_idx" ON "device_locations"("device_id", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "amapi_notifications_message_id_key" ON "amapi_notifications"("message_id");

-- CreateIndex
CREATE INDEX "amapi_notifications_notification_type_created_at_idx" ON "amapi_notifications"("notification_type", "created_at");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_logs" ADD CONSTRAINT "action_logs_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "managed_apps" ADD CONSTRAINT "managed_apps_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policies" ADD CONSTRAINT "policies_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_apps" ADD CONSTRAINT "policy_apps_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_apps" ADD CONSTRAINT "policy_apps_managed_app_id_fkey" FOREIGN KEY ("managed_app_id") REFERENCES "managed_apps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_applications" ADD CONSTRAINT "device_applications_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_tokens" ADD CONSTRAINT "enrollment_tokens_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_tokens" ADD CONSTRAINT "enrollment_tokens_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_tokens" ADD CONSTRAINT "enrollment_tokens_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_tokens" ADD CONSTRAINT "enrollment_tokens_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_commands" ADD CONSTRAINT "device_commands_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_commands" ADD CONSTRAINT "device_commands_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_locations" ADD CONSTRAINT "device_locations_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
