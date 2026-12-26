-- AlterTable
-- A payment Karen records herself has no screenshot.
ALTER TABLE "payments" ALTER COLUMN "screenshot_id" DROP NOT NULL;
