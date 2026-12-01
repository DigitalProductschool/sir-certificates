-- AlterTable
ALTER TABLE "certificates" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Backfill: existing certificates get their last update as the best available creation date
UPDATE "certificates" SET "createdAt" = "updatedAt";
