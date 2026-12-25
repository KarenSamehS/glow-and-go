-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "idempotency_key" UUID,
ADD COLUMN     "request_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "orders_idempotency_key_key" ON "orders"("idempotency_key");
