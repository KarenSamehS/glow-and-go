-- The customer chooses delivery or pickup once the order has arrived, not when
-- ordering. Until then an order has no delivery method, address or fee.
ALTER TABLE "orders"
    ADD COLUMN "courier_fee_egp" DECIMAL(12,2),
    ALTER COLUMN "delivery_method" DROP NOT NULL,
    DROP CONSTRAINT "orders_address_check";

-- Orders that already chose but have no fee yet are asked again after arrival.
-- There was no live site when this was written, so this only met test orders.
UPDATE "orders" SET "delivery_method" = NULL, "address" = NULL WHERE "delivery_fee_egp" IS NULL;

-- Written by hand: Prisma cannot describe CHECK constraints in schema.prisma.
ALTER TABLE "orders"
    ADD CONSTRAINT "orders_address_check" CHECK (("delivery_method" IS NOT DISTINCT FROM 'courier') = ("address" IS NOT NULL)),
    -- Nothing can go out without its fee in the total.
    ADD CONSTRAINT "orders_delivery_fee_check" CHECK (("delivery_method" IS NULL) = ("delivery_fee_egp" IS NULL)),
    ADD CONSTRAINT "orders_courier_fee_egp_check" CHECK ("courier_fee_egp" >= 0);
