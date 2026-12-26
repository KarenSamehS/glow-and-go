-- AlterTable
-- A payment recorded in the dashboard has no screenshot.
ALTER TABLE "payments" ALTER COLUMN "screenshot_id" DROP NOT NULL;
