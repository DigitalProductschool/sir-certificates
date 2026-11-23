-- AlterTable
ALTER TABLE "templates" ADD COLUMN     "draft" JSONB,
ADD COLUMN     "draftUpdatedAt" TIMESTAMP(3);
