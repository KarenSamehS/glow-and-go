-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "paid_aed" DECIMAL(12,2),
ADD COLUMN     "shein_order_id" INTEGER;

-- CreateTable
CREATE TABLE "shein_orders" (
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "reference" TEXT,
    "aed_to_egp" DECIMAL(10,4),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shein_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "weight_charges" (
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "amount_egp" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "weight_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shein_orders_batch_id_idx" ON "shein_orders"("batch_id");

-- CreateIndex
CREATE INDEX "weight_charges_batch_id_idx" ON "weight_charges"("batch_id");

-- CreateIndex
CREATE INDEX "order_items_shein_order_id_idx" ON "order_items"("shein_order_id");

-- AddForeignKey
ALTER TABLE "shein_orders" ADD CONSTRAINT "shein_orders_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "weight_charges" ADD CONSTRAINT "weight_charges_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_shein_order_id_fkey" FOREIGN KEY ("shein_order_id") REFERENCES "shein_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Written by hand: Prisma cannot describe CHECK constraints in schema.prisma.
ALTER TABLE "shein_orders"
    ADD CONSTRAINT "shein_orders_aed_to_egp_check" CHECK ("aed_to_egp" > 0);

ALTER TABLE "weight_charges"
    ADD CONSTRAINT "weight_charges_amount_egp_check" CHECK ("amount_egp" > 0);

ALTER TABLE "order_items"
    ADD CONSTRAINT "order_items_paid_aed_check" CHECK ("paid_aed" >= 0),
    -- A paid price outside a SHEIN order would have no rate.
    ADD CONSTRAINT "order_items_paid_aed_shein_order_check" CHECK ("paid_aed" IS NULL OR "shein_order_id" IS NOT NULL);
