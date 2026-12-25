-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "is_heavy" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "orders" ALTER COLUMN "estimated_items_egp" DROP NOT NULL;
