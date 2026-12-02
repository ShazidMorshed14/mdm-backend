-- CreateEnum
CREATE TYPE "device_provider" AS ENUM ('AMAPI', 'AGENT');

-- AlterEnum
ALTER TYPE "device_command_type" ADD VALUE 'WIPE';

-- AlterEnum
ALTER TYPE "security_event_source" ADD VALUE 'AGENT';

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "agent_state" JSONB,
ADD COLUMN     "agent_version_code" INTEGER,
ADD COLUMN     "agent_version_name" TEXT,
ADD COLUMN     "last_checkin_at" TIMESTAMP(3),
ADD COLUMN     "provider" "device_provider" NOT NULL DEFAULT 'AMAPI',
ADD COLUMN     "push_token" TEXT;

-- AlterTable
ALTER TABLE "enrollment_tokens" ADD COLUMN     "provider" "device_provider" NOT NULL DEFAULT 'AMAPI',
ALTER COLUMN "amapi_name" DROP NOT NULL,
ALTER COLUMN "qr_code" DROP NOT NULL;

-- AlterTable
ALTER TABLE "managed_apps" ADD COLUMN     "apk_url" TEXT,
ADD COLUMN     "apk_version_code" INTEGER;

-- CreateIndex
CREATE INDEX "devices_org_id_provider_idx" ON "devices"("org_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_tokens_value_key" ON "enrollment_tokens"("value");

