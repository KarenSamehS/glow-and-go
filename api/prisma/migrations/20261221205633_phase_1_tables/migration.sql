-- CreateEnum
CREATE TYPE "admin_role" AS ENUM ('admin');

-- CreateEnum
CREATE TYPE "batch_status" AS ENUM ('open', 'ordered', 'arrived', 'closed');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('requested', 'quoted', 'deposit_paid', 'ordered', 'arrived', 'out_for_delivery', 'ready_for_pickup', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "city" AS ENUM ('alexandria', 'cairo');

-- CreateEnum
CREATE TYPE "delivery_method" AS ENUM ('courier', 'pickup');

-- CreateEnum
CREATE TYPE "item_source" AS ENUM ('shein_link', 'catalog');

-- CreateEnum
CREATE TYPE "removed_reason" AS ENUM ('out_of_stock', 'wrong', 'damaged');

-- CreateEnum
CREATE TYPE "payment_type" AS ENUM ('deposit', 'balance');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('pending', 'confirmed', 'rejected');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "admin_role" NOT NULL DEFAULT 'admin',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" SERIAL NOT NULL,
    "admin_id" INTEGER NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "order_date" DATE NOT NULL,
    "status" "batch_status" NOT NULL DEFAULT 'open',
    "notes" TEXT,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exchange_rates" (
    "id" SERIAL NOT NULL,
    "aed_to_egp" DECIMAL(10,4) NOT NULL,
    "effective_from" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "set_by" INTEGER NOT NULL,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" SERIAL NOT NULL,
    "order_number" TEXT NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'requested',
    "contact_name" TEXT NOT NULL,
    "contact_phone" TEXT NOT NULL,
    "city" "city" NOT NULL,
    "address" TEXT,
    "delivery_method" "delivery_method" NOT NULL,
    "batch_id" INTEGER,
    "exchange_rate_id" INTEGER NOT NULL,
    "discount_limit_percent" DECIMAL(5,2) NOT NULL,
    "estimated_items_egp" DECIMAL(12,2) NOT NULL,
    "items_total_egp" DECIMAL(12,2),
    "delivery_fee_egp" DECIMAL(12,2),
    "total_egp" DECIMAL(12,2),
    "deposit_egp" DECIMAL(12,2),
    "quoted_at" TIMESTAMPTZ(3),
    "quote_expires_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "source" "item_source" NOT NULL,
    "shein_url" TEXT,
    "size" TEXT,
    "color" TEXT,
    "quantity" INTEGER NOT NULL,
    "original_price_aed" DECIMAL(12,2) NOT NULL,
    "discounted_price_aed" DECIMAL(12,2) NOT NULL,
    "charged_price_aed" DECIMAL(12,2),
    "unit_price_egp" DECIMAL(12,2),
    "line_total_egp" DECIMAL(12,2),
    "heavy_surcharge_egp" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "removed_quantity" INTEGER NOT NULL DEFAULT 0,
    "removed_reason" "removed_reason",

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "type" "payment_type" NOT NULL,
    "status" "payment_status" NOT NULL DEFAULT 'pending',
    "expected_egp" DECIMAL(12,2) NOT NULL,
    "confirmed_egp" DECIMAL(12,2),
    "instapay_reference" TEXT NOT NULL,
    "screenshot_id" TEXT NOT NULL,
    "reject_note" TEXT,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" INTEGER,
    "reviewed_at" TIMESTAMPTZ(3),

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_history" (
    "id" SERIAL NOT NULL,
    "payment_id" INTEGER NOT NULL,
    "from_status" "payment_status",
    "to_status" "payment_status" NOT NULL,
    "changed_by" INTEGER,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "order_item_id" INTEGER,
    "amount_egp" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "instapay_reference" TEXT NOT NULL,
    "refunded_by" INTEGER NOT NULL,
    "refunded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_history" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "from_status" "order_status",
    "to_status" "order_status" NOT NULL,
    "changed_by" INTEGER,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

-- CreateIndex
CREATE INDEX "orders_status_idx" ON "orders"("status");

-- CreateIndex
CREATE INDEX "orders_batch_id_idx" ON "orders"("batch_id");

-- CreateIndex
CREATE INDEX "orders_contact_phone_idx" ON "orders"("contact_phone");

-- CreateIndex
CREATE INDEX "payments_status_idx" ON "payments"("status");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_active_reference_key" ON "payments"("instapay_reference") WHERE (status <> 'rejected');

-- CreateIndex
CREATE UNIQUE INDEX "payments_one_pending_per_order_key" ON "payments"("order_id") WHERE (status = 'pending');

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_set_by_fkey" FOREIGN KEY ("set_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_exchange_rate_id_fkey" FOREIGN KEY ("exchange_rate_id") REFERENCES "exchange_rates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_history" ADD CONSTRAINT "payment_history_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_history" ADD CONSTRAINT "payment_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_refunded_by_fkey" FOREIGN KEY ("refunded_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CheckConstraint
-- Written by hand: Prisma cannot describe CHECK constraints in schema.prisma.
ALTER TABLE "exchange_rates"
    ADD CONSTRAINT "exchange_rates_aed_to_egp_check" CHECK ("aed_to_egp" > 0);

ALTER TABLE "orders"
    ADD CONSTRAINT "orders_address_check" CHECK (("delivery_method" = 'courier') = ("address" IS NOT NULL)),
    ADD CONSTRAINT "orders_discount_limit_percent_check" CHECK ("discount_limit_percent" BETWEEN 0 AND 100),
    ADD CONSTRAINT "orders_estimated_items_egp_check" CHECK ("estimated_items_egp" >= 0),
    ADD CONSTRAINT "orders_items_total_egp_check" CHECK ("items_total_egp" >= 0),
    ADD CONSTRAINT "orders_delivery_fee_egp_check" CHECK ("delivery_fee_egp" >= 0),
    ADD CONSTRAINT "orders_total_egp_check" CHECK ("total_egp" >= 0),
    ADD CONSTRAINT "orders_deposit_egp_check" CHECK ("deposit_egp" >= 0);

ALTER TABLE "order_items"
    ADD CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0),
    ADD CONSTRAINT "order_items_removed_quantity_check" CHECK ("removed_quantity" BETWEEN 0 AND "quantity"),
    ADD CONSTRAINT "order_items_original_price_aed_check" CHECK ("original_price_aed" >= 0),
    ADD CONSTRAINT "order_items_discounted_price_aed_check" CHECK ("discounted_price_aed" >= 0),
    ADD CONSTRAINT "order_items_charged_price_aed_check" CHECK ("charged_price_aed" >= 0),
    ADD CONSTRAINT "order_items_unit_price_egp_check" CHECK ("unit_price_egp" >= 0),
    ADD CONSTRAINT "order_items_heavy_surcharge_egp_check" CHECK ("heavy_surcharge_egp" >= 0),
    ADD CONSTRAINT "order_items_line_total_egp_check" CHECK ("line_total_egp" >= 0);

ALTER TABLE "payments"
    ADD CONSTRAINT "payments_expected_egp_check" CHECK ("expected_egp" >= 0),
    ADD CONSTRAINT "payments_confirmed_egp_check" CHECK ("confirmed_egp" >= 0);

ALTER TABLE "refunds"
    ADD CONSTRAINT "refunds_amount_egp_check" CHECK ("amount_egp" > 0);
