-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "idempotency_key" UUID,
ALTER COLUMN "instapay_reference" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "payments_active_idempotency_key" ON "payments"("order_id", "idempotency_key") WHERE (status <> 'rejected');
