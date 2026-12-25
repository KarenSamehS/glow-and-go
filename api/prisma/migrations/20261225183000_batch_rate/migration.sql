-- Karen dropped the SHEIN orders inside a batch: a batch has one rate now. The
-- app was not live yet, so no real SHEIN orders or rates are lost.

-- DropForeignKey
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_shein_order_id_fkey";

-- DropForeignKey
ALTER TABLE "shein_orders" DROP CONSTRAINT "shein_orders_batch_id_fkey";

-- DropIndex
DROP INDEX "order_items_shein_order_id_idx";

-- Written by hand: a paid price no longer needs a SHEIN order.
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_paid_aed_shein_order_check";

-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "aed_to_egp" DECIMAL(10,4);

-- AlterTable
ALTER TABLE "order_items" DROP COLUMN "shein_order_id";

-- DropTable
DROP TABLE "shein_orders";

-- Written by hand: Prisma cannot describe CHECK constraints in schema.prisma.
ALTER TABLE "batches"
    ADD CONSTRAINT "batches_aed_to_egp_check" CHECK ("aed_to_egp" > 0);
