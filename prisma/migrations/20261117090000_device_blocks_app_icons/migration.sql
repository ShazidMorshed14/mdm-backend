-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "blocked_packages" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "app_icons" (
    "package_name" TEXT NOT NULL,
    "png" BYTEA NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_icons_pkey" PRIMARY KEY ("package_name")
);

